// The Firestore side of the sync engine (src/core/sync.mjs). `firebase` and the
// database are passed in, so tests can point this at the emulator.
const KEEP_BACKUPS = 30;

export function createCloud({ db, firebase, identity }) {
  const profile = uid => db.collection("profiles").doc(uid);
  const backups = uid => profile(uid).collection("backups");

  return {
    watch(uid, onProfile, onError) {
      return profile(uid).onSnapshot({ includeMetadataChanges: true }, snap => {
        // Only what the server has confirmed. A cached "no profile" while
        // offline must never be mistaken for an account with nothing in it.
        if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        onProfile(snap.exists ? snap.data() : null);
      }, onError);
    },

    transact(uid, update) {
      return db.runTransaction(async tx => {
        const snap = await tx.get(profile(uid));
        const fields = update(snap.exists ? snap.data() : null);
        if (!fields) return;
        tx.set(profile(uid), {
          ...identity(),
          ...fields,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      });
    },

    // Labels are dates, or dates with a time, so they sort oldest first. The
    // rules refuse to overwrite a copy, so the first with a label stands.
    async backup(uid, data, label) {
      const existing = await backups(uid).doc(label).get({ source: "server" });
      if (!existing.exists) {
        await backups(uid).doc(label).set({ ...data, savedAt: firebase.firestore.FieldValue.serverTimestamp() });
      }
      const all = await backups(uid).get({ source: "server" });
      const old = all.docs.map(d => d.id).sort().slice(0, -KEEP_BACKUPS);
      await Promise.all(old.map(id => backups(uid).doc(id).delete()));
    },

    async listBackups(uid) {
      const all = await backups(uid).get({ source: "server" });
      return all.docs.map(d => ({ label: d.id, data: d.data() })).sort((a, b) => b.label.localeCompare(a.label));
    },
  };
}
