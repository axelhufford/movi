// Firebase Cloud Functions: push notifications for the iPhone app.
// Built into lib/index.js by `npm run functions:build` (the deploy runs it), which
// brings in src/core/push.mjs. Needs the Blaze plan, and an APNs key in Firebase.
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { setGlobalOptions } from "firebase-functions/v2";
import { onDocumentCreated, onDocumentUpdated } from "firebase-functions/v2/firestore";
import { createNotifier, message } from "./notify.mjs";

// Firestore's own location: triggers must run beside the database.
setGlobalOptions({ region: "us-central1", maxInstances: 5, memory: "256MiB" });

initializeApp();
const db = getFirestore();
const read = async path => {
  const snap = await db.doc(path).get();
  return snap.exists ? snap.data() : null;
};

// A token that will never work again; its device is forgotten.
const GONE = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token"]);

const notifier = createNotifier({
  card: uid => read(`users/${uid}`),
  settings: uid => read(`notify/${uid}`),
  devices: async uid => (await db.collection(`notify/${uid}/devices`).get()).docs
    .map(d => ({ id: d.id, token: d.get("token") }))
    .filter(d => typeof d.token === "string" && d.token),
  forget: (uid, id) => db.doc(`notify/${uid}/devices/${id}`).delete(),
  profile: uid => read(`profiles/${uid}`),
  post: id => read(`activity/${id}`),
  likeCount: async id => (await db.collection(`activity/${id}/likes`).count().get()).data().count,
  followers: async uid => (await db.collection("follows").where("followee", "==", uid).where("status", "==", "active").get()).docs
    .map(d => d.get("follower")),
  blocked: async uid => (await db.collection("blocks").where("blocker", "==", uid).get()).docs.map(d => d.get("blocked")),
  send: async (push, tokens) => {
    const sent = await getMessaging().sendEachForMulticast(message(push, tokens));
    return sent.responses.map(r => ({ ok: r.success, gone: !r.success && GONE.has(r.error && r.error.code) }));
  },
});

export const pushOnFollow = onDocumentCreated("follows/{id}", event => notifier.followCreated(event.data && event.data.data()));

export const pushOnApproval = onDocumentUpdated("follows/{id}", event =>
  notifier.followChanged(event.data && event.data.before.data(), event.data && event.data.after.data()));

export const pushOnLike = onDocumentCreated("activity/{post}/likes/{liker}", event =>
  notifier.liked(event.params.post, event.data && event.data.data()));

export const pushOnReview = onDocumentCreated("activity/{post}", event =>
  notifier.posted(event.params.post, event.data && event.data.data()));
