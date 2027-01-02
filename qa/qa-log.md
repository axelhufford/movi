# QA log, December 2026

What was found in a full check of the website and the iPhone app, and what became of it.

## How to read it

- One row for each separate problem, worst first. The same problem found twice is one row.
- **Where** is the website, the app, both, the help pages or the store page. **Device** is empty when it makes no difference.
- **Severity**: data loss or privacy; broken (something doesn’t work); mismatch (it says something untrue, or the website and the app differ); polish.
- **Status**: *fixed* means the change is in the code on the branch `qa-pass-2026-12`, or for rows 68 and 72 the one after it, not that people have it yet. *Partly fixed* says what is left. *Left for the owner* needs a decision. *Not a problem* was looked into and dropped.
- “Not tried” in a note means the fix was read and built, or tested without a screen, but nobody saw it work.
- 271 rows: 263 fixed, 4 partly fixed, 1 left for the owner, 3 not a problem or left on purpose. Rows 216 to 267 were found by reviewing the fixes themselves and by the last full passes, and 268 to 270 in January 2027.

## How to pick it up again

1. Read `qa/wording.md` (the words both sides use) and `qa/parity.md` (the two sides compared, row by row).
2. Take the rows marked *partly fixed*. Check each one in the code before starting.
3. Run `npm run build`, then `npm test`. For the app, run `xcodegen` in `ios/` and then its tests on a simulator.
4. Try changes on the practice backend only (`npm run practice`), with throwaway accounts.
5. Update the row here, and its row in `qa/parity.md`, in the same change.

## The list

| No. | Where | Screen | Device | What was wrong | Severity | Status | Note |
|---|---|---|---|---|---|---|---|
| 1 | website | Any page | two tabs, signed in, both offline | If both tabs are closed before the connection returns, the changes made in the first tab can still be lost. | data loss or privacy | partly fixed | Found while fixing the same loss for tabs that are signed out. If either tab stays open until it reconnects, nothing is lost. |
| 2 | website | Letterboxd import |  | If the connection dropped, every movie counted as “not found” and Replace All was still offered. One click emptied the movie ranking. | data loss or privacy | fixed | Failed lookups are told apart from movies not found, nothing can be imported while TMDB is out of reach, and Replace all asks first. |
| 3 | website | My Ranking, Undo import | shared browser | After one person imported and signed out, the next person to sign in was offered the undo, which replaced their list with the first person’s. | data loss or privacy | fixed | The undo belongs to the account that imported. Checked with two practice accounts. |
| 4 | website | My Ranking, Undo import |  | Undo put back the whole old list, so everything ranked or moved in the day since the import was lost. | data loss or privacy | fixed | Undoing a merge takes off only what it added. Undoing Replace all keeps titles ranked since. |
| 5 | website | Any page | two tabs, signed out | The tab that changed last overwrote what had been ranked in the other. | data loss or privacy | fixed | Open tabs join each other’s changes. |
| 6 | website | Any page, Sign out | two tabs | Signing out in one tab left the rankings on screen in the others, and the next account to sign in could be given them. | data loss or privacy | fixed | Every tab puts the lists away. |
| 7 | both | After an account is deleted on another device | two devices | The device said the rankings left on it were “yours to keep”, but they vanished at the next sign-in. | data loss or privacy | fixed | They now belong to nobody and are added to the next account that signs in there. |
| 8 | website | Title page |  | Going back to a title’s page from a reviewer’s profile could file a TV show among the movies, or the reverse. | data loss or privacy | fixed | A title’s page always uses the lists of its own kind. |
| 9 | website | Title details, reviews |  | Choosing Review soon after re-ranking opened an empty box even when there was a review already, and saving replaced it. | data loss or privacy | fixed | The box opens only once it is known whether there is a review. |
| 10 | website | Title details, reviews |  | Escape, or a click outside, closed the box and threw away a half-written review. | data loss or privacy | fixed | It asks first. See the row about the question coming twice. |
| 11 | website | Lock button and Account |  | Going public happened at one tap, with no question, and approved waiting requests. | data loss or privacy | fixed | Asks first, in the app’s words, with the number of requests. |
| 12 | website | Lock button and Account | a browser new to the account | Going private before the account had loaded said it had worked, then went back to public. | data loss or privacy | fixed | The switches wait until the account’s own setting has arrived. |
| 13 | website | Going private | before picking a username | The change did not reach everything it should. | data loss or privacy | fixed | Older posts now follow the setting. Not tried in a browser. |
| 14 | website | Feed, Suggested for you | shared browser | After signing out on the Feed tab, the next person could see the first person’s suggestions. | data loss or privacy | fixed | The Feed starts fresh for each account. |
| 15 | website | Wherever people’s photos show |  | Photos did not follow the app’s rule for where they may come from. | data loss or privacy | fixed | Only Google’s photos are opened, as in the app. |
| 16 | both | Delete account |  | The list of what goes left out the diary. | data loss or privacy | fixed |  |
| 17 | both | After deleting an account |  | A few small records tied to it stayed on the device, such as dismissed followers and hidden suggestions. | data loss or privacy | fixed |  |
| 18 | app | Diary | offline | A change to the diary waited unseen without a connection and was lost if the app was closed. | data loss or privacy | fixed | It now fails with a message and the entry is put back. |
| 19 | app | All tabs, Account, Backups | a damaged saved file | The app stayed stuck: empty lists, ranking did nothing, and restoring said it had worked. | broken | fixed | Signed in, the damaged file is set aside and the account’s lists load. Signed out, there is a Start over button that keeps the old file. Not seen on a screen. |
| 20 | website | Suggestion lists, all posters | Safari | Posters far off screen are fetched at once, because Safari ignores the wait: about 4 MB on a first visit instead of 0.7. | broken | fixed | A first visit in WebKit went from 237 requests and 3.9 MB to 57 and 1.5 MB. Measured on this Mac, not on an iPhone. |
| 21 | both | Behind the scenes |  | Tightened checks on what the database accepts. | broken | fixed |  |
| 22 | website | Feed |  | A post the page couldn’t read stopped the whole Feed from showing. | broken | fixed | Such posts are left out, as in the app. |
| 23 | app | Account, Sign out | offline | Sign out never finished: the button went grey and nothing happened until the connection returned. | broken | fixed | Stops waiting after about 3 seconds. The time limit is tested; signing out offline on a phone is not. |
| 24 | website | Create account with email |  | The page half worked until it was reloaded: no username question, an endless Feed spinner, no backups. | broken | fixed |  |
| 25 | website | Feed, Pick a username | starting offline | Someone who already had a username was treated as having none, and could have replaced it by answering the question. | broken | fixed | The question waits until the server confirms there is none. |
| 26 | website | Whole site | browser storage full or blocked | The next change blanked the page, or the page never appeared. | broken | fixed | Shows a message and goes on working. |
| 27 | both | Clear all, Replace all | lists of over 1,000 | Titles past the first 1,000 came back from another device. | broken | fixed | 5,000 removals are remembered. Released app versions still keep 1,000. |
| 28 | website | Matchup |  | Raw code showed under the progress strip (“\u2026”), and it said “movies” when ranking a TV show. | broken | fixed | The two lines are gone. The app has never had them. |
| 29 | website | Matchup | short windows, 320 wide, phone on its side | The question and the buttons were cut off and could not be scrolled to. | broken | fixed | Checked at 320x568, 844x390, 1366x650 and 1280x900 in Chromium and WebKit. |
| 30 | website | Matchup, Can’t decide | last matchup | “Coin flip!” replaced the message that says where the title landed, with its Share and Review buttons. | broken | fixed |  |
| 31 | website | My Ranking, no movies yet | signed in | There was no way to reach the Letterboxd import, though the help page points there. | broken | fixed |  |
| 32 | both | My Ranking, a genre chosen |  | When the genre’s last title left the list, the filter stayed on with nothing to turn it off. | broken | fixed |  |
| 33 | website | My Ranking, dragging | edge of the window | After the page had scrolled, the title landed where the pointer used to be. | broken | fixed | Checked with 45 titles. Dragging by touch was not. |
| 34 | website | My Ranking, signed in | phones | The row of buttons was wider than the screen, so the page scrolled sideways. | broken | fixed | Checked signed out at 320 and 390, when fewer buttons show. |
| 35 | website | Messages at the bottom | phones | They were squeezed into half the width, about one word a line. | broken | fixed |  |
| 36 | website | Stats | 390 and narrower | The four cards ran off the right edge. | broken | fixed | Two to a row. Checked at 375 and 320. |
| 37 | website | Profiles | 390 wide | The page was wider than the screen and scrolled sideways. | broken | fixed |  |
| 38 | website | Title details, Where to watch |  | Logos were stretched into wide strips, one a line. | broken | fixed |  |
| 39 | website | Title details, reviews |  | Tapping a reviewer’s name opened their profile behind the box. | broken | fixed |  |
| 40 | website | Title details, reviews | a title no longer ranked | Edit on your own review did nothing. | broken | fixed | Not tried in a browser. |
| 41 | website | Profile, then Backups |  | Backups did nothing, then opened by itself later. | broken | fixed |  |
| 42 | website | Delete account; joining an account | keyboard | Escape closed the window in the middle of the work, hiding any error. | broken | fixed | Not tried in a browser. |
| 43 | website | Whole site | keyboard, screen readers | Matchups, titles, lists, awards and the logo could not be reached with Tab or announced as buttons. | broken | fixed | All are real buttons now. No screen reader was used. |
| 44 | website | Match percentages | dark mode | 40 to 69 percent was white on pale gold and hard to read. | broken | fixed |  |
| 45 | website | Movies / TV Shows switch | slow connection | Movies stayed under TV headings until the new lists arrived, and a late answer could put them back. | broken | fixed | Each kind keeps its own lists and search. |
| 46 | website | See all |  | About half of the first 40 titles in each list never appeared. | broken | fixed |  |
| 47 | website | Import, Replace all | a file listing a movie twice | The movie went into the ranking twice. | broken | fixed |  |
| 48 | website | Shared profile, Follow | signed out | Follow led away from the profile to an email form without Google or Apple. | broken | fixed | It stays on the profile and brings the sign-in buttons into view. |
| 49 | website | Feed, people, reviews, diaries, profiles, title pages | offline | A failed load was shown as an empty result, such as “Nobody yet.” or “Profile not found.” | broken | fixed | Each says it couldn’t load and offers Try again. |
| 50 | website | Suggestions |  | A line could read “Followed by undefined and -1 others”. | broken | fixed |  |
| 51 | app | Search | offline | It said TMDB had nothing by that name, and offered to add a real title as your own. | broken | fixed | It says it couldn’t search, with Try again. |
| 52 | app | Letterboxd import | offline, or nothing found | It said everything was already in your ranking. | broken | fixed | Tells “not found” from “couldn’t reach TMDB”, and can try those again. |
| 53 | app | Letterboxd import, Undo | large imports | The app froze, because movies were taken off one at a time. | broken | fixed | One change and one save, with a copy kept first. |
| 54 | app | Watchlist search |  | After adding your own title, a second tap added it twice. | broken | fixed |  |
| 55 | app | Diary | phones set to the Buddhist or Japanese calendar | Every try to log a watch failed. | broken | fixed |  |
| 56 | app | Pages opened from a movirank.com link |  | Rank it, Re-rank and Share card seemed to do nothing until the page was closed. | broken | fixed | Not seen running. |
| 57 | both | Links shared by people without a username | iPhone with the app | The link opened the app and nothing happened. | broken | fixed | The website’s links use the username when there is one, the other kind stays on the website, and the next app version opens it too. |
| 58 | app | Activity |  | It could be blank, or leave people out, after pulling to refresh. | broken | fixed |  |
| 59 | app | Sign in with email |  | A space after the address made it fail. | broken | fixed |  |
| 60 | app | Lists opened with See all | offline | The spinner never stopped when loading more failed. | broken | fixed | Says so, with Try again. |
| 61 | app | Review after ranking | offline | A failed check for an existing review was ignored, and saving was then refused. | broken | fixed |  |
| 62 | app | Search and Letterboxd import |  | Titles without a poster were left out, and an import could take a different movie instead. | mismatch | fixed | Search and import find them. The suggestion lists leave them out. |
| 63 | both | Backups |  | The website and the help page use different names for the button. | mismatch | fixed | Both say “Restore an earlier version”. Someone on the website without a username has “Backups” in the bar, which the support page now says. |
| 64 | help pages | Letterboxd page |  | It says “Replace All”; the button now says “Replace all”. | mismatch | fixed | |
| 65 | both | Pick a username |  | “Your name and photo are always visible” leaves out the username and how many titles you’ve ranked. | mismatch | fixed | Both name all four. |
| 66 | app | Diary and reviews | signed in, no username | Both were missing with no explanation. | mismatch | fixed | Neither side needs a username for the diary. |
| 67 | both | Share card | the first TV show ranked | The card says “My first ranked show” on the website and “My first ranked TV show” in the app. | mismatch | fixed | Both say “My first ranked TV show”. |
| 68 | website | Your own name and posts |  | They looked as if they could be opened but did nothing. | mismatch | fixed | They open your own profile, which the website now has. That came with row 72. |
| 69 | store page | App Store |  | The description leaves out the diary, where to watch, notifications and genres, and two details are out of date. | mismatch | fixed | The new text went live with 1.0.6. It is in `qa/app-store-text.md`. |
| 70 | help pages | Privacy |  | A few sentences about TMDB, the App Store, contacts and Google’s code don’t match what the website and the app do. | mismatch | fixed | The page was updated on December 22, 2026 (pull request 60). |
| 71 | both | Stats |  | Stats count only a title’s first genre, while the genre buttons count all of them. | mismatch | fixed | The owner chose to count them all, on both sides. Rankings and scores don’t change. |
| 72 | both | Your diary |  | The website can log a watch but has no list of your own diary. | mismatch | fixed | Built after the release, on a branch of its own. My Diary opens from My Ranking and from your profile, and each watch can be changed or taken out. Checked in Chromium and WebKit. |
| 73 | app | After the account is deleted on another device |  | The app signed itself out without saying why. | mismatch | fixed | An alert says why. The message bar now says the same thing underneath it; one of the two is enough. |
| 74 | both | My Ranking |  | Three names for one list: My Ranking, My Rankings and Your Rankings. | mismatch | fixed | My Ranking everywhere. |
| 75 | website | Matchup |  | Different words from the app: “Comparison 3 / ~7”, “Which movie do you prefer?”, “Can’t Decide”. | mismatch | fixed | “3 of 7”, “Which do you prefer?” and “Can’t decide” on both. |
| 76 | both | Messages after an action |  | The website cheered in straight quotes, the app stated it plainly, and only one of them said “re-ranked”. | mismatch | fixed | The same sentences on both. |
| 77 | website | Matchup | a second device changing the list | The title landed in the wrong place, or showed twice for a moment. | mismatch | fixed | The app’s rule, with a shared set of cases. The app’s own tests don’t replay those cases yet. |
| 78 | website | Matchup |  | Cancel within a fifth of a second of choosing did not cancel. | mismatch | fixed |  |
| 79 | website | My Ranking, title details |  | Remove took a title off at once, with no question. | mismatch | fixed | Asks first, in the app’s words. |
| 80 | website | My Ranking, dragging | dark mode, TV Shows | The dragged row turned light, or red. | mismatch | fixed |  |
| 81 | website | Watchlist |  | “✔ Watched” started a ranking, which reads as logging a watch. | mismatch | fixed | “Rank it”, as in the app. |
| 82 | website | Watchlist |  | Oldest first, where the app shows newest first. | mismatch | fixed | Only the order shown changed; what is stored is untouched. |
| 83 | website | Watchlist search |  | Titles already ranked looked as if they could be added. | mismatch | fixed | Marked Ranked or Added. |
| 84 | website | Search |  | It ignored accents, broke on a trailing space, matched years and genres, and hid short names such as “Up”. | mismatch | fixed | The app’s rule, held by shared cases. Years and genres are no longer searched. |
| 85 | website | Suggestion lists |  | Lists of the same name held different titles from the app’s. | mismatch | fixed | Both show TMDB’s lists. |
| 86 | website | Suggestion lists |  | A title on your watchlist did nothing when tapped, and on phones nothing showed that a heading opens the full list. | mismatch | fixed |  |
| 87 | app | Letterboxd import | signed out | Imported movies stayed on the watchlist. | mismatch | fixed | They leave it, and Undo puts them back, on both sides. |
| 88 | app | Backups |  | Restoring could post to the Feed as if the titles had just been ranked. | mismatch | fixed |  |
| 89 | app | Letterboxd import |  | It said “films” where everything else says “movies”. | mismatch | fixed |  |
| 90 | app | Update banner |  | Every update was announced as having new features. | mismatch | fixed | “Movirank 1.0.6 is out.” |
| 91 | app | Message after ranking |  | “Watched today” was only an icon, though the store notes name it. | mismatch | fixed | The words show when they fit. |
| 92 | app | Remove a follower |  | The same action asked two different questions. | mismatch | fixed |  |
| 93 | help pages | iPhone, Letterboxd and Support pages |  | They sent iPhone people to the website to import and to restore. | mismatch | fixed |  |
| 94 | help pages | Support |  | It said only ranking something new makes a post. | mismatch | fixed |  |
| 95 | help pages | iPhone page, llms.txt, home page text |  | The lists of features stopped short of the diary, reviews, where to watch and more. | mismatch | fixed |  |
| 96 | help pages | All | dark mode | They followed the device while the website follows its own switch, and “Page not found” was always light. | mismatch | fixed |  |
| 97 | website | Pick a username, Account |  | Nothing said that choosing a name means agreeing to the rules. | mismatch | fixed | The username window says so, with a link. |
| 98 | both | Stats |  | “Most of your movies are from the 2010s” showed even when it was one in five. | mismatch | fixed | “Your biggest decade is the 2010s”. |
| 99 | both | Following, awards |  | Awards claimed to compare “the community” or “all users”. They compare you and the people you follow. | mismatch | fixed |  |
| 100 | both | Following, All Killer |  | It named the lowest rating in the top five as that of number 5. | mismatch | fixed |  |
| 101 | website | Following, awards |  | Your own watchlist was left out, so the website could give an award to someone else. | mismatch | fixed |  |
| 102 | both | Suggested for you |  | Tied suggestions came in a different order on each side. | mismatch | fixed |  |
| 103 | both | Lists of people |  | Followers, following, blocked people and requests were ordered differently, or not at all. | mismatch | fixed | By name, whatever the capitals; requests newest first. |
| 104 | both | Titles people type in | other people’s lists | The website showed offensive ones that the app hides, and the app’s diary missed them. | mismatch | fixed | “Hidden title” everywhere. |
| 105 | both | Notifications | iPhone | They did not follow the screens’ rule for titles people type in. | mismatch | fixed |  |
| 106 | app | Profile opened from a link | signed out, or no username | No Follow button, and nothing said why. | mismatch | fixed |  |
| 107 | website | Profile of someone you’ve blocked |  | Their whole ranking still showed. | mismatch | fixed | “You blocked this person.” |
| 108 | website | Profile, Remove follower |  | It acted at once, with no question. | mismatch | fixed |  |
| 109 | both | Feed with nobody’s posts but yours |  | The app did not explain an empty Feed, and the words differed. | mismatch | fixed |  |
| 110 | website | Feed tab number |  | New likes were not counted. | mismatch | fixed |  |
| 111 | website | Sign in | offline or a wrong password | “Something went wrong” for a lost connection, and errors that said more than they should. | mismatch | fixed | The app’s sentences. |
| 112 | website | Sign in with Google |  | Closing the window sent the page to Google instead of cancelling. | mismatch | fixed | Not tried against the real Google sign-in. |
| 113 | website | Account bar | offline | It said “Syncing…” for as long as it stayed offline. | mismatch | fixed | “Waiting to sync” after 10 seconds. |
| 114 | both | Diary, reports | offline | The same failure was explained in different words. | mismatch | fixed |  |
| 115 | both | Log a watch |  | “Seen it before” was already ticked for a first watch. | mismatch | fixed | Ticked only when the diary has the title. |
| 116 | website | Title pages, credits |  | One director was named when there were several, and a TV show’s director stood in for its creators. | mismatch | fixed |  |
| 117 | website | Title pages, rating |  | It did not say whose rating it was. | mismatch | fixed | “8.1/10 on TMDB”. |
| 118 | website | Title pages, running time |  | “148m” instead of “2h 28m”. | mismatch | fixed |  |
| 119 | website | Title details from the Feed or a diary |  | No Rank it, watchlist button, year or genre. | mismatch | fixed |  |
| 120 | both | Where to watch |  | Each side chose the country in its own way and neither said which it was. | mismatch | fixed | Both name the country. How it is found is unchanged: the browser’s language, the phone’s region. |
| 121 | both | Share card |  | The website used the name from Google or Apple instead of the Movirank name, and an older link. | mismatch | fixed | Same caption and link on both. |
| 122 | website | Letterboxd import, a wrong file |  | Technical errors in a browser alert. | mismatch | fixed | The app’s sentences, in the window. Both sides now tell a ZIP by its contents. |
| 123 | website | Profiles, footer |  | The help links and the TMDB notice were missing. | mismatch | fixed |  |
| 124 | website | Title details, reviews |  | Closing the box with a half-written review asks “Discard your review?” twice, in different words. | polish | fixed | It asks once. Checked in Chromium. |
| 125 | both | Everywhere |  | Straight quotes and apostrophes beside curly ones. | polish | fixed | A test fails if one comes back, on both sides. |
| 126 | website | Messages about syncing | offline | “Can’t reach the cloud.” and other technical wording. | polish | fixed | |
| 127 | both | Sign-in methods |  | “Add Apple” in the app, “Add Sign in with Apple” on the website. | polish | fixed | Both say “Add Sign in with Apple” and “Add Sign in with Google”. |
| 128 | app | Scores | regions that write 8,6 | Lists, title pages and widgets follow the phone; the share card, notices and website use a dot. | polish | fixed | Every score has one decimal and a dot. |
| 129 | both | Backups | evenings in the Americas | Copies carried tomorrow’s date, and several from one day looked the same. | polish | fixed | The date is the local one. The time shows for copies made before a removal, and when two are from the same day. |
| 130 | website | First visit | slow connections | The two title lists, the ZIP reader and the main script are larger or earlier than they need to be: about 118 KB and a tenth of a second. | polish | fixed | The main script is 42% smaller, and the ZIP reader loads only when a ZIP is chosen. |
| 131 | website | Matchup |  | The next poster is blank for about 100 ms after a choice. | polish | fixed | |
| 132 | both | Following | following dozens of people | Match percentages and awards take longer than they need to: about a quarter of a second on the website for 51 people. | polish | fixed | Match percentages take about a third less time in the app, and none when nothing changed. |
| 133 | website | Following | following dozens of people | Everyone’s lists are downloaded again each time it opens: 2 MB for 50 people. | polish | fixed | Opening Following again reads nothing. |
| 134 | website | Saving a change | large lists | All four lists are sent when one changed, and the public card is written twice. | polish | fixed | Only what changed is sent: 53 KB instead of 80 for one title in the test account. |
| 135 | both | Feed | following private accounts | 60 posts are read for each private person, then most are dropped. | polish | fixed | Opening the Feed took 976 reads instead of 1,567 when following 50 people. |
| 136 | app | After ranking a title | once the Feed has been opened | The whole Feed is loaded again to show one new post. | polish | fixed | It reads one post. Not seen on a screen. |
| 137 | both | After a change to your lists | people with reviews | All of your reviews are read again to check their ranks. | polish | fixed | |
| 138 | app | Profiles |  | Up to 400 entries are downloaded to show two numbers. | polish | fixed | |
| 139 | app | Profiles, diaries, follower lists |  | Coming back from a page downloads them again. | polish | fixed | Kept for five minutes, or until something about that person changes. |
| 140 | both | Reviews |  | The app reads everyone’s reviews before opening the editor after ranking, and asks for some things one after another. | polish | fixed | |
| 141 | website | Activity, Feed, profiles |  | Some likes, people and profiles are downloaded twice. | polish | fixed | |
| 142 | both | Notifications of reviews | many followers | They are sent one at a time: about 3 seconds for 50 followers. | polish | fixed | About a quarter of a second for 50 followers, with made-up delays. The functions still have to be published. |
| 143 | app | Launch, ranking and removing | large lists | The saved file is written when nothing changed, and twice for one removal. | polish | fixed | Written only when something in it changed. |
| 144 | app | My Ranking | large lists | Searching, and the first look-up of genres, redo work on each step. | polish | fixed | |
| 145 | website | Ranked rows | 320 to 375 wide | The score ran under the buttons beside it. | polish | fixed | Other people’s lists too. |
| 146 | website | Account bar, ranked rows, watchlist | 320 wide | “Synced” was cut off and the watchlist’s remove button was 3 pixels off the screen. | polish | fixed | All three fit now. |
| 147 | both | Small buttons | phones | Many were hard to hit with a finger. | polish | partly fixed | At or near 44 points nearly everywhere. The website’s remove button in the ranking is 32 wide on phones, to leave room for titles. |
| 148 | both | Critically Acclaimed |  | It lists what TMDB’s users rate highest, not what critics praised. | polish | fixed | The owner chose “Highest Rated”. |
| 149 | website | First visit | slow connections | The page is blank until all the code has arrived, and the typefaces come late. | polish | partly fixed | The fonts are asked for early: 1.6 to 2 seconds sooner on 4G, for a page that stays blank 0.1 to 0.15 seconds longer. The owner’s choice. The rest is as it was. |
| 150 | website | Coming back to the site |  | Every script is asked about again: about 110 to 140 ms. | polish | not a problem | The owner left it as it is. |
| 151 | both | Feed, suggestions, Activity number, diary |  | Each loads more than it shows, to be ready or up to date. | polish | not a problem | The owner left it as it is. |
| 152 | website | Posters in lists and rows | phones | Larger or more posters are loaded than fit on the screen. | polish | fixed | Rows of small posters load a file closer to their size. The suggestion rows are as before. |
| 153 | app | Everywhere |  | The same button was capitalized two ways. | polish | fixed | Sentence case. |
| 154 | website | Search, loading and saving |  | Three typed dots instead of an ellipsis. | polish | fixed |  |
| 155 | both | Counts | one of something | “1 movies”, “1 genres”, “Remove all 1 movies”. | polish | fixed |  |
| 156 | both | Following, awards |  | The texts cheered, leaned on dashes and had one British spelling. | polish | fixed | Who wins was not touched. |
| 157 | both | Following, The Archaeologist |  | An empty box instead of an emoji. | polish | fixed |  |
| 158 | both | Following, ’80s and ’90s awards |  | No apostrophe for the dropped century. | polish | fixed |  |
| 159 | app | Sign in with Google | an account that uses Apple | It could suggest adding the method already in use. | polish | fixed |  |
| 160 | app | Account, Notifications |  | “Requests approved” did not say whose. | polish | fixed | “Your follow requests approved”. |
| 161 | app | Account, Notifications | offline | Turning one kind off looked saved but could be lost. | polish | fixed |  |
| 162 | app | Buttons beside people | VoiceOver | It read “Follow” without saying whom. | polish | fixed | Not tried with VoiceOver. |
| 163 | app | Messages after ranking and following | VoiceOver | They were not read aloud and went before they could be reached. | polish | fixed | Not tried with VoiceOver. |
| 164 | app | Large widget | VoiceOver | Each title was read twice. | polish | fixed | Not tried with VoiceOver. |
| 165 | app | Widgets | tinted or clear Home Screen | Rank numbers probably turned into solid blobs. | polish | fixed | Not seen on a tinted Home Screen. |
| 166 | website | Match and award cards |  | They appeared too far left, then jumped. | polish | fixed |  |
| 167 | both | Filled buttons | dark mode | White words were slightly too faint. | polish | fixed | At least 4.7 to 1, by calculation. |
| 168 | website | Rank numbers, hints, small icons |  | Too faint in every theme. | polish | fixed |  |
| 169 | website | Footer and times |  | Very faint, and times were tiny. | polish | fixed |  |
| 170 | website | Small red and green words | dark mode | Too dark to read well. | polish | fixed |  |
| 171 | app | Synced, Available and error lines | light mode | Too bright to read on white. | polish | fixed |  |
| 172 | website | All windows | keyboard, screen readers | They did not take focus, Tab went to the page behind, and Escape did nothing or closed two. | polish | fixed | No screen reader was used. |
| 173 | website | Lock button, close buttons, search and sign-in boxes | screen readers | They had no words, or were read as symbols. | polish | fixed |  |
| 174 | website | Messages | screen readers | They were never announced and went after 2.5 seconds. | polish | fixed | They stay for 4 seconds, 6 after ranking. |
| 175 | website | Text boxes | iPhone Safari | Tapping one zoomed the page in. | polish | fixed | Not tried on an iPhone. |
| 176 | website | Scroll bars, checkboxes, date box | dark mode | They stayed light. | polish | fixed |  |
| 177 | website | Followers and requests | phones | Two buttons left no room for the name. | polish | fixed |  |
| 178 | website | Invite friends |  | Text and Email looked different from the buttons above them. | polish | fixed |  |
| 179 | app | Activity, Liked by |  | A failed follow said nothing there. | polish | fixed |  |
| 180 | app | Invite friends | large text, small iPhones | The page did not scroll. | polish | fixed |  |
| 181 | app | Stats, genres | large text | Long names were cut off. | polish | fixed |  |
| 182 | app | Titles, people, posts and reviews | largest text sizes | Buttons and scores squeezed the words. | polish | fixed | They move to another line. |
| 183 | app | Review window, pages from links |  | Buttons were probably blue instead of Movirank’s color. | polish | fixed |  |
| 184 | website | Headings |  | Two headings used the wrong typeface. | polish | fixed |  |
| 185 | website | Feed |  | Posters on your own posts sat further right. | polish | fixed |  |
| 186 | website | Import and Backups windows |  | A narrow file box touching Cancel, and a tiny Close. | polish | fixed |  |
| 187 | website | Matchup | titles of different lengths | “I prefer this” sat at different heights. | polish | fixed |  |
| 188 | app | My Ranking |  | The Diary icon sat far from its word. | polish | fixed |  |
| 189 | app | Matchup | long titles | Titles were cut at three lines with room to spare. | polish | fixed | Five lines. |
| 190 | app | Suggestion lists | while loading | A heading over nothing, then a jump. | polish | fixed |  |
| 191 | website | My Ranking, a genre chosen |  | The color for number 1 went to the first title in the genre. | polish | fixed |  |
| 192 | website | My Ranking, dragging | bottom of the list | No line showed where the title would land. | polish | fixed |  |
| 193 | app | Letterboxd import | a movie listed twice | It was counted as already ranked. | polish | fixed |  |
| 194 | website | Letterboxd import |  | “Import Complete” before anything was imported, and a click outside threw the matching away. | polish | fixed |  |
| 195 | both | Search, genres, Stats |  | 32 movies said Science Fiction where the rest say Sci-Fi. | polish | fixed | Titles saved earlier keep the old word; Stats count both as Sci-Fi. |
| 196 | website | Adding your own title |  | It was offered before TMDB had answered. | polish | fixed |  |
| 197 | website | Avatars | names starting with an emoji | A broken character. | polish | fixed |  |
| 198 | website | Back from a profile |  | It lost your place, and the browser’s Back left Movirank. | polish | fixed |  |
| 199 | app | Report | long text | Cut at 500 characters without saying so. | polish | fixed | It stops at 500, with a counter near the end. |
| 200 | app | Activity |  | The mark on what’s new went after opening one item. | polish | fixed |  |
| 201 | app | Following, Liked by, Blocked people | offline | An endless spinner, or a blank page. | polish | fixed |  |
| 202 | website | Backups |  | Restore acted at once, and a failed load had no Try again. | polish | fixed | The failed load was not tried in a browser. |
| 203 | website | Account bar | Apple, no name shared | A question mark and a blank name. | polish | fixed |  |
| 204 | website | Account bar | while the username is loading | Backups showed for a moment in place of Account. | polish | fixed |  |
| 205 | website | Follows, likes and watches | offline | A tap waited in silence. | polish | fixed | It fails at once and says so. |
| 206 | both | Title page, Diary | offline | It said nothing had been logged when the diary had not loaded. | polish | fixed |  |
| 207 | website | Stats |  | Other words than the app, and ten bright bar colors. | polish | fixed |  |
| 208 | website | Log a watch | titles from old lists | It could fail every time. | polish | fixed |  |
| 209 | website | Search results | titles without a year | A stray dot. | polish | fixed |  |
| 210 | website | Browser tab | profiles | It kept the home page’s name. | polish | fixed |  |
| 211 | help pages | Support |  | The steps for a forgotten password fitted only the website. | polish | fixed |  |
| 212 | help pages | Link previews |  | They mentioned movies but not TV shows, and some pages had no preview or tab icon. | polish | fixed |  |
| 213 | help pages | Title pages without scripts |  | A name ending in a full stop got two. | polish | fixed |  |
| 214 | app | Update check | offline | After a failed check it waited 6 hours to look again. | polish | fixed |  |
| 215 | website | Matchup |  | Both cards were built again on every redraw. | polish | not a problem | It made no difference anyone would notice. The cards were rewritten for other reasons. |
| 216 | both | Undo after a Letterboxd import |  | Undone before it had been saved, it could still tell followers about a milestone that never happened. | mismatch | fixed | Tests on both sides fail without the fix. |
| 217 | website | Title page, diary | shared browser | After one person signed out there, the next could see their watch dates if their own diary didn’t load. | data loss or privacy | fixed | Came with these fixes and never went live. Checked in a browser. |
| 218 | app | Diary | someone goes private or blocks you | Refreshing kept their diary on screen and blamed the connection. | mismatch | fixed | It is hidden now. Not seen on a screen. |
| 219 | app | Review, diary and report windows | a notification or link arrives | Opening it closed the window and lost what had been written. | broken | fixed | It waits until the window is closed. Not seen on a screen. |
| 220 | app | My Ranking, Watchlist | a new phone, slow or no connection | “Nothing ranked yet” showed before the account’s lists had arrived. | mismatch | fixed | It says it is loading them, or couldn’t. As on the website. |
| 221 | both | Blocked people | someone who deleted their account | They couldn’t be seen or unblocked. The app blamed the connection. | mismatch | fixed | Listed as “Deleted account”. |
| 222 | app | Your own profile |  | A new name took up to five minutes to show there. | polish | fixed | Came with these fixes. |
| 223 | app | Letterboxd import | the connection drops | It said none of the movies could be found when most had not been looked up. | mismatch | fixed |  |
| 224 | website | Several tabs | a tab was asleep | On waking it put back lists another tab had since cleared, and the next account to sign in got them. Removed titles came back too. | data loss or privacy | fixed | Came with these fixes and never went live. Checked in a browser, and in 300 random wake-ups. |
| 225 | website | Several tabs | slow sign-in | A tab still loading took another tab’s save for removals, and took those titles off the account. | data loss or privacy | fixed | Came with these fixes. Checked in a browser. |
| 226 | website | Several tabs | signing out in one | A tab that was behind put titles back that had been removed. | data loss or privacy | fixed | Came with these fixes. A test fails without the fix. |
| 227 | website | Several tabs | switching accounts in one | A tab waking up at that moment saved the old account’s lists under the new one. | data loss or privacy | fixed | Seen only in a simulation. |
| 228 | website | Several tabs | one opened before the new website | Signed out, the old tab’s saves made the new one drop titles. | data loss or privacy | fixed | Tabs now mark what they save. Checked in a simulation with both versions. |
| 229 | website | Account deleted elsewhere |  | It said the rankings here were still yours, but the next account to sign in made them vanish. | data loss or privacy | fixed | They join that account now, as in the app. |
| 230 | website | Undo after a Letterboxd import |  | Watchlist titles came back at the end instead of where they were. | mismatch | fixed | As in the app. |
| 231 | website | Title details | back from a profile’s TV shows | The Review button after ranking a show opened it as a movie, and “Rank it” saved it among the movies. | data loss or privacy | fixed | Checked in two browsers. |
| 232 | website | Reviews | the browser’s Back | It threw away a review being written without asking. | data loss or privacy | fixed | It asks now, and stays if you want to keep writing. |
| 233 | website | Reviews | removing the title | It asked about the unsaved review only after the title was gone. | data loss or privacy | fixed | It asks first. |
| 234 | website | Letterboxd import | a double tap | A double tap on “Replace all” answered the question that follows, and replaced the ranking. | broken | fixed | Undo would have brought it back for a day. |
| 235 | website | Profiles | Forward with a window open | The window stayed open but hidden, and the profile couldn’t be scrolled. | broken | fixed | Came with these fixes. |
| 236 | website | Matchup | Back during one | A TV matchup vanished on a movie’s page and popped up later. | polish | fixed |  |
| 237 | website | Message after ranking | Share, then Review | Review opened behind the share card. | polish | fixed |  |
| 238 | website | Keyboard |  | Focus was lost after a window whose button had gone. | polish | fixed |  |
| 239 | website | Feed | 320 wide, a very long word | The page went wider than the screen. | polish | fixed |  |
| 240 | app | My Ranking | the narrowest iPhones | The logo ran under the buttons on both sides. | polish | fixed | It gets smaller there. |
| 241 | app | Account, profiles, Activity | the largest text sizes | “Synced” and “Diary” were broken in the middle, and what someone liked was cut off. | polish | fixed | Seen on a screen. |
| 242 | website | Profiles | 320 wide, a very long name | The name ran past the edge of its card. | polish | fixed |  |
| 243 | website | Several tabs | signing out right after a change | With a second tab open, the account’s lists could stay on the signed-out page, and the next account to sign in got them. | data loss or privacy | fixed | Older than these fixes. Seen in a browser; afterwards 58 of 58 tries were clean, some on a slowed page. |
| 244 | website | Several tabs | one opened before the new website | A film ranked in the new tab stayed on screen but was no longer stored, once the old tab had saved. | data loss or privacy | fixed | Checked in a browser with both versions. |
| 245 | website | Profiles, Diary and lists |  | A show in someone’s diary opened as the movie with the same number, and could be ranked as one. | data loss or privacy | fixed | Came with these fixes and never went live. An older, rarer way to the same mistake is fixed too. |
| 246 | website | Several tabs | the account ended by itself | A title taken off in one tab came back from the other. | mismatch | fixed | Came with these fixes. |
| 247 | website | Several tabs | a tab asleep since before signing in | On waking it put back titles that had been removed since. | mismatch | fixed | Live has this too. Checked in a browser. |
| 248 | website | Reviews | Back between two profiles | It asked whether to throw away the review being written, though Back didn’t lead away from it. | mismatch | fixed | Came with these fixes. The text is kept. |
| 249 | website | Matchup | phones | A double tap on what opens a matchup also answered the first question. | polish | fixed | Live has this too. |
| 250 | website | Several tabs | around the release only | A tab opened before the release, reloaded and used again while another tab sleeps, can take that tab’s newest title off its list. | data loss or privacy | partly fixed | Needs three things to line up, and only on the day of the release. Not worth more code. |
| 251 | website | My Ranking | the session ended by itself | After a title was removed and the tab left and reopened, the lists lost their owner, and the next account to sign in got them. | data loss or privacy | fixed | Came with these fixes. Checked in Chromium. |
| 252 | website | Several tabs | signing out in a tab that slept while another signed out and in | The lists stayed on the page, and the next account to sign in got them. | data loss or privacy | fixed | Came with these fixes. Checked in Chromium. |
| 253 | website | The owner’s panel | removing someone | Only their lists went, and their own device put those back. Reviews, posts and the username stayed. | broken | fixed | The owner’s choice. Everything others can see goes, and it lasts. The sign-in is switched off by hand in Firebase. |
| 254 | app | My Ranking, genres | leaving while they load | The rest of the genres weren’t looked up until the list changed or was opened again. | polish | fixed | Stats would have shown it more often. |
| 255 | website | My Ranking, genres and Stats | leaving and coming back quickly on a slow connection | The rest of the genres were never looked up, so the buttons and Stats stayed short. | mismatch | fixed | Checked in Chromium and WebKit: all 117 titles are looked up. |
| 256 | website | Title details | Safari | The poster was downloaded twice when a title was opened from a row. | polish | fixed | Once now, in WebKit. |
| 257 | both | Sign in | a sign-in the owner has switched off | It said “Something went wrong. Please try again.” | polish | fixed | It says the account was removed and where to ask. The app’s was not tried on a screen. |
| 258 | website | Any page, signing in | several tabs, shared browser | A tab that missed one person signing in could pass their lists on to the next, if the first one’s session had ended by itself. | data loss or privacy | fixed | Came in with the fixes on this branch, so it never went live. Checked in Chromium and in a model of many tabs. |
| 259 | website | Sign out | browser storage full | It said “Signed out.” but the lists stayed on the page, and went to the next account to sign in. | data loss or privacy | fixed | It says there was no room, and the next account gets nothing. Checked in Chromium. |
| 260 | website | Any page, signing in | several tabs, shared browser | Titles ranked signed out, and since taken into one account, could also join the next account from a tab that had slept. | data loss or privacy | fixed | The live website does it too. Checked in Chromium. |
| 261 | website | Any page, signing in | several tabs, shared browser | After a private person, the next person’s public account could turn private, or a private one public. | data loss or privacy | fixed | Came in with the fixes on this branch. Checked in Chromium. |
| 262 | website | Any page, signing in again | a tab that slept | The last change made offline, such as going private or removing a title, was dropped. | data loss or privacy | fixed | The live website does it too. Checked in Chromium. |
| 263 | website | Sign out | browser storage nearly full | The lists stayed on the page, or came back once there was room, and the next account got them. | data loss or privacy | fixed | Checked in Chromium. |
| 264 | website | Any page | a tab that slept while its account was deleted in another | A change there could undo what the next person had ranked offline. | data loss or privacy | fixed | Checked in a model of many tabs. |
| 265 | website | Sign out | a page left open from the older version | It could put the lists back a moment after signing out in a new page. | data loss or privacy | fixed | Can only happen around the release. Checked in a model of many tabs. |
| 266 | website | Any page | two tabs, shared browser | A film taken off, then ranked again in one tab just as another tab signed in, was dropped. | data loss or privacy | fixed | Came in with the fixes on this branch. Checked in Chromium. |
| 267 | website | Sign out | any | Take a film off, sign out within about 2 seconds, rank it again signed out, then sign in: it can disappear. | data loss or privacy | left for the owner | Rare, and the live website does it too. The likely fix changes every sign-in, so it needs its own testing. |
| 268 | both | Picking a username | new accounts | Choosing “Followers you approve” took effect a moment after the account was made, and not at all if the page was closed first. | data loss or privacy | fixed | Website fixed on `website-review-fixes`, checked in Chromium. App fixed on `app-important-fixes`, checked in a simulator; not on phones yet. |
| 269 | both | Letterboxd import | remakes | A remake came in as the original, or was dropped if the original was in the file too. | broken | fixed | The same. |
| 270 | website | Profiles and Feed |  | An odd field in someone’s profile could take the page down. | broken | fixed | Other people’s fields are checked, and an error stays in its part of the page. Checked in Chromium. |
| 271 | app | Notifications | all, in 1.0.6 too | Tapping a notification closed the app, unless the app was already open. | broken | fixed | Fixed on `app-important-fixes`, checked in a simulator; not on phones yet. |

## Seen but not explained

- On the practice backend, about 1 page load in 12 never heard back from sign-in, so the page looked signed out until it was reloaded. The version from before these changes did the same. The test blocked outside addresses, which may be the reason. Not checked on the live site. Probably what stopped My Diary from loading once while row 72 was tested, with outside addresses open. It didn’t happen again in repeated tries.

## What was covered

- **Website**: Chromium and WebKit at 390x844 and 1440x900 in light and dark, spot checks at 320, 768 and 2560 wide. Signed out, empty, and with 1, 3, 11 and 400 titles. All of it was run again on the final code and nothing new turned up that wasn’t fixed.
- **App**: iOS 27.2 simulators of the smallest iPhone the app supports, the 17e, 18 Pro and 18 Pro Max, in light and dark, with the largest text, signed out, empty, and with 3, 11 and 400 titles. The final code was looked at on the smallest and the standard size, and before the last small layout changes on the largest.
- **Both at once**: one account in the app and in a browser, changed on each in turn, and with the connection cut for both. The version of the app that is in the App Store now was run against the new website the same way.
- **Backend**: the practice one only. Nothing was tried against the live one.
- **Rules both sides share** (placing, scores, genres, joining lists, search, names, reviews, diary, stats): compared by running the same cases through both.
- **Words**: every string in the website’s code and the app’s, read next to each other.
- **Speed**: page loads, reads and the app’s main steps were measured on a Mac, partly with a slowed connection.
- **Tests on the final code**: website 271 of 271, the app’s shared logic 124 of 124, database rules 87 of 87, the app’s own tests 121 of 121.

- **January 1, 2027, on a Windows PC**: Back, Quick or careful, “Does this look right?” and Compare with me, on the practice server in Chromium, WebKit and Firefox at phone size, and in Chromium in dark mode, at desktop size and by keyboard. Website tests 291 of 291. Not tried on a real phone.

- **January 2, 2027, in the app**: the same four features, on the practice server in iOS 27 simulators of the iPhone SE and iPhone 17, with the largest text and in dark mode. Website tests 292 of 292, the app’s shared logic 131 of 131, the app’s own tests 138 of 138. Not tried on a real iPhone.

- **January 2, 2027, the diary on both sides**: filled in by ranking, the calendar, the year view and the past week, on the practice server. The website in Chromium at phone and desktop size and in dark mode; the app in iOS 27 simulators of the iPhone SE and iPhone 17, with the largest text and in dark mode. A separate review of the code found small problems, which were fixed, apart from the past week’s day sometimes being one early (see `parity.md`). Website tests 296 of 296, the app’s shared logic 132 of 132, the app’s own tests 146 of 146, database rules 88 of 88. Not tried on a real iPhone.

## What was not

- iOS 18, the oldest version the app supports: its simulators are no longer offered for this Xcode.
- Movirank being removed from someone’s Apple account when they delete their account. It needs a real Apple sign-in.
- Notifications arriving, sending an invite from contacts, and the real Apple and Google sign-in on a phone.
- Widgets on a real Home Screen, tinted and clear looks included.
- VoiceOver and other screen readers by ear, on either side. Labels were read out by a script.
- The website in Safari on a real iPhone, and in Firefox.
- A real Letterboxd export. The files were made for the test.
- App versions older than 1.0.5 next to the new code. They were compared by reading.
