# For the next app version

What the iPhone app still needs. Anything changed on the website that the app should match goes here, from whichever computer it was changed on. The app itself is finished on the Mac.

On the App Store now: 1.0.6, build 9. The next upload must be build 10 or higher (`ios/project.yml`).

## To do in the app

| Change | Where |
|---|---|
| Nothing waiting |  |

## For a later release of its own

| Change | Where |
|---|---|
| A title that is taken off a list, added again and taken off again can come back, if the changes fall around a save. Adding a title again should forget that it was taken off before. This is the code that keeps lists in step, where a mistake could lose rankings, so it is released by itself, on the website and in the app together, and tried with two devices first. | `src/core/sync.mjs` (`recordRemoved`) and `SyncEngine.swift`, with the same test cases on both sides |

## In the code, but not on people's phones yet

| Change | Still to check |
|---|---|
| Diary: adding, changing and removing a watch, and the line under each title, now follow the same rules as the website, in `ios/MoviCore`, and are checked by the same test cases (pull request 59) | Look at the diary screen on an iPhone. Only automated tests have been run on it. |
| Picking a username: who can see your rankings is saved in the same step as the username, for the profile, the card and the posts so far | Tried in a simulator with the practice server. |
| Letterboxd import: a remake comes in as itself, not as the original, by the website’s rules and test cases | Tried in a simulator with Halloween and The Lion King, old and new. |
| Tapping a notification opens what it’s about. Until now it closed the app, unless the app was already open. | Tried in a simulator with the app open, in the background and closed. Try a real one on an iPhone, and on iOS 18 if there is one. |
| Back in a matchup, and “Change answer” in the message after the last one | Tried in a simulator, on the smallest iPhone and with the largest text. |
| Quick or careful placing, from 16 titles. The rough marks stay on the phone. | The same. |
| “Does this look right?” in My Ranking, up to two a day | The same. Listen to it with VoiceOver on an iPhone. |
| “Compare” in the menu in My Ranking | The share sheet opened in a simulator. Send a link from a real iPhone. |
| Diary: a calendar button in My Ranking, a month calendar and a year view, new movies added when they are ranked, and the past week’s to add. The website has the same. | Tried in a simulator. Try it on an iPhone, and listen to the calendar with VoiceOver. |
| How-it-works and support pages, and `llms.txt`, say these are “on the website” | Change them once the app version is out. |

## Before sending it to Apple

- Before building, raise the version and build number in `ios/project.yml`.
- Try it on a real iPhone. `qa/qa-log.md` lists what has never been tried on one, under “What was not”.
- The text for the store is in `qa/app-store-text.md`. It needs a new “What’s New”.
- After it is released, update this page and the first line of `qa/app-store-text.md`.
