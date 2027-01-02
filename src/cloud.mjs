// The Firestore side of the sync engine (src/core/sync.mjs). `firebase` and the
// database are passed in, so tests can point this at the emulator.
import { cardFields, nameKeys } from "./core/people.mjs";
import { LISTS, sameList } from "./core/sync.mjs";

const KEEP_BACKUPS = 30;

// hasCard(uid): this account has picked a username, so its public card is kept in
// step with its lists and privacy.
// documents: where Firestore's REST API keeps this database's documents.
// token(uid): that account's sign-in token.
// onCard(card): the public card, as a save has just written it.
// onElsewhere(uid): the profile was changed by something other than this page.
export function createCloud({ db, firebase, identity, documents, token, hasCard = () => false, onCard = () => {}, onElsewhere = () => {} }) {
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

  // The last save seen, and the one being made here, which the listener can hear of
  // before it's known to have worked.
  let seen = { uid: null, rev: null }, making = null;
  function noteRev(uid, rev) {
    if (seen.uid === uid && seen.rev !== rev) onElsewhere(uid);
    seen = { uid, rev };
  }

  return {
    watch(uid, onProfile, onError) {
      return profile(uid).onSnapshot({ includeMetadataChanges: true }, snap => {
        // Only what the server has confirmed. A cached "no profile" while
        // offline must never be mistaken for an account with nothing in it.
        if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        const profile = snap.exists ? snap.data() : null, rev = (profile && profile.rev) || 0;
        if (rev !== making) noteRev(uid, rev);
        onProfile(profile);
      }, onError);
    },

    async transact(uid, update) {
      const withItsCard = hasCard(uid);
      let written = null;
      const run = withCard => db.runTransaction(async tx => {
        written = making = null;
        const snap = await tx.get(profile(uid));
        const card = withCard ? await tx.get(db.collection("users").doc(uid)) : null;
        const stored = snap.exists ? snap.data() : null;
        noteRev(uid, (stored && stored.rev) || 0);
        const fields = update(stored);
        if (!fields) return;
        making = fields.rev;
        // Lists the account already holds as they are needn't be sent again. Judged by
        // the copy read here, which nothing can change before this is saved.
        const sent = { ...fields };
        LISTS.forEach(name => { if (stored && Array.isArray(stored[name]) && sameList(stored[name], fields[name])) delete sent[name]; });
        tx.set(profile(uid), {
          ...identity(),
          ...sent,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        if (card && card.exists) {
          const { displayName, username } = card.data();
          const shown = { ...cardFields(fields, fields.isPrivate), nameKeys: nameKeys(displayName, username), photoURL: identity().photoURL };
          tx.set(card.ref, shown, { merge: true });
          written = { uid, ...card.data(), ...shown };
        }
      });
      try {
        try {
          await run(withItsCard);
        } catch (e) {
          if (e.code !== "permission-denied" || !withItsCard) throw e;
          // Never let a card that can't be written hold up someone's rankings. (It
          // may also have been another device saving first; either way, go again.)
          await run(false);
        }
        if (making !== null) seen = { uid, rev: making };
      } finally {
        making = null;
      }
      if (written) onCard(written);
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

    // The copies labelled `since` or later, oldest first: only as many of them as needed,
    // since each is whole. Labels are days in UTC.
    async backupsSince(uid, since) {
      const found = await backups(uid).where(firebase.firestore.FieldPath.documentId(), ">=", since).get({ source: "server" });
      return found.docs.map(d => ({ label: d.id, data: d.data() })).sort((a, b) => (a.label < b.label ? -1 : 1));
    },

    async listBackups(uid) {
      const all = await backups(uid).get({ source: "server" });
      return all.docs.map(d => ({ label: d.id, data: d.data() })).sort((a, b) => b.label.localeCompare(a.label));
    },
  };
}
