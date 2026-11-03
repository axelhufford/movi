#!/bin/bash
# Refresh Firebase Auth's sign-in helper pages, which movirank.com hosts itself
# under /__/auth/ (see authDomain in firebase-config.js). Serving them from our
# own domain keeps Google sign-in same-origin, so redirect sign-in still works in
# browsers that partition third-party storage. Firebase asks self-hosters to
# re-sync these files now and then to pick up fixes:
# https://firebase.google.com/docs/auth/web/redirect-best-practices#self-host-helper-code
#
# __/firebase/init.json is written by hand: the project has no Firebase Hosting
# site, so firebaseapp.com returns 404 for it.
set -euo pipefail
cd "$(dirname "$0")/.."

SRC="https://movi-3c57a.firebaseapp.com/__/auth"
mkdir -p __/auth

# GitHub Pages serves /__/auth/handler from handler.html, so the extensionless
# pages get a .html suffix. An extensionless file would be served as a download.
for f in handler iframe links; do
  curl -fsS "$SRC/$f" -o "__/auth/$f.html"
done
for f in handler.js iframe.js experiments.js links.js; do
  curl -fsS "$SRC/$f" -o "__/auth/$f"
done

echo "Synced Firebase auth helpers into __/auth/"
