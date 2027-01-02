// Following, over Firestore. The rules in firebase/firestore.rules decide what is
// allowed; this only asks. `db` and `firebase` are passed in so tests can use the
// emulator.
import { withChange, withWatch, withoutWatch } from "./core/diary.mjs";
import { reviewId, reviewRankChanges } from "./core/reviews.mjs";
import { readableCard, readablePost, readableProfile } from "./others.mjs";
import { USERNAME, cardFields, chunks, followBack, friendsOfFriends, matchesSearch, nameKeys, newcomers, searchKey, shownToOthers, similarFollows, similarTaste, topIds } from "./core/people.mjs";

const IN = 30; // Firestore's limit for an "in" query
const PAGE = 200;
// Without a connection the local copy answers as if there were nothing there, so
// everything shown is asked of the server, and fails when it can't be reached.
const SERVER = { source: "server" };
const refused = e => e.code === "permission-denied";

export function createSocial({ db, firebase }) {
  const now = () => firebase.firestore.FieldValue.serverTimestamp();
  const users = db.collection("users"), usernames = db.collection("usernames"), follows = db.collection("follows");
  const blocks = db.collection("blocks"), activity = db.collection("activity"), profiles = db.collection("profiles");
  const cards = new Map(); // uid -> { card, at }
  const asking = new Map(); // uid -> the request bringing its card
  const FRESH = 5 * 60 * 1000;
  // A transaction fails without a connection; a plain write would wait for one.
  const commit = work => db.runTransaction(async tx => { work(tx); });

  const keep = snap => {
    const card = snap.exists ? readableCard(snap.id, snap.data()) : null;
    cards.set(snap.id, { card, at: Date.now() });
    return card;
  };
  // After a change: whatever was known, or is on its way, may be from before it.
  const drop = uid => { cards.delete(uid); asking.delete(uid); };

  // Brings these cards: a promise of a Map of uid -> card, null for someone without one.
  function askCards(part) {
    const request = users.where(firebase.firestore.FieldPath.documentId(), "in", part).get(SERVER).then(snap => {
      const got = new Map(part.map(uid => [uid, null]));
      snap.docs.forEach(d => got.set(d.id, readableCard(d.id, d.data())));
      // Only what nobody has changed or asked for again since.
      got.forEach((card, uid) => { if (asking.get(uid) === request) cards.set(uid, { card, at: Date.now() }); });
      return got;
    }).finally(() => part.forEach(uid => { if (asking.get(uid) === request) asking.delete(uid); }));
    part.forEach(uid => asking.set(uid, request));
    return request;
  }

  // Someone being asked for already isn't asked for twice, unless it has to be `fresh`.
  async function getCards(uids, { fresh = false } = {}) {
    const found = new Map(), want = [], waits = new Set();
    new Set(uids).forEach(uid => {
      const held = cards.get(uid);
      if (!fresh && held && Date.now() - held.at <= FRESH) found.set(uid, held.card);
      else if (!fresh && asking.has(uid)) waits.add(asking.get(uid));
      else want.push(uid);
    });
    const answers = await Promise.all([...waits, ...chunks(want, IN).map(askCards)]);
    answers.forEach(got => got.forEach((card, uid) => { if (!found.has(uid)) found.set(uid, card); }));
    return new Map([...new Set(uids)].map(uid => [uid, found.get(uid)]).filter(([, card]) => card));
  }

  // My card as a save has just written it. onCard(fn) hears of each one.
  const listeners = new Set();
  function cardSaved(card) {
    drop(card.uid);
    cards.set(card.uid, { card, at: Date.now() });
    listeners.forEach(tell => tell(card));
  }
  function onCard(tell) {
    listeners.add(tell);
    return () => listeners.delete(tell);
  }

  // Claims `name`, and makes the account's card (and an empty profile, for a new
  // account) the first time. Returns { card, created }. Throws { code: "taken" }.
  // `choice` is who may see the account, if they were asked: true for private, null if
  // not. The profile, the card and the posts so far change in that same save, so a
  // private account is never public after it. `isPrivate` is for a new profile.
  async function claimUsername(user, name, { displayName, library, isPrivate, choice = null }) {
    let created = false, written = null;
    const shownToAll = choice === true
      ? (await activity.where("uid", "==", user.uid).where("visibility", "==", "public").limit(200).get(SERVER)).docs.map(d => d.ref) : [];
    await db.runTransaction(async tx => {
      const cardRef = users.doc(user.uid), profileRef = profiles.doc(user.uid);
      const [taken, card, profile] = [await tx.get(usernames.doc(name)), await tx.get(cardRef), await tx.get(profileRef)];
      if (taken.exists && taken.data().uid !== user.uid) throw Object.assign(new Error("taken"), { code: "taken" });
      created = !profile.exists;
      const old = card.exists ? card.data().username : null;
      const before = profile.exists && !!profile.data().isPrivate;
      const hidden = choice !== null ? choice : profile.exists ? before : !!isPrivate;
      const shown = (displayName || (card.exists && card.data().displayName) || user.displayName || name).trim().slice(0, 50);
      if (!profile.exists) {
        tx.set(profileRef, {
          displayName: shown, photoURL: user.photoURL || null, isPrivate: hidden, rev: 1, removed: {}, updatedAt: now(),
          movies: [], tvShows: [], watchlist: [], tvWatchlist: [],
          movieCount: 0, tvShowCount: 0, watchlistCount: 0, tvWatchlistCount: 0,
        });
      } else if (hidden !== before) {
        tx.set(profileRef, { isPrivate: hidden, rev: (profile.data().rev || 0) + 1, updatedAt: now() }, { merge: true });
      }
      shownToAll.forEach(ref => tx.update(ref, { visibility: "followers" }));
      if (!taken.exists) tx.set(usernames.doc(name), { uid: user.uid });
      const fields = {
        username: name, displayName: shown, nameLower: shown.toLowerCase(), nameKeys: nameKeys(shown, name), photoURL: user.photoURL || null,
        ...cardFields(profile.exists ? profile.data() : library || {}, hidden),
        createdAt: card.exists && card.data().createdAt ? card.data().createdAt : now(),
      };
      written = { uid: user.uid, ...fields };
      tx.set(cardRef, fields);
      if (old && old !== name) tx.delete(usernames.doc(old));
    });
    drop(user.uid);
    // The name is theirs by now, even if the card can't be read back.
    const card = await getCards([user.uid]).then(m => m.get(user.uid), () => null);
    return { card: card || written, created };
  }

  // Brings the card into line with the lists and the name, if it isn't. True if
  // it changed. (Cards made before name search get their search keys here.)
  async function refreshCard(card, library, isPrivate) {
    const next = { ...cardFields(library, isPrivate), nameKeys: nameKeys(card.displayName, card.username) };
    const same = card.isPrivate === next.isPrivate && card.movieCount === next.movieCount && card.tvShowCount === next.tvShowCount
      && JSON.stringify(card.top || []) === JSON.stringify(next.top) && JSON.stringify(card.nameKeys || []) === JSON.stringify(next.nameKeys);
    if (same) return false;
    await users.doc(card.uid).update(next);
    drop(card.uid);
    return true;
  }

  async function usernameFree(name, uid) {
    const snap = await usernames.doc(name).get(SERVER);
    return !snap.exists || snap.data().uid === uid;
  }

  async function uidFor(name) {
    if (!USERNAME.test(name)) return null;
    const snap = await usernames.doc(name).get(SERVER);
    return snap.exists ? snap.data().uid : null;
  }

  async function setDisplayName(uid, name, username) {
    const shown = name.trim();
    await commit(tx => tx.update(users.doc(uid), { displayName: shown, nameLower: shown.toLowerCase(), nameKeys: nameKeys(shown, username) }));
    drop(uid);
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
    // Nothing counts until the server has answered: offline, the local copy is empty,
    // which isn't the same as following nobody.
    const watch = (query, key, take) => query.onSnapshot({ includeMetadataChanges: true }, snap => {
      if (seen[key] ? !snap.docChanges().length : snap.metadata.fromCache) return;
      take(snap);
      seen[key] = true;
      tell();
    }, onError);
    const stops = [
      watch(follows.where("follower", "==", uid), "out", s => split(s, "followee", "following", "requested")),
      watch(follows.where("followee", "==", uid), "in", s => split(s, "follower", "followers", "requests")),
      watch(blocks.where("blocker", "==", uid), "blocks", s => { state.blocked = new Set(s.docs.map(d => d.data().blocked)); }),
    ];
    return () => stops.forEach(stop => stop());
  }

  // "active" or "pending". The rules know whether the other account is private;
  // the card may be a moment behind, so try the other way if refused.
  async function follow(me, uid) {
    const card = (await getCards([uid], { fresh: true })).get(uid);
    const write = status => commit(tx => tx.set(follows.doc(me + "_" + uid), { follower: me, followee: uid, status, createdAt: now() }));
    const first = card && card.isPrivate ? "pending" : "active";
    try {
      await write(first);
      return first;
    } catch (e) {
      if (!refused(e)) throw e;
      const second = first === "active" ? "pending" : "active";
      await write(second);
      return second;
    }
  }

  const unfollow = (me, uid) => commit(tx => tx.delete(follows.doc(me + "_" + uid)));
  const removeFollower = (me, uid) => commit(tx => tx.delete(follows.doc(uid + "_" + me)));
  const approve = (me, uid) => commit(tx => tx.update(follows.doc(uid + "_" + me), { status: "active" }));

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
    await commit(tx => {
      tx.set(blocks.doc(me + "_" + uid), { blocker: me, blocked: uid, createdAt: now() });
      if (connections.following.has(uid) || connections.requested.has(uid)) tx.delete(follows.doc(me + "_" + uid));
      if (connections.followers.has(uid) || connections.requests.has(uid)) tx.delete(follows.doc(uid + "_" + me));
    });
    try {
      const group = db.collectionGroup("likes");
      const found = await Promise.all([group.where("owner", "==", me).where("liker", "==", uid).get(SERVER), group.where("liker", "==", me).where("owner", "==", uid).get(SERVER)]);
      for (const part of chunks(found.flatMap(s => s.docs), 400)) {
        await commit(tx => part.forEach(d => tx.delete(d.ref)));
      }
    } catch (e) {
      console.error("Couldn't clear likes after blocking:", e);
    }
  }

  const unblock = (me, uid) => commit(tx => tx.delete(blocks.doc(me + "_" + uid)));

  // `post` names the review reported, when it's one.
  const report = (me, uid, reason, details, post) => commit(tx => tx.set(db.collection("reports").doc(), {
    reporter: me, reported: uid, reason, details: (details || "").slice(0, 500), createdAt: now(), ...(post ? { post } : {}),
  }));

  // Someone's followers ("followee") or who they follow ("follower"), or null if
  // they're private and I don't follow them. Up to PAGE.
  async function people(uid, side) {
    try {
      const snap = await follows.where(side, "==", uid).where("status", "==", "active").limit(PAGE).get(SERVER);
      const other = side === "followee" ? "follower" : "followee";
      return snap.docs.map(d => d.data()[other]);
    } catch (e) {
      if (refused(e)) return null;
      throw e;
    }
  }

  // ─── Feed ─────────────────────────────────────────────────

  // The newest posts from these people, newest first. Public posts need no
  // lookup, so they're asked for at once (one query per 30 people), alongside the
  // cards that say who is private; then one query for each private person, no further
  // back than the public posts that will show.
  async function feed(uids, limit = 30, me = null) {
    let problem = null, worked = false;
    const read = async (query, oldest) => {
      try {
        const newest = query.orderBy("timestamp", "desc");
        const snap = await (oldest ? newest.endAt(oldest) : newest).limit(limit).get(SERVER);
        worked = true;
        return snap.docs.map(d => { const post = readablePost(d.data(), me); return post && { ...post, _id: d.id }; }).filter(Boolean);
      } catch (e) {
        // One person may have just gone private or blocked me; keep the rest. Only
        // everything failing is a failure.
        console.error("Part of the feed couldn't load:", e);
        problem = problem || e;
        return [];
      }
    };
    const [known, ...open] = await Promise.all([
      getCards(uids),
      ...chunks(uids, IN).map(part => read(activity.where("uid", "in", part).where("visibility", "==", "public"))),
    ]);
    const closed = uids.filter(uid => known.get(uid) && known.get(uid).isPrivate);
    const time = e => (e.timestamp && e.timestamp.toMillis ? e.timestamp.toMillis() : 0);
    const last = open.flat().sort((a, b) => time(b) - time(a))[limit - 1];
    const shut = await Promise.all(closed.map(uid => read(activity.where("uid", "==", uid), last && time(last) ? last.timestamp : null)));
    if (problem && !worked) throw problem;
    const byId = new Map([...open, ...shut].flat().map(e => [e._id, e]));
    return [...byId.values()].sort((a, b) => time(b) - time(a)).slice(0, limit);
  }

  // ─── Likes ────────────────────────────────────────────────
  // One per person, at activity/{post}/likes/{liker}. The rules check the rest.

  const likesOn = id => activity.doc(id).collection("likes");
  const likedAt = d => { const t = d.data({ serverTimestamps: "estimate" }).createdAt; return t && t.toMillis ? t.toMillis() : 0; };

  // Who liked each of these posts: Map of post id -> [{ liker, at }]. Posts whose
  // likes couldn't load are left out.
  async function likes(postIds) {
    const got = await Promise.all(postIds.map(id => likesOn(id).get(SERVER).then(
      s => [id, s.docs.map(d => ({ liker: d.id, at: likedAt(d) }))],
      e => { console.error("Likes couldn't load:", e); return null; })));
    return new Map(got.filter(Boolean));
  }

  const like = (me, post) => commit(tx => tx.set(likesOn(post._id).doc(me), { liker: me, owner: post.uid, createdAt: now() }));
  const unlike = (me, post) => commit(tx => tx.delete(likesOn(post._id).doc(me)));

  // The newest likes on my posts, each with its post: [{ liker, post, at }]. Likes
  // on posts that have since gone are left out.
  async function likesOnMine(me, limit = 50) {
    const snap = await db.collectionGroup("likes").where("owner", "==", me).orderBy("createdAt", "desc").limit(limit).get(SERVER);
    const postOf = d => d.ref.parent.parent.id;
    const ids = [...new Set(snap.docs.map(postOf))];
    const posts = new Map(await Promise.all(ids.map(id => activity.doc(id).get(SERVER).then(
      s => [id, s.exists ? { ...s.data(), _id: id } : null], e => { if (refused(e)) return [id, null]; throw e; }))));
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
    const ask = q => q.get(SERVER).then(s => s.docs.map(withTime).map(r => readablePost(r, me)).filter(Boolean));
    // One private person may have just blocked me; the rest still show.
    const askOf = uid => ask(of.where("uid", "==", uid)).catch(e => { if (refused(e)) return []; throw e; });
    const known = following.length ? await getCards(following) : new Map();
    const closed = following.filter(uid => known.get(uid) && known.get(uid).isPrivate);
    const parts = await Promise.all([ask(of.where("visibility", "==", "public").limit(100)), ...(me ? [ask(of.where("uid", "==", me))] : []), ...closed.map(askOf)]);
    return parts.flat();
  }

  // Writes a new review, or rewords mine. `had` is the review as it was, if any.
  async function saveReview(me, { movie, isTV, rank, text, spoilers, isPrivate, identity }, had) {
    const ref = activity.doc(reviewId(me, movie.id, isTV));
    const who = { displayName: identity.displayName, photoURL: identity.photoURL || null };
    const at = Number.isInteger(rank) ? rank : null;
    return commit(tx => (had ? tx.update(ref, { text, spoilers: !!spoilers, rank: at, editedAt: now(), ...who }) : tx.set(ref, {
      uid: me, ...who, timestamp: now(), type: "review", movie: { id: movie.id, title: movie.title, poster: movie.poster || null },
      rank: at, count: null, isTV: !!isTV, visibility: isPrivate ? "followers" : "public", text, spoilers: !!spoilers,
    }))).finally(forgetReviews);
  }

  // My reviews and the ranks on them, kept so that ranking a title doesn't read them all
  // again: { me, at, newest, list }. `newest` is when I last posted anything, for asking
  // whether another device has posted since.
  let myReviews = null, reviewChanges = 0;
  // Something may have changed them. A check under way won't put its older list back.
  function forgetReviews() {
    myReviews = null;
    reviewChanges++;
  }
  const RECENT = 20;

  async function readMyReviews(me) {
    const posts = activity.where("uid", "==", me).orderBy("timestamp", "desc");
    const reviewsIn = snap => snap.docs.map(d => ({ _id: d.id, ...d.data() })).filter(p => p.type === "review")
      .map(p => ({ _id: p._id, movieId: p.movie && p.movie.id, isTV: !!p.isTV, rank: p.rank }));
    // A post still being sent has no time yet.
    const newestIn = snap => snap.docs.map(d => d.data().timestamp).find(Boolean) || null;
    const held = myReviews;
    if (held && held.me === me && Date.now() - held.at <= FRESH) {
      const since = await (held.newest ? posts.endBefore(held.newest) : posts).limit(RECENT).get(SERVER);
      if (since.docs.length < RECENT) {
        const found = reviewsIn(since), ids = new Set(found.map(r => r._id));
        return { ...held, newest: newestIn(since) || held.newest, list: [...held.list.filter(r => !ids.has(r._id)), ...found] };
      }
    }
    const newest = newestIn(await posts.limit(1).get(SERVER));
    const list = reviewsIn(await activity.where("uid", "==", me).where("type", "==", "review").get(SERVER));
    return { me, at: Date.now(), newest, list };
  }

  // Moves the rank on my reviews to where their titles stand in my lists now. Safe to
  // run again: it only touches reviews that are wrong. Returns how many moved. One at a
  // time, as each starts from the ranks the one before left; only the newest lists count.
  let checks = { me: null, asked: 0, last: Promise.resolve() };
  function moveReviewRanks(me, lists) {
    if (checks.me !== me) checks = { me, asked: 0, last: Promise.resolve() };
    const queue = checks, turn = ++queue.asked;
    const check = queue.last.then(() => (turn === queue.asked ? checkReviewRanks(me, lists) : 0));
    queue.last = check.catch(() => {});
    return check;
  }

  async function checkReviewRanks(me, { movies, tvShows }) {
    const before = reviewChanges, kept = !!myReviews;
    const mine = await readMyReviews(me);
    const changes = reviewRankChanges(mine.list, movies, tvShows);
    try {
      for (const part of chunks(changes, 400)) {
        const batch = db.batch();
        part.forEach(c => batch.update(activity.doc(c.id), { rank: c.rank }));
        await batch.commit();
      }
    } catch (e) {
      forgetReviews();
      // A review kept here may have been deleted on another device.
      if (kept) return checkReviewRanks(me, { movies, tvShows });
      throw e;
    }
    const moved = new Map(changes.map(c => [c.id, c.rank]));
    if (before === reviewChanges) myReviews = { ...mine, list: mine.list.map(r => (moved.has(r._id) ? { ...r, rank: moved.get(r._id) } : r)) };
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

  // Whatever shows my diary hears of each change once it's saved, as a function that
  // takes the watches it has and gives them with the change made.
  const readers = new Set();
  const tellReaders = change => readers.forEach(tell => tell(change));
  function onDiary(tell) {
    readers.add(tell);
    return () => readers.delete(tell);
  }

  // Someone's diary, newest day first, as `me` sees it: as much of it as the app loads.
  // Throws when this account may not see it.
  async function diary(uid, me, limit = uid === me ? 1000 : 500) {
    const snap = await diaryOf(uid).orderBy("day", "desc").limit(limit).get(SERVER);
    const shown = e => (uid === me ? e : { ...e, ...shownToOthers({ id: e.titleId, title: e.title, year: e.year, poster: e.poster }) });
    return snap.docs.map(asEntry).filter(e => typeof e.title === "string" && typeof e.day === "string").map(shown);
  }

  // My watches of one title.
  async function watchesOfTitle(me, titleId, isTV) {
    const snap = await diaryOf(me).where("titleId", "==", titleId).where("isTV", "==", !!isTV).get(SERVER);
    return snap.docs.map(asEntry);
  }

  async function logWatch(me, { movie, isTV, day, rewatch }) {
    const ref = diaryOf(me).doc();
    const entry = { titleId: movie.id, isTV: !!isTV, title: movie.title || "", poster: movie.poster || null, year: String(movie.year || ""), day, rewatch: !!rewatch };
    await commit(tx => tx.set(ref, { ...entry, at: now() }));
    tellReaders(watches => withWatch(watches, { ...entry, _id: ref.id, at: Date.now() }));
    return ref.id;
  }

  async function changeWatch(me, id, { day, rewatch }) {
    await commit(tx => tx.update(diaryOf(me).doc(id), { day, rewatch: !!rewatch }));
    tellReaders(watches => withChange(watches, id, { day, rewatch }));
  }
  async function deleteWatch(me, id) {
    await commit(tx => tx.delete(diaryOf(me).doc(id)));
    tellReaders(watches => withoutWatch(watches, id));
  }

  // With its likes, which would otherwise come back on a new review of the title.
  async function deleteReview(review) {
    const ref = activity.doc(review._id);
    const liked = await ref.collection("likes").get(SERVER);
    try {
      for (const part of chunks([...liked.docs.map(d => d.ref), ref], 400)) await commit(tx => part.forEach(doc => tx.delete(doc)));
    } finally { forgetReviews(); }
  }

  // Who may see my older posts follows my privacy. Safe to run again: it only
  // touches posts that are wrong.
  async function matchPostsToPrivacy(uid, isPrivate) {
    const wrong = isPrivate ? "public" : "followers";
    for (;;) {
      const snap = await activity.where("uid", "==", uid).where("visibility", "==", wrong).limit(200).get(SERVER);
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
    const starts = field => users.where(field, ">=", q).where(field, "<", q + "").limit(limit).get(SERVER);
    const key = searchKey(q);
    // Cards from before name search have no keys yet; the two range queries still find those.
    const byWord = key ? users.where("nameKeys", "array-contains", key).limit(limit * 3).get(SERVER).catch(e => { console.error("Name search failed:", e); return { docs: [] }; }) : { docs: [] };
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
    const snap = await users.where("isPrivate", "==", false).where("top", "array-contains-any", mine.slice(0, IN)).limit(60).get(SERVER);
    const known = new Set([...connections.following.keys(), ...connections.requested.keys()]);
    return similarTaste(mine, snap.docs.map(keep), me, known, connections.blocked).slice(0, limit);
  }

  // Public accounts that joined in the last 30 days, newest first, from the 60
  // newest cards. [{ uid, joined }], joined in milliseconds.
  async function suggestNew(me, connections, limit = 12) {
    const snap = await users.orderBy("createdAt", "desc").limit(60).get(SERVER);
    const joined = snap.docs.map(keep).map(c => ({ ...c, joined: c.createdAt && c.createdAt.toMillis ? c.createdAt.toMillis() : 0 }));
    const when = new Map(joined.map(c => [c.uid, c.joined]));
    const known = new Set([...connections.following.keys(), ...connections.requested.keys()]);
    return newcomers(joined, me, known, connections.blocked).slice(0, limit).map(uid => ({ uid, joined: when.get(uid) }));
  }

  // Full profiles of these people that I'm allowed to see. `raw` leaves their titles
  // as stored, for an admin's changes, which are written back.
  async function visibleProfiles(uids, { raw = false } = {}) {
    const got = await Promise.all(uids.map(uid => profiles.doc(uid).get(SERVER).then(s => (s.exists ? { uid, ...s.data() } : null), e => { if (refused(e)) return null; throw e; })));
    return got.filter(Boolean).map(p => (raw ? p : readableProfile(p)));
  }

  return {
    getCards, claimUsername, refreshCard, usernameFree, uidFor, setDisplayName,
    watchConnections, follow, unfollow, removeFollower, approve, approveAll, block, unblock, report, people,
    feed, likes, like, unlike, likesOnMine, reviewsOf, saveReview, deleteReview, moveReviewRanks, diary, onDiary, watchesOfTitle, logWatch, changeWatch, deleteWatch, matchPostsToPrivacy, search, suggestFriends, suggestTaste, suggestFollowBack, suggestAlike, suggestNew, visibleProfiles,
    forget: drop, cardSaved, onCard, reviewsChanged: forgetReviews,
  };
}
