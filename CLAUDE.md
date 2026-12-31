# Movirank

A website (movirank.com) and an iPhone app for ranking movies and TV shows, run by Axel Hufford. Real people use both, and **nobody may lose their rankings**. This file is for Claude on every computer Axel works from.

This repo is public, and movirank.com serves its files, this one included. Never commit keys, passwords, App Store drafts, people's data or private notes.

## Every session

- Start with `git fetch`, and pull if behind. If the branches have diverged, stop and tell Axel.
- Work on a branch. Commit finished work before the session ends.
- Ask Axel before each of these: pushing or merging to `main`, publishing rules or functions, uploading or submitting the app, and changing the App Store page. A yes covers that one time.
- The website can be worked on from any computer. The iPhone app is built and sent to Apple only from the Mac, which has its settings files.

## What goes live, and how

- **The website:** merging to `main` puts it live within a minute or so (Cloudflare Pages).
- **Database rules and notifications:** a merge does not publish them. After `npm ci` here and in `firebase/functions`: `npx -y firebase-tools@15.37.0 deploy --only firestore:rules,functions --project movi-3c57a`. If `firebase/firestore.indexes.json` changed, add `firestore:indexes` to that list. First save the rules that are live as the next number in `firebase/rollout/`.
- **Older app versions stay on people's phones.** Don't change rules or stored data in a way that breaks them.
- **Back up before and after every merge and every publish**, with `python3 -I "$HOME/movi-backups/backup.py"` (`py` instead of `python3` on Windows, in PowerShell or Git Bash). The script is private and not in this repo. If it reports a list that got shorter, stop. If this computer doesn't have it, don't merge or publish here.

## Trying things out

Never test with real accounts, or follow, like, message or edit a real person. Use the practice server, with made-up accounts:

1. `npm ci`, once (Node 22 or newer).
2. `npm run practice` (needs Java 21 or newer).
3. `python3 server.py` (`py server.py` on Windows), then open http://localhost:8080/?practice

Without `?practice`, the page uses real accounts. The practice server starts empty and forgets everything when it stops. On Windows, its Java part can keep running after that: check that port 8085 is free, and if not, stop the `java.exe` that holds it. In the app, set `MOVI_EMULATOR=1` in the Xcode scheme.

## Building and testing

- The website's code is in `src/`. `app.js`, `app.js.map` and the `?v=` names in `index.html` are built from it: run `npm run build` and commit them too.
- After editing a data file such as `movies.js`, run `npm run build` as well.
- `npm test` runs the website's tests. `npm run test:rules` runs the database rules' tests; stop the practice server first, as both use port 8085.
- The app, on the Mac: `xcodegen` in `ios/`, then the Movi scheme's tests on a simulator, and `swift test --package-path ios/MoviCore`.

## Keeping the website and the app the same

What both sides share is in `src/core/`, and again in Swift in `ios/MoviCore/`. When it changes:

- `npm run fixtures`, and read the diff. Both sides are tested against `shared/fixtures/`.
- `npm run ios:awards` after changing awards, and `node scripts/export-ios-data.mjs` after changing `movies.js`, `tvshows.js` or the popular titles.
- Use the words in `qa/wording.md`, and update the row in `qa/parity.md`.
- If the app still needs a change, add it to `qa/next-app-version.md`.

`qa/qa-log.md` has the known problems, and what has been checked and what hasn't.

## Looks wrong, but is on purpose

- People see “Movirank”. “movi” stays in the repo, bundle IDs, storage keys, the Firebase project and saved copies.
- The Firebase and TMDB keys in the code are meant for the browser, so they are public. Any other key is a secret.
- Keep the `msvalidate.01` tag in `index.html`: Bing needs it.
- Title and profile pages (`/movie`, `/tv`, `/u`) are kept out of search results.
- The website is light unless someone chooses dark, and the app's Letterboxd import only adds.
