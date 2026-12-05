// What happens when someone follows, approves, likes or reviews. Kept apart from
// Firebase (index.mjs passes it the reads and the sending) so tests can run it.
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
//   send(push, tokens) -> [{ ok, gone }] in the order of tokens
// }
export function createNotifier(data) {
  // Returns how many devices it reached.
  async function tell(uid, push, settings) {
    if (!wants(settings === undefined ? await data.settings(uid) : settings, push.kind)) return 0;
    const devices = await data.devices(uid);
    if (!devices.length) return 0;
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

    // activity/{postId} created. Only reviews are told about.
    async posted(postId, post) {
      if (!post || post.type !== "review" || !post.uid) return 0;
      const card = await data.card(post.uid);
      if (!card) return 0;
      const followers = await Promise.all((await data.followers(post.uid)).map(async uid => {
        const [profile, settings] = await Promise.all([data.profile(uid), data.settings(uid)]);
        return { uid, profile, settings };
      }));
      const push = reviewPush(card, post);
      let reached = 0;
      for (const uid of reviewAudience(post, followers)) {
        reached += await tell(uid, push, followers.find(f => f.uid === uid).settings);
      }
      return reached;
    },
  };
}
