import test from "node:test";
import assert from "node:assert/strict";
import { approvedPush, followPush, hasRanked, likesPush, reviewAudience, reviewPush, wants } from "../src/core/push.mjs";
import { createNotifier, message } from "../firebase/functions/src/notify.mjs";

const sam = { username: "sam", displayName: "Sam" };
const heat = { id: 949, title: "Heat", poster: "/h.jpg" };

test("every kind is on until it's turned off", () => {
  assert.equal(wants(null, "likes"), true);
  assert.equal(wants({}, "likes"), true);
  assert.equal(wants({ likes: false }, "likes"), false);
  assert.equal(wants({ likes: false }, "reviews"), true);
});

test("follows and approvals", () => {
  assert.deepEqual(followPush(sam, false), { kind: "followers", body: "Sam started following you", link: "https://movirank.com/u/sam", group: "follows" });
  assert.equal(followPush(sam, true).body, "Sam asked to follow you");
  assert.equal(followPush({ username: "sam" }, false).body, "@sam started following you", "no display name");
  assert.equal(approvedPush(sam).body, "Sam approved your follow request");
  assert.equal(approvedPush(sam).kind, "approvals");
});

test("likes on one post come as one notification", () => {
  const review = { type: "review", uid: "me", movie: heat };
  assert.equal(likesPush(sam, review, 1, "p1").body, "Sam liked your review of Heat");
  assert.equal(likesPush(sam, review, 2, "p1").body, "Sam and 1 other liked your review of Heat");
  assert.equal(likesPush(sam, review, 5, "p1").body, "Sam and 4 others liked your review of Heat");
  assert.equal(likesPush(sam, review, 5, "p1").replaces, "likes-p1");
  assert.equal(likesPush(sam, review, 1, "p1").link, "https://movirank.com/movie/949");
  assert.equal(likesPush(sam, { type: "ranked", rank: 2, isTV: true, movie: { id: 1399, title: "Lost" } }, 1, "p2").link, "https://movirank.com/tv/1399");
  assert.equal(likesPush(sam, { type: "top10" }, 1, "p3").link, "https://movirank.com/u/sam", "no title, so the liker");
  assert.equal(likesPush(sam, { type: "ranked", rank: 1, movie: { id: "custom_x", title: "Mine" } }, 1, "p4").link, "https://movirank.com/u/sam", "a title of their own");
});

test("a review's words, cut short, and kept back when they spoil", () => {
  const push = reviewPush(sam, { uid: "sam", movie: heat, text: "The  diner\n\nscene.", spoilers: false });
  assert.equal(push.title, "Sam reviewed Heat");
  assert.equal(push.body, "The diner scene.");
  assert.equal(push.link, "https://movirank.com/movie/949");
  assert.equal(reviewPush(sam, { movie: heat, text: "Neil dies.", spoilers: true }).body, "Has spoilers. Open it to read.");
  const long = reviewPush(sam, { movie: heat, text: "🎬".repeat(300), spoilers: false }).body;
  assert.equal(Array.from(long).length, 140);
  assert.ok(long.endsWith("…"));
});

test("no push carries a slur or a hidden title", () => {
  const rude = { id: "custom_1", title: "Sh1t show" };
  assert.equal(reviewPush(sam, { movie: heat, text: "what a kike" }).body, "Open it to read.");
  assert.equal(reviewPush(sam, { movie: rude, text: "Yes." }).title, "Sam reviewed Hidden title");
  assert.equal(likesPush(sam, { type: "review", movie: rude }, 1, "p1").body, "Sam liked your review of Hidden title");
  assert.equal(followPush({ username: "sam", displayName: "Kike" }, false).body, "@sam started following you");
  assert.equal(followPush({ displayName: "Kike" }, false).body, "Someone started following you");
  const ann = [{ uid: "ann", profile: { movies: [{ id: 949 }] } }];
  assert.deepEqual(reviewAudience({ uid: "sam", movie: heat, text: "what a kike" }, ann), [], "the apps hide it, so nobody is told");
  assert.deepEqual(reviewAudience({ uid: "sam", movie: heat, text: "The fucking best" }, ann), ["ann"]);
});

test("who hears about a review: followers who ranked the title and want to", () => {
  assert.equal(hasRanked({ movies: [{ id: 949 }] }, "949", false), true);
  assert.equal(hasRanked({ movies: [{ id: 949 }] }, 949, true), false, "a show with the same number");
  assert.equal(hasRanked(null, 949, false), false);
  const review = { uid: "sam", movie: heat, isTV: false };
  const followers = [
    { uid: "ann", profile: { movies: [{ id: 949 }] } },
    { uid: "bob", profile: { movies: [{ id: 1 }] } },
    { uid: "cat", profile: { movies: [{ id: 949 }] }, settings: { reviews: false } },
    { uid: "dan", profile: { tvShows: [{ id: 949 }] } },
    { uid: "sam", profile: { movies: [{ id: 949 }] } },
  ];
  assert.deepEqual(reviewAudience(review, followers), ["ann"]);
});

test("what's sent to Firebase", () => {
  const sent = message(likesPush(sam, { type: "review", movie: heat }, 2, "p1"), ["t1"]);
  assert.deepEqual(sent, {
    tokens: ["t1"],
    notification: { body: "Sam and 1 other liked your review of Heat" },
    data: { link: "https://movirank.com/movie/949" },
    apns: { headers: { "apns-collapse-id": "likes-p1" }, payload: { aps: { sound: "default", "thread-id": "likes-p1" } } },
  });
  const review = message(reviewPush(sam, { movie: heat, text: "Yes." }), ["t1"]);
  assert.deepEqual(review.notification, { title: "Sam reviewed Heat", body: "Yes." });
  assert.deepEqual(review.apns.headers, {});
});

// A small world for the server's handlers. `read` lists what was looked up.
function world() {
  const cards = { sam, ann: { username: "ann", displayName: "Ann" }, bob: { username: "bob", displayName: "Bob" } };
  const settings = {};
  const devices = { ann: [{ id: "d1", token: "ann-phone" }], bob: [{ id: "d2", token: "bob-phone" }, { id: "d3", token: "bob-old" }], sam: [{ id: "d4", token: "sam-phone" }] };
  const profiles = { ann: { movies: [{ id: 949 }] }, bob: { movies: [] } };
  const posts = { p1: { uid: "ann", type: "review", movie: heat, text: "Yes." } };
  const follows = { sam: ["ann", "bob"] };
  const sent = [], forgotten = [], read = [], blocks = {};
  const looked = what => async uid => { read.push(what + " " + uid); return { settings, devices, profiles }[what][uid]; };
  const notifier = createNotifier({
    card: async uid => cards[uid] || null,
    settings: async uid => (await looked("settings")(uid)) || null,
    devices: async uid => (await looked("devices")(uid)) || [],
    forget: async (uid, id) => { forgotten.push(`${uid}/${id}`); },
    profile: async uid => (await looked("profiles")(uid)) || null,
    post: async id => posts[id] || null,
    likeCount: async () => 3,
    followers: async uid => follows[uid] || [],
    blocked: async uid => blocks[uid] || [],
    send: async (push, tokens) => { sent.push({ push, tokens }); return tokens.map(t => ({ ok: t !== "bob-old", gone: t === "bob-old" })); },
  });
  return { notifier, settings, devices, profiles, follows, blocks, sent, forgotten, cards, read };
}

test("a follow tells the person followed, unless they turned it off", async () => {
  const w = world();
  assert.equal(await w.notifier.followCreated({ follower: "sam", followee: "ann", status: "active" }), 1);
  assert.equal(w.sent[0].push.body, "Sam started following you");
  assert.deepEqual(w.sent[0].tokens, ["ann-phone"]);
  assert.equal(await w.notifier.followCreated({ follower: "sam", followee: "ann", status: "pending" }), 1);
  assert.equal(w.sent[1].push.body, "Sam asked to follow you");
  w.settings.ann = { followers: false };
  assert.equal(await w.notifier.followCreated({ follower: "sam", followee: "ann", status: "active" }), 0);
  assert.equal(await w.notifier.followCreated({ follower: "gone", followee: "ann", status: "active" }), 0, "an account since deleted");
  assert.equal(w.sent.length, 2);
});

test("a yes to a request tells the one who asked; a dead token is forgotten", async () => {
  const w = world();
  assert.equal(await w.notifier.followChanged({ follower: "bob", followee: "sam", status: "pending" }, { follower: "bob", followee: "sam", status: "active" }), 1);
  assert.equal(w.sent[0].push.body, "Sam approved your follow request");
  assert.deepEqual(w.forgotten, ["bob/d3"]);
  assert.equal(await w.notifier.followChanged({ status: "active" }, { status: "active" }), 0, "nothing else about a follow");
});

test("a like tells the post's author, never the liker", async () => {
  const w = world();
  assert.equal(await w.notifier.liked("p1", { liker: "sam", owner: "ann" }), 1);
  assert.equal(w.sent[0].push.body, "Sam and 2 others liked your review of Heat");
  assert.equal(await w.notifier.liked("p1", { liker: "ann", owner: "ann" }), 0);
  assert.equal(await w.notifier.liked("p1", { liker: "sam", owner: "bob" }), 0, "a like claiming the wrong author");
  assert.equal(await w.notifier.liked("nope", { liker: "sam", owner: "ann" }), 0, "a post since deleted");
  w.settings.ann = { likes: false };
  assert.equal(await w.notifier.liked("p1", { liker: "sam", owner: "ann" }), 0);
});

test("a review tells followers who ranked the title", async () => {
  const w = world();
  assert.equal(await w.notifier.posted("r1", { uid: "sam", type: "review", movie: heat, text: "Long. Good." }), 1);
  assert.equal(w.sent.length, 1);
  assert.deepEqual(w.sent[0].tokens, ["ann-phone"]);
  assert.equal(w.sent[0].push.title, "Sam reviewed Heat");
  assert.equal(await w.notifier.posted("r2", { uid: "sam", type: "ranked", movie: heat, rank: 1 }), 0, "only reviews");
  w.settings.ann = { reviews: false };
  assert.equal(await w.notifier.posted("r1", { uid: "sam", type: "review", movie: heat, text: "x" }), 0);
});

const review = { uid: "sam", type: "review", movie: heat, text: "Long. Good." };

test("nobody the author has blocked is told, though a follow of theirs is still there", async () => {
  const w = world();
  w.blocks.sam = ["ann"];
  assert.equal(await w.notifier.posted("r1", review), 0);
  assert.deepEqual(w.sent, []);
  w.blocks.sam = ["bob"];
  assert.equal(await w.notifier.posted("r1", review), 1);
});

test("someone with no phone to tell costs one lookup, and nobody's lists are read for nothing", async () => {
  const w = world();
  w.follows.sam = ["ann", "nophone", "quiet"];
  w.devices.quiet = [{ id: "d9", token: "quiet-phone" }];
  w.settings.quiet = { reviews: false };
  assert.equal(await w.notifier.posted("r1", review), 1);
  assert.deepEqual(w.read.sort(), ["devices ann", "devices nophone", "devices quiet", "profiles ann", "settings ann", "settings quiet"]);
  w.read.length = 0;
  assert.equal(await w.notifier.followCreated({ follower: "sam", followee: "nophone", status: "active" }), 0);
  assert.deepEqual(w.read, ["devices nophone"]);
});

test("everyone hears once however many follow, a few at a time", async () => {
  const w = world();
  const many = Array.from({ length: 53 }, (_, i) => "f" + i);
  w.follows.sam = many;
  many.forEach(uid => { w.devices[uid] = [{ id: "d", token: uid }]; w.profiles[uid] = { movies: [heat] }; });
  assert.equal(await w.notifier.posted("r1", review), 53);
  assert.deepEqual(w.sent.flatMap(s => s.tokens), many);
});
