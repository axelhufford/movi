// The Firestore side of deleting an account (src/core/deletion.mjs). `db` and
// `firebase` are passed in so tests can use the emulator. Only ever touches what
// belongs to `uid`; the rules allow nothing else. Blocks other people made, and
// reports, aren't this account's to remove.
import { chunks } from "./core/people.mjs";

const BATCH = 200;

export function createEraser({ db, firebase, uid }) {
  const doc = (collection, id) => db.collection(collection).doc(id);

  return {
    async isErased() {
      return (await doc("deleted", uid).get({ source: "server" })).exists;
    },

    async sweep() {
      const mine = [
        // Likes it gave, and likes on its posts (found even once the posts are gone).
        db.collectionGroup("likes").where("liker", "==", uid),
        db.collectionGroup("likes").where("owner", "==", uid),
        db.collection("activity").where("uid", "==", uid),
        db.collection("follows").where("follower", "==", uid),
        db.collection("follows").where("followee", "==", uid),
        db.collection("blocks").where("blocker", "==", uid),
        doc("profiles", uid).collection("backups"),
        doc("profiles", uid).collection("diary"),
        doc("notify", uid).collection("devices"),
      ];
      for (const query of mine) {
        const found = await query.get({ source: "server" });
        for (const part of chunks(found.docs, BATCH)) {
          // A transaction fails without a connection; a plain write would wait.
          await db.runTransaction(async tx => { part.forEach(d => tx.delete(d.ref)); });
        }
      }
    },

    // In one commit, so there is never a mark beside rankings, or neither.
    async erase() {
      await db.runTransaction(async tx => {
        const mark = await tx.get(doc("deleted", uid)), card = await tx.get(doc("users", uid));
        if (mark.exists) return;
        const name = card.exists ? card.data().username : null;
        const held = name ? await tx.get(doc("usernames", name)) : null;
        tx.set(doc("deleted", uid), { at: firebase.firestore.FieldValue.serverTimestamp() });
        tx.delete(doc("profiles", uid));
        tx.delete(doc("users", uid));
        tx.delete(doc("notify", uid));
        if (held && held.exists && held.data().uid === uid) tx.delete(held.ref);
      });
    },
  };
}

// A copy to keep, as a file.
export function rankingsCopy(library, now = new Date()) {
  const lists = {};
  ["movies", "tvShows", "watchlist", "tvWatchlist"].forEach(name => {
    lists[name] = (library[name] || []).map(m => ({ id: m.id, title: m.title, year: m.year || "", genre: m.genre || "" }));
  });
  return JSON.stringify({ app: "Movi", savedAt: now.toISOString(), ...lists }, null, 2);
}
