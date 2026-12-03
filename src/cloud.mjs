// The Firestore side of the sync engine (src/core/sync.mjs). `firebase` and the
// database are passed in, so tests can point this at the emulator.
import { cardFields, nameKeys } from "./core/people.mjs";

const KEEP_BACKUPS = 30;

// hasCard(uid): this account has picked a username, so its public card is kept in
// step with its lists and privacy.
// documents: where Firestore's REST API keeps this database's documents.
// token(uid): that account's sign-in token.
export function createCloud({ db, firebase, identity, documents, token, hasCard = () => false }) {
  const profile = uid => db.collection("profiles").doc(uid);
  const backups = uid => profile(uid).collection("backups");

  // The ids alone, oldest first. Every backup is a whole copy of someone's lists,
  // and the compat SDK can neither count them nor leave out what's in them.
  async function backupIds(uid) {
    const name = [{ fieldPath: "__name__" }];
    const response = await fetch(`${documents}/profiles/${encodeURIComponent(uid)}:runQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + await token(uid) },
      body: JSON.stringify({ structuredQuery: {
        select: { fields: name },
        from: [{ collectionId: "backups" }],
        orderBy: [{ field: name[0], direction: "ASCENDING" }],
      } }),
    });
    if (!response.ok) throw new Error("Couldn't list backups: " + response.status);
    const rows = await response.json();
    if (rows.some(row => row.error)) throw new Error("Couldn't list backups");
    return rows.filter(row => row.document).map(row => row.document.name.split("/").pop());
  }

  return {
    watch(uid, onProfile, onError) {
      return profile(uid).onSnapshot({ includeMetadataChanges: true }, snap => {
        // Only what the server has confirmed. A cached "no profile" while
        // offline must never be mistaken for an account with nothing in it.
        if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        onProfile(snap.exists ? snap.data() : null);
      }, onError);
    },

    async transact(uid, update) {
      const run = withCard => db.runTransaction(async tx => {
        const snap = await tx.get(profile(uid));
        const card = withCard ? await tx.get(db.collection("users").doc(uid)) : null;
        const fields = update(snap.exists ? snap.data() : null);
        if (!fields) return;
        tx.set(profile(uid), {
          ...identity(),
          ...fields,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        if (card && card.exists) {
          const { displayName, username } = card.data();
          tx.set(card.ref, { ...cardFields(fields, fields.isPrivate), nameKeys: nameKeys(displayName, username), photoURL: identity().photoURL }, { merge: true });
        }
      });
      if (!hasCard(uid)) return run(false);
      try {
        await run(true);
      } catch (e) {
        if (e.code !== "permission-denied") throw e;
        // Never let a card that can't be written hold up someone's rankings. (It
        // may also have been another device saving first; either way, go again.)
        await run(false);
      }
    },

    // Labels are dates, or dates with a time, so they sort oldest first. The
    // rules refuse to overwrite a copy, so the first with a label stands.
    async backup(uid, data, label) {
      const existing = await backups(uid).doc(label).get({ source: "server" });
      if (!existing.exists) {
        await backups(uid).doc(label).set({ ...data, savedAt: firebase.firestore.FieldValue.serverTimestamp() });
      }
      const old = (await backupIds(uid)).sort().slice(0, -KEEP_BACKUPS);
      await Promise.all(old.map(id => backups(uid).doc(id).delete()));
    },

    async listBackups(uid) {
      const all = await backups(uid).get({ source: "server" });
      return all.docs.map(d => ({ label: d.id, data: d.data() })).sort((a, b) => b.label.localeCompare(a.label));
    },
  };
}
