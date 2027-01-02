# For the next app version

What the iPhone app still needs. Anything changed on the website that the app should match goes here, from whichever computer it was changed on. The app itself is finished on the Mac.

On the App Store now: 1.0.6, build 9. The next upload must be build 10 or higher (`ios/project.yml`).

## To do in the app

| Change | Where |
|---|---|
| Picking a username: the answer to “Who can see your rankings?” goes into the same save as the username, for the profile, the card and the posts so far. The website's `claimUsername` in `src/social.mjs` does this (`choice`). | `claim` in `ios/Movi/Cloud/FirestoreSocial.swift` |
| Letterboxd import: find a film by `primary_release_year`, then `year`, then the name alone, and check its name and year, as `bestAnswer` and `findFilm` in `src/core/letterboxd.mjs` do. Remakes come in as the original until then. | `search` in `Browse.swift`, `LetterboxdImportView.swift`, and a Swift test against `shared/fixtures/films.json` |
| Back in a matchup: one answer at a time, and “Change answer” in the message after the last one. Each session keeps the one before it (`previous` in `recordChoice`). | `RankingSession.swift`, `Ranker.swift` and the matchup screen |
| Quick or careful placing, from 16 titles: `createSession(…, { quick })` in `src/core/ranking.mjs`. Keep rough marks on the phone only, never in the profile: older versions read it. | `RankingSession.swift`, with the cases in `tests/core.test.mjs` |
| “Does this look right?”, up to two a day: `src/core/checks.mjs`. Swapping two titles makes no post. | A new file in `MoviCore`, and My Ranking |
| “Compare” in My Ranking, which shares `https://movirank.com/compare/<username>` (`?type=tv` for shows). Public accounts with five or more only. The page itself stays on the website. | My Ranking and Account |

## In the code, but not on people's phones yet

| Change | Still to check |
|---|---|
| Diary: adding, changing and removing a watch, and the line under each title, now follow the same rules as the website, in `ios/MoviCore`, and are checked by the same test cases (pull request 59) | Look at the diary screen on an iPhone. Only automated tests have been run on it. |

## Before sending it to Apple

- Before building, raise the version and build number in `ios/project.yml`.
- Try it on a real iPhone. `qa/qa-log.md` lists what has never been tried on one, under “What was not”.
- The text for the store is in `qa/app-store-text.md`. It needs a new “What’s New”.
- After it is released, update this page and the first line of `qa/app-store-text.md`.
