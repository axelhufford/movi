// One-off: gives accounts from before following a card and a username, has them
// follow each other, and marks their older posts with who may see them. It reads
// profiles and never writes to them.
//
// Needs the step 3 rules (firebase/rollout/3-follow-migration.rules) and the admin
// signed in on movirank.com. Bundle it, paste it into the console, read the plan,
// then run  await moviMigrate({ apply: true })
//   npx esbuild scripts/migrate-follow.mjs --bundle --format=iife
//
// Safe to run again: anything already there is left alone.
import { cardFields, chunks, displayNameProblem, suggestUsernames } from "../src/core/people.mjs";

async function moviMigrate({ apply = false } = {}) {
  const db = firebase.firestore();
  const now = () => firebase.firestore.FieldValue.serverTimestamp();
  const [profiles, users, posts] = await Promise.all(["profiles", "users", "activity"].map(c => db.collection(c).get({ source: "server" })));
  const people = profiles.docs.map(d => ({ uid: d.id, ...d.data() })).sort((a, b) => a.uid.localeCompare(b.uid));
  const carded = new Map(users.docs.map(d => [d.id, d.data()]));
  const taken = new Set([...carded.values()].map(c => c.username));

  const newCards = people.filter(p => !carded.has(p.uid)).map(p => {
    const name = String(p.displayName || "").trim().slice(0, 50);
    const displayName = displayNameProblem(name) ? "Movi fan" : name;
    const [username] = suggestUsernames(displayName, taken, 1);
    taken.add(username);
    return { uid: p.uid, card: {
      username, displayName, nameLower: displayName.toLowerCase(), photoURL: p.photoURL || null,
      ...cardFields(p, !!p.isPrivate), createdAt: now(),
    } };
  });

  // Everyone who was here follows everyone else. A private account still approves
  // its own followers, so nobody is put straight in.
  const before = people.filter(p => newCards.some(c => c.uid === p.uid));
  const wanted = before.flatMap(a => before.filter(b => b.uid !== a.uid && !b.isPrivate).map(b => [a.uid, b.uid]));
  const isPrivate = new Map(people.map(p => [p.uid, !!p.isPrivate]));
  const untagged = posts.docs.filter(d => !d.data().visibility);

  console.log(`${apply ? "Applying" : "Plan (nothing written)"}: ${people.length} profiles, ${newCards.length} new cards, ${wanted.length} follows, ${untagged.length} posts to mark`);
  console.table(newCards.map(c => ({ name: c.card.displayName, username: c.card.username, private: c.card.isPrivate, movies: c.card.movieCount, shows: c.card.tvShowCount })));
  const plan = { profiles: people.length, cards: newCards.length, follows: wanted.length, posts: untagged.length };
  if (!apply) return plan;

  const write = async (items, each) => {
    for (const part of chunks(items, 200)) {
      const batch = db.batch();
      part.forEach(item => each(batch, item));
      await batch.commit();
    }
  };
  // Follows first and cards last, so running it again after a failure still knows
  // who is left to do.
  await write(untagged, (batch, d) => batch.update(d.ref, { visibility: isPrivate.get(d.data().uid) ? "followers" : "public" }));
  await write(wanted, (batch, [a, b]) => batch.set(db.collection("follows").doc(a + "_" + b), { follower: a, followee: b, status: "active", createdAt: now() }));
  await write(newCards, (batch, { uid, card }) => {
    batch.set(db.collection("usernames").doc(card.username), { uid });
    batch.set(db.collection("users").doc(uid), card);
  });
  console.log("Done.");
  return plan;
}

window.moviMigrate = moviMigrate;
