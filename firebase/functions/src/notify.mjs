// What happens when someone follows, approves, likes or reviews. Kept apart from
// Firebase (index.mjs passes it the reads and the sending) so tests can run it.
import { chunks } from "../../../src/core/people.mjs";
import { approvedPush, followPush, likesPush, reviewAudience, reviewPush, wants } from "../../../src/core/push.mjs";

// What goes to Firebase Cloud Messaging for one push.
export function message(push, tokens) {
  return {
    tokens,
    notification: push.title ? { title: push.title, body: push.body } : { body: push.body },
    data: push.link ? { link: push.link } : {},
    apns: {
      headers: push.replaces ? { "apns-collapse-id": push.replaces } : {},
      payload: { aps: { sound: "default", "thread-id": push.group } },
    },
  };
}

// data: {
//   card(uid)       users/{uid}, or null once the account is gone
//   settings(uid)   notify/{uid}, or null
//   devices(uid)    [{ id, token }] from notify/{uid}/devices
//   forget(uid, id) removes a device whose token no longer works
//   profile(uid)    profiles/{uid}, or null
//   post(id)        activity/{id}, or null
//   likeCount(id)   the likes on activity/{id}
//   followers(uid)  the uids following uid (approved only)
//   blocked(uid)    the uids uid has blocked
//   send(push, tokens) -> [{ ok, gone }] in the order of tokens
// }
// How many people are told of a review at once.
const AT_ONCE = 20;

export function createNotifier(data) {
  // Most people have no phone to tell, so that is asked first. Returns how many devices
  // it reached.
  async function tell(uid, push) {
    const devices = await data.devices(uid);
    if (!devices.length || !wants(await data.settings(uid), push.kind)) return 0;
    return send(uid, push, devices);
  }

  async function send(uid, push, devices) {
    const results = await data.send(push, devices.map(d => d.token));
    await Promise.all(results.map((r, i) => (r && r.gone ? data.forget(uid, devices[i].id) : null)));
    return results.filter(r => r && r.ok).length;
  }

  return {
    // follows/{follower}_{followee} created: active, or pending a private account's yes.
    async followCreated(follow) {
      if (!follow || !follow.follower || follow.follower === follow.followee) return 0;
      const card = await data.card(follow.follower);
      if (!card) return 0;
      return tell(follow.followee, followPush(card, follow.status === "pending"));
    },

    // Only the yes to a request; nothing else about a follow changes.
    async followChanged(before, after) {
      if (!before || !after || before.status !== "pending" || after.status !== "active") return 0;
      const card = await data.card(after.followee);
      if (!card) return 0;
      return tell(after.follower, approvedPush(card));
    },

    // activity/{postId}/likes/{liker} created.
    async liked(postId, like) {
      if (!like || !like.liker || like.liker === like.owner) return 0;
      const [post, card] = await Promise.all([data.post(postId), data.card(like.liker)]);
      if (!post || !card || post.uid !== like.owner) return 0;
      return tell(like.owner, likesPush(card, post, await data.likeCount(postId), postId));
    },

    // activity/{postId} created. Only reviews are told about, and never to anyone the
    // author has blocked, should a follow of theirs have outlived that.
    async posted(postId, post) {
      if (!post || post.type !== "review" || !post.uid) return 0;
      const card = await data.card(post.uid);
      if (!card) return 0;
      const [follows, blocked] = await Promise.all([data.followers(post.uid), data.blocked(post.uid)]);
      const hidden = new Set(blocked);
      // A profile holds someone's whole lists, so it's read only for those who may be told.
      const followers = await Promise.all(follows.filter(uid => !hidden.has(uid)).map(async uid => {
        const devices = await data.devices(uid);
        const settings = devices.length ? await data.settings(uid) : null;
        return devices.length && wants(settings, "reviews") ? { uid, devices, settings, profile: await data.profile(uid) } : null;
      }));
      const able = new Map(followers.filter(Boolean).map(f => [f.uid, f]));
      const push = reviewPush(card, post);
      let reached = 0;
      for (const group of chunks(reviewAudience(post, [...able.values()]), AT_ONCE)) {
        const counts = await Promise.all(group.map(uid => send(uid, push, able.get(uid).devices)));
        reached += counts.reduce((a, b) => a + b, 0);
      }
      return reached;
    },
  };
}
