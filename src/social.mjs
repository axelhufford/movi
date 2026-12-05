// Following, over Firestore. The rules in firebase/firestore.rules decide what is
// allowed; this only asks. `db` and `firebase` are passed in so tests can use the
// emulator.
import { reviewId, reviewRankChanges } from "./core/reviews.mjs";
import { USERNAME, cardFields, chunks, followBack, friendsOfFriends, matchesSearch, nameKeys, newcomers, searchKey, similarFollows, similarTaste, topIds } from "./core/people.mjs";

const IN = 30; // Firestore's limit for an "in" query
const PAGE = 200;

export function createSocial({ db, firebase }) {
  const now = () => firebase.firestore.FieldValue.serverTimestamp();
  const users = db.collection("users"), usernames = db.collection("usernames"), follows = db.collection("follows");
  const blocks = db.collection("blocks"), activity = db.collection("activity"), profiles = db.collection("profiles");
  const cards = new Map(); // uid -> { card, at }
  const FRESH = 5 * 60 * 1000;

  const keep = snap => {
    const card = snap.exists ? { uid: snap.id, ...snap.data() } : null;
    cards.set(snap.id, { card, at: Date.now() });
    return card;
  };

  async function getCards(uids, { fresh = false } = {}) {
    const want = [...new Set(uids)].filter(uid => fresh || !cards.has(uid) || Date.now() - cards.get(uid).at > FRESH);
    await Promise.all(chunks(want, IN).map(async part => {
      const snap = await users.where(firebase.firestore.FieldPath.documentId(), "in", part).get();
      part.forEach(uid => cards.set(uid, { card: null, at: Date.now() }));
      snap.docs.forEach(keep);
    }));
    return new Map(uids.map(uid => [uid, (cards.get(uid) || {}).card]).filter(([, card]) => card));
  }

  // Claims `name`, and makes the account's card (and an empty profile, for a new
  // account) the first time. Returns { card, created }. Throws { code: "taken" }.
  async function claimUsername(user, name, { displayName, library, isPrivate }) {
    let created = false;
    await db.runTransaction(async tx => {
      const cardRef = users.doc(user.uid), profileRef = profiles.doc(user.uid);
      const [taken, card, profile] = [await tx.get(usernames.doc(name)), await tx.get(cardRef), await tx.get(profileRef)];
      if (taken.exists && taken.data().uid !== user.uid) throw Object.assign(new Error("taken"), { code: "taken" });
      created = !profile.exists;
      const old = card.exists ? card.data().username : null;
      const hidden = profile.exists ? !!profile.data().isPrivate : !!isPrivate;
      const shown = (displayName || (card.exists && card.data().displayName) || user.displayName || name).trim().slice(0, 50);
      if (!profile.exists) {
        tx.set(profileRef, {
          displayName: shown, photoURL: user.photoURL || null, isPrivate: hidden, rev: 1, removed: {}, updatedAt: now(),
          movies: [], tvShows: [], watchlist: [], tvWatchlist: [],
          movieCount: 0, tvShowCount: 0, watchlistCount: 0, tvWatchlistCount: 0,
        });
      }
      if (!taken.exists) tx.set(usernames.doc(name), { uid: user.uid });
      tx.set(cardRef, {
        username: name, displayName: shown, nameLower: shown.toLowerCase(), nameKeys: nameKeys(shown, name), photoURL: user.photoURL || null,
        ...cardFields(profile.exists ? profile.data() : library || {}, hidden),
        createdAt: card.exists && card.data().createdAt ? card.data().createdAt : now(),
      });
      if (old && old !== name) tx.delete(usernames.doc(old));
    });
    cards.delete(user.uid);
    return { card: (await getCards([user.uid])).get(user.uid), created };
  }

  // Brings the card into line with the lists and the name, if it isn't. True if
  // it changed. (Cards made before name search get their search keys here.)
  async function refreshCard(card, library, isPrivate) {
    const next = { ...cardFields(library, isPrivate), nameKeys: nameKeys(card.displayName, card.username) };
    const same = card.isPrivate === next.isPrivate && card.movieCount === next.movieCount && card.tvShowCount === next.tvShowCount
      && JSON.stringify(card.top || []) === JSON.stringify(next.top) && JSON.stringify(card.nameKeys || []) === JSON.stringify(next.nameKeys);
    if (same) return false;
    await users.doc(card.uid).update(next);
    cards.delete(card.uid);
    return true;
  }

  async function usernameFree(name, uid) {
    const snap = await usernames.doc(name).get();
    return !snap.exists || snap.data().uid === uid;
  }

  async function uidFor(name) {
    if (!USERNAME.test(name)) return null;
    const snap = await usernames.doc(name).get();
    return snap.exists ? snap.data().uid : null;
  }

  async function setDisplayName(uid, name, username) {
    const shown = name.trim();
    await users.doc(uid).update({ displayName: shown, nameLower: shown.toLowerCase(), nameKeys: nameKeys(shown, username) });
    cards.delete(uid);
  }

  // ─── Connections ──────────────────────────────────────────

  // Keeps my connections current. onChange({ following, requested, followers,
  // requests, blocked, ready }): the first four are Maps of uid -> when.
  function watchConnections(uid, onChange, onError) {
    const state = { following: new Map(), requested: new Map(), followers: new Map(), requests: new Map(), blocked: new Set() };
    const seen = { out: false, in: false, blocks: false };
    const tell = () => onChange({ ...state, ready: seen.out && seen.in && seen.blocks });
    const split = (snap, other, active, pending) => {
      state[active] = new Map();
      state[pending] = new Map();
      snap.docs.forEach(d => {
        const f = d.data({ serverTimestamps: "estimate" });
        state[f.status === "active" ? active : pending].set(f[other], f.createdAt && f.createdAt.toMillis ? f.createdAt.toMillis() : 0);
      });
    };
    const stops = [
      follows.where("follower", "==", uid).onSnapshot(s => { split(s, "followee", "following", "requested"); seen.out = true; tell(); }, onError),
      follows.where("followee", "==", uid).onSnapshot(s => { split(s, "follower", "followers", "requests"); seen.in = true; tell(); }, onError),
      blocks.where("blocker", "==", uid).onSnapshot(s => { state.blocked = new Set(s.docs.map(d => d.data().blocked)); seen.blocks = true; tell(); }, onError),
    ];
    return () => stops.forEach(stop => stop());
  }

  // "active" or "pending". The rules know whether the other account is private;
  // the card may be a moment behind, so try the other way if refused.
  async function follow(me, uid) {
    const card = (await getCards([uid], { fresh: true })).get(uid);
    const write = status => follows.doc(me + "_" + uid).set({ follower: me, followee: uid, status, createdAt: now() });
    const first = card && card.isPrivate ? "pending" : "active";
    try {
      await write(first);
      return first;
    } catch (e) {
      if (e.code !== "permission-denied") throw e;
      const second = first === "active" ? "pending" : "active";
      await write(second);
      return second;
    }
  }

  const unfollow = (me, uid) => follows.doc(me + "_" + uid).delete();
  const removeFollower = (me, uid) => follows.doc(uid + "_" + me).delete();
  const approve = (me, uid) => follows.doc(uid + "_" + me).update({ status: "active" });

  async function approveAll(me, uids) {
    for (const part of chunks(uids, 400)) {
      const batch = db.batch();
      part.forEach(uid => batch.update(follows.doc(uid + "_" + me), { status: "active" }));
      await batch.commit();
    }
  }

  // Also ends any follow or request between the two, and takes away likes either
  // gave the other. (Those are hidden anyway if this part fails.)
  async function block(me, uid, connections) {
    const batch = db.batch();
    batch.set(blocks.doc(me + "_" + uid), { blocker: me, blocked: uid, createdAt: now() });
    if (connections.following.has(uid) || connections.requested.has(uid)) batch.delete(follows.doc(me + "_" + uid));
    if (connections.followers.has(uid) || connections.requests.has(uid)) batch.delete(follows.doc(uid + "_" + me));
    await batch.commit();
    try {
      const group = db.collectionGroup("likes");
      const found = await Promise.all([group.where("owner", "==", me).where("liker", "==", uid).get(), group.where("liker", "==", me).where("owner", "==", uid).get()]);
      for (const part of chunks(found.flatMap(s => s.docs), 400)) {
        const clear = db.batch();
        part.forEach(d => clear.delete(d.ref));
        await clear.commit();
      }
    } catch (e) {
      console.error("Couldn't clear likes after blocking:", e);
    }
  }

  const unblock = (me, uid) => blocks.doc(me + "_" + uid).delete();

  // `post` names the review reported, when it's one.
  const report = (me, uid, reason, details, post) => db.collection("reports").add({
    reporter: me, reported: uid, reason, details: (details || "").slice(0, 500), createdAt: now(), ...(post ? { post } : {}),
  });

  // Someone's followers ("followee") or who they follow ("follower"), or null if
  // they're private and I don't follow them. Up to PAGE.
  async function people(uid, side) {
    try {
      const snap = await follows.where(side, "==", uid).where("status", "==", "active").limit(PAGE).get();
      const other = side === "followee" ? "follower" : "followee";
      return snap.docs.map(d => d.data()[other]);
    } catch (e) {
      if (e.code === "permission-denied") return null;
      throw e;
    }
  }

  // ─── Feed ─────────────────────────────────────────────────

  // The newest posts from these people, newest first. Public posts need no
  // lookup, so they're asked for at once (one query per 30 people), alongside the
  // cards that say who is private; then one query for each private person.
  async function feed(uids, limit = 30) {
    const read = async query => {
      try {
        return (await query.orderBy("timestamp", "desc").limit(limit).get()).docs.map(d => ({ ...d.data(), _id: d.id }));
      } catch (e) {
        // One person may have just gone private or blocked me; keep the rest.
        console.error("Part of the feed couldn't load:", e);
        return [];
      }
    };
    const [known, ...open] = await Promise.all([
      getCards(uids),
      ...chunks(uids, IN).map(part => read(activity.where("uid", "in", part).where("visibility", "==", "public"))),
    ]);
    const closed = uids.filter(uid => known.get(uid) && known.get(uid).isPrivate);
    const shut = await Promise.all(closed.map(uid => read(activity.where("uid", "==", uid))));
    const time = e => (e.timestamp && e.timestamp.toMillis ? e.timestamp.toMillis() : 0);
    const byId = new Map([...open, ...shut].flat().map(e => [e._id, e]));
    return [...byId.values()].sort((a, b) => time(b) - time(a)).slice(0, limit);
  }

  // ─── Likes ────────────────────────────────────────────────
  // One per person, at activity/{post}/likes/{liker}. The rules check the rest.

  const likesOn = id => activity.doc(id).collection("likes");
  const likedAt = d => { const t = d.data({ serverTimestamps: "estimate" }).createdAt; return t && t.toMillis ? t.toMillis() : 0; };

  // Who liked each of these posts: Map of post id -> [{ liker, at }].
  async function likes(postIds) {
    return new Map(await Promise.all(postIds.map(id => likesOn(id).get().then(
      s => [id, s.docs.map(d => ({ liker: d.id, at: likedAt(d) }))],
      e => { console.error("Likes couldn't load:", e); return [id, []]; }))));
  }

  const like = (me, post) => likesOn(post._id).doc(me).set({ liker: me, owner: post.uid, createdAt: now() });
  const unlike = (me, post) => likesOn(post._id).doc(me).delete();

  // The newest likes on my posts, each with its post: [{ liker, post, at }]. Likes
  // on posts that have since gone are left out.
  async function likesOnMine(me, limit = 50) {
    const snap = await db.collectionGroup("likes").where("owner", "==", me).orderBy("createdAt", "desc").limit(limit).get();
    const postOf = d => d.ref.parent.parent.id;
    const ids = [...new Set(snap.docs.map(postOf))];
    const posts = new Map(await Promise.all(ids.map(id => activity.doc(id).get().then(s => [id, s.exists ? { ...s.data(), _id: id } : null], () => [id, null]))));
    return snap.docs.map(d => ({ liker: d.data().liker, post: posts.get(postOf(d)), at: likedAt(d) })).filter(l => l.post);
  }

  // ─── Reviews ──────────────────────────────────────────────
  // A review is a post of type "review" at reviewId(...), so likes, privacy and
  // deleting an account already cover it. The words are checked by reviewProblem.

  const withTime = d => {
    const data = d.data({ serverTimestamps: "estimate" });
    return { ...data, _id: d.id, at: data.timestamp && data.timestamp.toMillis ? data.timestamp.toMillis() : 0 };
  };

  // Reviews of one title: everyone's public ones, mine, and those of private people
  // I follow (one query each, as the rules ask). Order them with titleReviews.
  async function reviewsOf(titleId, isTV, me, following = []) {
    const of = activity.where("type", "==", "review").where("movie.id", "==", titleId).where("isTV", "==", !!isTV);
    const ask = q => q.get().then(s => s.docs.map(withTime), e => { console.error("Reviews couldn't load:", e); return []; });
    const known = following.length ? await getCards(following) : new Map();
    const closed = following.filter(uid => known.get(uid) && known.get(uid).isPrivate);
    const parts = await Promise.all([ask(of.where("visibility", "==", "public").limit(100)), ...[me, ...closed].filter(Boolean).map(uid => ask(of.where("uid", "==", uid)))]);
    return parts.flat();
  }

  // Writes a new review, or rewords mine. `had` is the review as it was, if any.
  async function saveReview(me, { movie, isTV, rank, text, spoilers, isPrivate, identity }, had) {
    const ref = activity.doc(reviewId(me, movie.id, isTV));
    const who = { displayName: identity.displayName, photoURL: identity.photoURL || null };
    const at = Number.isInteger(rank) ? rank : null;
    if (had) return ref.update({ text, spoilers: !!spoilers, rank: at, editedAt: now(), ...who });
    return ref.set({
      uid: me, ...who, timestamp: now(), type: "review", movie: { id: movie.id, title: movie.title, poster: movie.poster || null },
      rank: at, count: null, isTV: !!isTV, visibility: isPrivate ? "followers" : "public", text, spoilers: !!spoilers,
    });
  }

  // Moves the rank on my reviews to where their titles stand in my lists now. Safe to
  // run again: it only touches reviews that are wrong. Returns how many moved.
  async function moveReviewRanks(me, { movies, tvShows }) {
    const snap = await activity.where("uid", "==", me).where("type", "==", "review").get();
    const mine = snap.docs.map(d => {
      const data = d.data();
      return { _id: d.id, movieId: data.movie && data.movie.id, isTV: !!data.isTV, rank: data.rank };
    });
    const changes = reviewRankChanges(mine, movies, tvShows);
    for (let i = 0; i < changes.length; i += 400) {
      const batch = db.batch();
      changes.slice(i, i + 400).forEach(c => batch.update(activity.doc(c.id), { rank: c.rank }));
      await batch.commit();
    }
    return changes.length;
  }

  // ─── Diary ────────────────────────────────────────────────
  // One document per watch at profiles/{uid}/diary/{id}, seen by whoever can see
  // the lists. Days are "2026-12-05" in the person's own time zone.

  const diaryOf = uid => db.collection("profiles").doc(uid).collection("diary");
  const asEntry = d => {
    const data = d.data({ serverTimestamps: "estimate" });
    return { ...data, _id: d.id, at: data.at && data.at.toMillis ? data.at.toMillis() : 0 };
  };

  // Someone's diary, newest day first. Throws when this account may not see it.
  async function diary(uid, limit = 500) {
    const snap = await diaryOf(uid).orderBy("day", "desc").limit(limit).get();
    return snap.docs.map(asEntry);
  }

  // My watches of one title.
  async function watchesOfTitle(me, titleId, isTV) {
    const snap = await diaryOf(me).where("titleId", "==", titleId).where("isTV", "==", !!isTV).get();
    return snap.docs.map(asEntry);
  }

  async function logWatch(me, { movie, isTV, day, rewatch }) {
    const ref = diaryOf(me).doc();
    await ref.set({ titleId: movie.id, isTV: !!isTV, title: movie.title || "", poster: movie.poster || null, year: movie.year || "", day, rewatch: !!rewatch, at: now() });
    return ref.id;
  }

  const changeWatch = (me, id, { day, rewatch }) => diaryOf(me).doc(id).update({ day, rewatch: !!rewatch });
  const deleteWatch = (me, id) => diaryOf(me).doc(id).delete();

  // With its likes, which would otherwise come back on a new review of the title.
  async function deleteReview(review) {
    const ref = activity.doc(review._id);
    const liked = await ref.collection("likes").get();
    const batch = db.batch();
    liked.docs.forEach(d => batch.delete(d.ref));
    batch.delete(ref);
    await batch.commit();
  }

  // Who may see my older posts follows my privacy. Safe to run again: it only
  // touches posts that are wrong.
  async function matchPostsToPrivacy(uid, isPrivate) {
    const wrong = isPrivate ? "public" : "followers";
    for (;;) {
      const snap = await activity.where("uid", "==", uid).where("visibility", "==", wrong).limit(200).get();
      if (snap.empty) return;
      const batch = db.batch();
      snap.docs.forEach(d => batch.update(d.ref, { visibility: isPrivate ? "followers" : "public" }));
      await batch.commit();
    }
  }

  // ─── Finding people ───────────────────────────────────────

  // By the start of a username, the start of a whole name, or the start of any
  // word in a name ("huff" finds Axel Hufford). Usernames that match come first.
  async function search(text, limit = 12) {
    const q = text.trim().toLowerCase().replace(/^@/, "");
    if (q.length < 2) return [];
    const starts = field => users.where(field, ">=", q).where(field, "<", q + "").limit(limit).get();
    const key = searchKey(q);
    // Cards from before name search have no keys yet; the two range queries still find those.
    const byWord = key ? users.where("nameKeys", "array-contains", key).limit(limit * 3).get().catch(e => { console.error("Name search failed:", e); return { docs: [] }; }) : { docs: [] };
    const [byUsername, byName, byKeys] = await Promise.all([starts("username"), starts("nameLower"), byWord]);
    const found = new Map();
    [...byUsername.docs, ...byName.docs, ...byKeys.docs].forEach(d => found.set(d.id, keep(d)));
    const rank = c => ((c.username || "").startsWith(q) ? 0 : (c.nameLower || "").startsWith(q) ? 1 : 2);
    return [...found.values()].filter(c => rank(c) < 2 || matchesSearch(q, c))
      .sort((a, b) => rank(a) - rank(b) || a.displayName.localeCompare(b.displayName)).slice(0, limit);
  }

  // People who follow me that I don't follow back, newest first.
  function suggestFollowBack(me, connections, hidden = new Set()) {
    const known = new Set([...connections.following.keys(), ...connections.requested.keys()]);
    return followBack(connections.followers, me, known, new Set([...hidden, ...connections.blocked])).map(uid => ({ uid }));
  }

  // People who follow two or more of the people I follow. Reads the followers of
  // up to 15 of them; private people I don't follow aren't suggested.
  async function suggestAlike(me, connections, limit = 12) {
    const mine = [...connections.following.keys()].slice(0, 15);
    const lists = await Promise.all(mine.map(async uid => (await people(uid, "followee").catch(() => null) || []).map(follower => ({ follower, followee: uid }))));
    const known = new Set([...connections.following.keys(), ...connections.requested.keys()]);
    const found = similarFollows(lists.flat(), me, known, connections.blocked);
    const info = await getCards(found.slice(0, limit * 2).map(s => s.uid));
    return found.filter(s => info.get(s.uid) && !info.get(s.uid).isPrivate).slice(0, limit);
  }

  async function suggestFriends(me, connections, limit = 12) {
    const friends = [...connections.following.keys()].slice(0, 15);
    const lists = await Promise.all(friends.map(async uid => (await people(uid, "follower").catch(() => null) || []).map(followee => ({ follower: uid, followee }))));
    const known = new Set([...connections.following.keys(), ...connections.requested.keys()]);
    const found = friendsOfFriends(lists.flat(), me, known, connections.blocked);
    const info = await getCards(found.slice(0, limit * 2).map(s => s.uid));
    return found.filter(s => info.get(s.uid) && !info.get(s.uid).isPrivate).slice(0, limit);
  }

  async function suggestTaste(me, library, connections, limit = 12) {
    const mine = topIds(library);
    if (mine.length < 3) return [];
    const snap = await users.where("isPrivate", "==", false).where("top", "array-contains-any", mine.slice(0, IN)).limit(60).get();
    const known = new Set([...connections.following.keys(), ...connections.requested.keys()]);
    return similarTaste(mine, snap.docs.map(keep), me, known, connections.blocked).slice(0, limit);
  }

  // Public accounts that joined in the last 30 days, newest first, from the 60
  // newest cards. [{ uid, joined }], joined in milliseconds.
  async function suggestNew(me, connections, limit = 12) {
    const snap = await users.orderBy("createdAt", "desc").limit(60).get();
    const joined = snap.docs.map(keep).map(c => ({ ...c, joined: c.createdAt && c.createdAt.toMillis ? c.createdAt.toMillis() : 0 }));
    const when = new Map(joined.map(c => [c.uid, c.joined]));
    const known = new Set([...connections.following.keys(), ...connections.requested.keys()]);
    return newcomers(joined, me, known, connections.blocked).slice(0, limit).map(uid => ({ uid, joined: when.get(uid) }));
  }

  // Full profiles of these people that I'm allowed to see.
  async function visibleProfiles(uids) {
    const got = await Promise.all(uids.map(uid => profiles.doc(uid).get().then(s => (s.exists ? { uid, ...s.data() } : null), () => null)));
    return got.filter(Boolean);
  }

  return {
    getCards, claimUsername, refreshCard, usernameFree, uidFor, setDisplayName,
    watchConnections, follow, unfollow, removeFollower, approve, approveAll, block, unblock, report, people,
    feed, likes, like, unlike, likesOnMine, reviewsOf, saveReview, deleteReview, moveReviewRanks, diary, watchesOfTitle, logWatch, changeWatch, deleteWatch, matchPostsToPrivacy, search, suggestFriends, suggestTaste, suggestFollowBack, suggestAlike, suggestNew, visibleProfiles,
    forget: uid => cards.delete(uid),
  };
}
