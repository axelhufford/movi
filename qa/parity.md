# The website and the app, side by side

Every feature, label, rule and message, and whether the two agree. Taken from the code on the branch `qa-pass-2026-12`. The words both should use are in `qa/wording.md`, and the problems found are in `qa/qa-log.md`.

## How to read it

- **same**: they do and say the same. Small differences in layout are not listed.
- **different on purpose**: the note says why. The reason comes from a comment or the history where there is one, otherwise from how the two screens are laid out.
- **only on the website**, **only in the app**: the other side doesn’t have it. The section at the end lists these again.
- **needs fixing**: still different in that code, with no reason to be.
- 220 rows: 141 the same, 53 different on purpose, 12 only on the website, 12 only in the app, 2 need fixing.
- “Heat” and “Ann” stand for any title and any person.

## Names and tabs

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Main tabs | My Ranking, Watchlist, Feed | Movies / TV Shows, My Ranking, Watchlist, Feed | different on purpose | The app has a first tab for finding something to rank; on the website that is the top of My Ranking. |
| Movies / TV Shows switch | Movies, TV Shows | Movies, TV Shows | same |  |
| Name of the list | My Ranking (tab and heading) | My Ranking | same |  |
| Count beside the list | My Ranking (40) | None | different on purpose | The app keeps its title bar short. Both show “5 of 40” once a genre is chosen. |
| Tagline | “Every movie ranked, one matchup at a time.” (or “Every TV show”) | “Every movie and TV show ranked, one matchup at a time.” in About | different on purpose | The website’s line follows the switch; the app’s is about the app as a whole. |
| Logo | Strip above the name, with “Television” for TV | Side by side, no “Television” | different on purpose | The app’s title bar is narrow. |
| Typefaces | Fraunces and Instrument Sans | The phone’s own serif and sans | different on purpose | The app follows the phone, including its text size. |
| Colors | Paper and ink, red for movies, green for TV | The same values | same |  |
| Dark mode | Light, with a switch | Follows the phone | different on purpose | Documented in the website’s code: its look is light unless someone chooses otherwise. |
| First visit | No tour | No tour | same |  |

## Finding a title

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Search box | “Search for a movie to rank”, “Search for a TV show to rank” | The same | same |  |
| Search box, watchlist | “Search for a movie to add” | The same | same |  |
| What search matches | Titles only; accents, capitals and stray spaces don’t matter; titles that start with the text come first | The same | same | Held by shared cases. |
| How many results | 30 of its own, then TMDB’s | The same | same |  |
| State beside a result, ranking | “Re-rank” for ranked titles; choosing any other row ranks it | “Rank” or “Re-rank” button; the row opens the title | different on purpose | In the app a row leads to the title’s page, so ranking needs its own button. |
| State beside a result, watchlist | Ranked, Added | Ranked, Added, Add | same |  |
| While searching | “Searching TMDB…” | Earlier results stay until new ones come | different on purpose | The app keeps the list from jumping. |
| Nothing found | “Nothing called “x” on TMDB.” | The same | same |  |
| Search couldn’t reach TMDB | “Couldn’t search TMDB. Check your connection and try again.” | The same, with a Try again button | same | The website tries again as you type. |
| Adding a title TMDB lacks | Offered once TMDB has answered or failed | Offered once TMDB has answered | different on purpose | The app doesn’t offer it when TMDB is out of reach, so a real title isn’t added by hand. |
| Its words | Add “x” as your own movie | Add “x” as your own movie | same |  |
| Suggestion lists | Movies (or Shows) You May Like, Popular, Highest Rated, New Releases, genres, Classics | The same | same | Both show TMDB’s lists, and each keeps a few of its own for when TMDB can’t be reached. |
| Titles without a poster in those lists | Left out | The same | same | Search and the import do find them. |
| Ranked titles in those lists | Hidden | Hidden | same |  |
| Tapping a poster in a list | Starts ranking | Opens the title’s page; Rank and a bookmark are on the poster | different on purpose | The website’s cards have no room of their own for buttons. Adding one would be a new feature. |
| Opening a whole list | “See all”, ends with “That’s all.” | “See all”, no ending line | same |  |
| More titles fail to load | No message | “Couldn’t load more. Check your connection and try again.” | different on purpose | The website asks again by itself when you scroll on, says its code. |
| Lists without a connection | “Couldn’t reach TMDB, so these are titles saved on Movirank.”, Try again | “You’re offline. These are the titles saved in the app.” | different on purpose | Each says where its titles come from. The app tries again by pulling down. |
| NYT 100 best lists, tags and stats line | Yes | No | only on the website | On purpose, says the app’s code. |

## Matchups

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| How a place is found | Three or more titles of the same genre first, then everything | The same | same | 4,000 random cases agreed. |
| Question | Which do you prefer? | Which do you prefer? | same |  |
| Progress | “3 of 7”, read aloud as “Matchup 3 of 7” | The same | same |  |
| Words on a card | “I prefer this” | None; read aloud as “I prefer Heat” | different on purpose | Part of the website’s design. Taking it away would be a redesign. |
| Can’t decide | Flips a coin and lights up the card, no message | The same | same |  |
| Add to watchlist | Hidden if ranked or on the watchlist | The same | same |  |
| Cancel | A button at the bottom, or Escape; no message | A button at the top; no message | same |  |
| Looking at a title during a matchup | No | An info button on each card | only in the app |  |
| Taking back one answer | Back, and “Change answer” in the message after the last one | The same | same | In the app from the next version. Held by shared cases. |
| Quick or careful | From 16 titles, on the first matchup. Quick stops after four and marks the title “Rough spot” in that browser | The same, marked on that phone | same | In the app from the next version. Held by shared cases. The marks are never in the profile. |
| The list changes on another device meanwhile | The title goes below the nearest one it lost to | The same | same | Shared cases, replayed only by the website’s tests so far. |
| After ranking | “Heat ranked #3 (8.6).” | The same | same |  |
| After re-ranking | “Heat re-ranked #3 (8.6).” | The same | same |  |
| Only one title | “That’s your only ranked movie.” | The same | same |  |
| Buttons in that message | Share, Add to diary or Edit diary, Review, Change answer | The same | same | Under Diary below is which. |
| How long it stays | 6 seconds | 6 seconds, longer for long messages, or until used with VoiceOver | same |  |
| Rating request for the App Store | No | After the 10th, 50th and 200th new title | only in the app | It is about the app. |

## My Ranking

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Score | 10.0 for the first, 0.0 for the last, one decimal | The same | same | Every place in lists up to 1,200 agreed. |
| Decimal mark | Always a dot | The same | same |  |
| Score colors | 7 and up, 4 and up, below | The same | same |  |
| Empty list | “Nothing ranked yet. Choose a movie you’ve seen to start your list.” | The same, with “Choose a movie” | same | The website adds Import from Letterboxd when signed in; the app has it in Account. |
| A list that hasn’t arrived yet | “Loading your ranking…”, then “Couldn’t load your ranking. Check your connection. It will show here as soon as it arrives.” | The same | same | The watchlist too. |
| Genre buttons | All, then every genre by number of titles | The same | same |  |
| Count with a genre | “5 of 40 · Drama” | “5 of 40 movies · Drama” | different on purpose | The website’s count sits in the heading, the app’s stands alone. |
| The chosen genre runs out | The filter clears itself | The same | same |  |
| Moving a title | A handle on each row; Up and Down keys work too | Edit, then drag | different on purpose | Each fits its device. The support page explains the app’s way. |
| Moving within a genre | Just above the title it is dropped in front of | The same | same |  |
| Re-rank | In search, the details and the title’s page | Swipe, search and the title’s page | different on purpose | Swiping belongs to the phone. |
| Remove | “Remove Heat? It leaves your ranking. You can rank it again later.” | The same | same | The website’s full title page has no Remove; its list and details do. |
| Clear all | Yes, with a question | No | only on the website | The app’s message about a deleted account says the rankings are “yours to keep or clear”; there it is one title at a time. |
| Does this look right? | From 10 titles: up to two questions a day about neighbors or a rough spot | The same | same | In the app from the next version. Held by shared cases. Each device keeps its own count. |
| Long lists | The first 50, then “Show all” | All of it | different on purpose | The website draws less at once. |
| Searching your own ranking | No | From 12 titles | only in the app |  |
| Share and Share card above the list | Yes | No; share from a title’s row or page | only on the website |  |
| Compare with me | A link, `/compare/<username>`, to rank five of someone’s titles without an account | Compare, in the menu in My Ranking, shares the link; the page itself opens on the website | different on purpose | Public accounts with five titles or more; the app leaves typed-in titles out of the five. In the app from the next version. |
| Private / Public button above the list | Yes | No; the switch is in Account | only on the website | The same setting as the switch in Account, which both have. |

## Watchlist

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Heading and line | “Watchlist (12)”, “Movies you want to see. Once you’ve seen one, rank it.” | The same line, no count | same |  |
| Order | Newest first | Newest first | same |  |
| Main button | Rank it | Rank it | same |  |
| Opening a title | Its details | Its page | same |  |
| Taking a title off | ✕ on the row | A menu, or a swipe | same |  |
| Added, removed | “Heat added to your watchlist.”, “Heat removed from your watchlist.” | The same | same |  |
| Empty | “Nothing on your watchlist”, “Search above for a movie you want to see.” | “Nothing on your watchlist”, “Tap the bookmark on a movie you want to see.” | different on purpose | Each names what is on its own screen. |
| Ranking takes a title off | Yes, once ranking is finished | The same | same |  |
| Taking it off from the title’s page | No, the button says “On your watchlist” | Yes, a second tap | only in the app |  |

## Title pages

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Where a title opens | A details box, or a full page of its own | A full page | different on purpose | The box keeps your place on a large screen. |
| Order of the page | Facts, about, where to watch, buttons, diary, reviews | Facts, buttons, diary, where to watch, about, reviews | different on purpose | A layout for each screen. The parts are the same. |
| Rank line | “#3 of 20 in your ranking · 8.9” | “#3 of 20 in your ranking 8.9” | same |  |
| Rating | “8.2/10 on TMDB” | The same | same |  |
| Running time and seasons | 2h 28m, 5 seasons | The same | same |  |
| Credits | Director, Directors or Created by; Cast, first five | The same | same |  |
| Buttons, not ranked | Rank it, Add to watchlist | The same | same |  |
| Buttons, ranked | Share card, Re-rank | The same | same |  |
| Link to the title | Copy link | Share link | different on purpose | The app hands it to the phone’s share sheet. |
| Where to watch | “Where to watch in the United States”: Stream, Free, Rent or buy, 12 of each | The same | same |  |
| Which country | The browser’s language | The phone’s region | different on purpose | Each is the best guess its device gives. Both now say which country it is. |
| Credits for it | “Prices and links on TMDB”, “Streaming data from JustWatch” | The same | same |  |
| About the title won’t load | “Couldn’t load the description. Check your connection and try again.”, Try again | The same | same |  |
| The whole title won’t load | “Couldn’t load this title. …”, or “We couldn’t find that title.” | The description line above | different on purpose | The app always has the title itself to show. |

## Diary

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Logging | “Log a watch”, “Seen it before”, a day up to today | The same | same |  |
| Seen it before ticked for you | Only when the diary has the title | The same | same |  |
| Messages | “Added to your diary”, “Diary updated”, “Taken out of your diary” | The same | same |  |
| Failure | “Couldn’t update your diary. Check your connection and try again.” | The same | same |  |
| Taking an entry out | Remove from diary | The same | same |  |
| On a title’s page | Every watch | The first 5, “and 3 more” | different on purpose | Less scrolling on a phone. |
| Without a username | Works | The same | same |  |
| Your whole diary | My Diary, from a calendar button beside Account and in My Ranking, and a Diary tab on your profile; newest 1,000 | My Diary, from a calendar button in My Ranking and from your profile; newest 1,000 | same | Rows, order and changes are held by shared cases. |
| Month and Year | A calendar of posters for each month, where a day can be chosen; a year with totals, rewatches and every watch | The same | same | Held by shared cases. Weeks start as they do where the person is. |
| Ranking a new movie | “Added to your diary for today.”, explained before the first one | The same | same | Held by shared cases. Only offered for shows, re-ranking, a title the diary has, the first 10 movies and from the third new movie in a day. Never for an import. |
| Turning that off | “Add new movies when I rank them”, in My Diary, for that browser | The same, for that phone | same | Kept on the device, so each one asks once. |
| Add movies you ranked this past week | In My Diary; each with a likely day, from the daily copies, to add or leave out | The same | same | Held by shared cases. One taken out of the diary isn’t offered again on that device. The day can be one early: the daily copy is made once a day, and not always before the first ranking. The website also shows “Added to your diary”; the app only reads it out. More than 20 from one day are taken for an import and left out. |
| Changing a watch from the diary | Change on each row, with the day, Seen it before and Remove from diary | Swipe a row for Change and Remove | different on purpose | Swiping belongs to the phone. |
| A change that doesn’t save | The window stays open with what was entered | The window has closed; the row goes back to what it was | different on purpose | The message is the same. |
| Your own diary, empty | “Nothing logged yet. Rank a new movie, or log a watch from any title’s page.” | The same | same |  |
| Someone else’s diary | A Diary tab on their profile, newest 500 | A Diary button on their profile, newest 500 | same |  |
| Someone else’s, empty | “Nothing logged yet.” | The same | same |  |
| Who can see it | Whoever can see the lists | The same | same |  |

## Reviews

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Who can write one | Anyone who has ranked the title, one each | The same | same |  |
| Length and problems | 500 characters; “Write something first.”, “Reviews can’t include slurs.” | The same | same | Held by shared cases. |
| Post button | Post review, then Save | Post, then Save | different on purpose | The app’s sits in the title bar. |
| What “Has spoilers” does | Not explained | “People see a review with spoilers only once they ask to.” | only in the app | Only the line. Both hide the review. |
| Hidden reviews | “Has spoilers. Show the review”, “Review hidden” | The same | same |  |
| Leaving a half-written review | Asks before it is lost | Can’t be swiped away while there is text | different on purpose | Same result. The website asks twice from the details box, see the log. |
| Delete | “Delete your review? Its likes go with it.” | The same | same |  |
| Order and rank | Yours, then people you follow, then everyone; “ranks it #3”, “edited” | The same | same |  |
| Won’t load | “Couldn’t load reviews. Check your connection and try again.” | The same | same |  |

## Stats

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Where | A fold-out under My Ranking, hidden when empty | Its own screen | different on purpose | Room. |
| Headings and cards | Genres, By decade, Insights; ranked, on your watchlist, top genre, genres | The same | same |  |
| Insights | The same lines | The same lines | same | Apart from the NYT line. |
| Empty | “Rank some movies to see your stats.” | “No stats yet”, and the same sentence | same |  |
| Which genres count | All of a title’s genres, as with the genre buttons | The same | same | Held to the same answers by `shared/fixtures/stats.json`. |

## Share cards

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Card | Feed 4:5 and Story 9:16, always light | The same layout, in the phone’s serif | different on purpose | Documented in the app’s code. |
| Line on a first card | “My first ranked TV show” | The same | same |  |
| Caption | “Heat (1995) just landed at #3 of 40 in Ann’s movie ranking: 8.6/10.” | The same | same |  |
| Link in it | movirank.com/u/name, or the home page for private accounts | The same | same | A locked page helps no one. |
| Share, Instagram, Save image, Copy image, Copy caption | Yes | Yes | same | The website says “Save for Instagram” where a browser can’t share pictures. |
| Post on X | Yes | No; X is in the share sheet | only on the website |  |
| Copy link | No; it is in the caption | Yes | only in the app |  |
| Notes | “Your account is private, so the caption links to movirank.com instead of your list.”, “Sign in to link people straight to your own list.” | The same | same |  |
| Make public, from the card | Yes, with the question | No | only on the website | The app’s switch is in Account. |
| A poster is missing | A film frame, no message | A film frame, “Some posters didn’t load. Try again” | only in the app | Only the message. |

## Feed and Activity

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Pages | Feed, Activity, Following (3), Followers (5), Find people | Feed, Following, Followers, Find; Activity behind the heart | different on purpose | Five names with counts don’t fit across a phone. |
| Posts | “Ann ranked Heat at #3”, “Ann’s top 10 movies changed”, “🎉 Ann ranked their 50th movie”, “Ann joined Movirank”, “Ann reviewed Heat · ranks it #3” | The same | same |  |
| How many | 60, shown 20 at a time | 60 | different on purpose | The website has “Show more”, the app scrolls. |
| Following nobody | “Follow people to see what they’re ranking.”, Find people | The same | same |  |
| Nothing from them yet | “Nothing yet from the people you follow.” | The same | same |  |
| Signed out | “Sign in to follow friends and see what they’re ranking.”, Sign in | “See what friends are ranking”, “Sign in with the account button above to see the people you follow.” | different on purpose | Each points to its own way of signing in. |
| No username | “Pick a username so friends can find and follow you.” | The same | same |  |
| Won’t load | “Couldn’t load your feed. Check your connection and try again.” | The same | same |  |
| Tapping a post about a title | Opens the title | Opens the person; the poster opens the title | different on purpose | Explained in the app’s code: a link in a row takes the whole row. |
| Rank or save a title from a post | In the details | A menu on the post | different on purpose | The website’s details have both buttons. |
| Pull to refresh | No | Yes | only in the app | A phone gesture. |
| Likes | A heart and a count; nobody likes their own | The same | same |  |
| A like fails to be taken back | “Couldn’t take the like back. Check your connection and try again.” | The same | same |  |
| Activity | “Ann liked your #3 ranking of Heat”, “Ann started following you”, the newest 50 | The same | same |  |
| Activity, empty | “When people like your posts or follow you, you’ll see it here.” | The same | same |  |
| Number on the Feed tab | Requests, new followers and new likes | The same | same |  |
| Times | just now, 5m ago, 3h ago, 2d ago, 4mo ago | The same | same |  |

## People

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Follow button | Follow, Request, Requested, Following, Follow back, Unblock | The same | same |  |
| Follow while signed out | Leads to signing in | The same | same |  |
| Messages | “Following Ann”, “Asked to follow Ann”, “Ann now follows you” and so on | The same | same |  |
| Unfollowing a private person | “You’d need to ask again to see their rankings.” | The same | same |  |
| Requests | Approve, Decline, newest first | The same | same |  |
| New followers | Up to 5, newest first, ✕ to dismiss | The same | same | Remembered on each device only. |
| Removing a follower | “They won’t be told, and can follow you again.” | “They won’t be told. They can follow you again.” | same |  |
| Following, empty | “You aren’t following anyone yet.” | The same | same |  |
| Followers, empty | “No followers yet. Invite friends to follow you.” | The same | same |  |
| Order of people | By match, then name; other lists by name | The same | same |  |
| Match | “82% match”, the same sum and colors | The same | same |  |
| What match means | “How alike your rankings and Ann’s are. …” | The same | same |  |
| Awards | “Awards among the people you follow”, the same winners and texts | The same | same | The app runs the website’s own code. |
| Suggestions | Follows you, Friends of friends, Follows the same people, Similar taste, New on Movirank | The same | same |  |
| Finding people | “Name or @username”; username, then whole name, then any word | The same | same |  |
| Nobody found, search failed | “No one found. Check the spelling, or invite them.”, “Couldn’t search. Check your connection and try again.” | The same | same |  |
| Inviting | Share, Copy link, Text, Email, QR code | Share, Invite from Contacts, QR code | different on purpose | Contacts exist only on the phone, and its share sheet has text and email. |
| Someone’s lists, empty | “Nothing ranked yet.” | The same | same |  |
| Counts under their name | “12 movies · 3 shows ranked” | In the switch: “Movies (12)”, “TV Shows (3)” | different on purpose | The website has both. |
| Follower counts you can’t see | A lock | A dash | different on purpose | The lock is explained to screen readers. The app’s screen says “Only approved followers can see this”. |
| Private account | “Only followers they approve can see their rankings.”, “Your request is waiting for approval.” | The same | same |  |
| Won’t load | “Couldn’t load this profile. Check your connection and try again.” | The same | same |  |
| Unknown name | “There’s no @name on Movirank.” | The same | same |  |
| Your own profile | Like anyone’s, with the lists on this page, and no Follow, menu, Rank it or watchlist buttons | The same | same | Your name in the Feed, reviews and lists of people opens it. |
| Your name at the top of the page, or in Account | Opens your profile | Is only shown | different on purpose | On the website it is always in view. |
| Block | “You’ll stop following each other, and they won’t be told.” | The same | same |  |
| Someone you’ve blocked | “You blocked this person.” | The same | same |  |
| Reports | The same reasons, 500 characters, “They aren’t told. You can also block them.” | The same | same | The button says “Send report” on the website and “Send” in the app’s title bar. |
| Offensive titles people typed in | “Hidden title” to others | The same | same |  |
| Photos | Google’s only | The same | same |  |

## Account and sign-in

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Ways to sign in | Apple, Google, email | The same | same |  |
| Button words | “Sign in with Apple”, “Sign in with Google”, “Sign in with email” | The same; the email boxes are on the screen already | same |  |
| Creating an account with email | Yes | No; Apple or Google | only on the website | The app’s email boxes are for existing accounts. |
| Wrong email or password | “Incorrect email or password.” | The same | same |  |
| No connection | “Couldn’t connect. Check your connection and try again.” | The same | same |  |
| Forgot password | “If that email has an account, a link to reset the password is on its way.” | The same | same | Without an address: “Enter your email above first.” and “Enter your email first.” Each fits its layout. |
| An Apple Account Movirank hasn’t seen | “Have you used Movirank before?” | The same | same | The two answers are in the opposite order. |
| Adding a way to sign in | “Add Sign in with Apple”, “Add Sign in with Google” | The same | same |  |
| Username rules | 3 to 20 letters, numbers or underscores; the same problems | The same | same | Held by shared cases. |
| First username | “Pick a username”, Later, Save | The same | same |  |
| Agreeing to the rules | Said when picking or changing a name or username | The same | same |  |
| What is always visible | “Your name, username, photo and how many titles you’ve ranked are always visible.” | The same | same |  |
| Private account | “Only followers you approve see your lists and activity.” | The same | same |  |
| Going public | “Make your account public?”, with the number of requests | The same | same |  |
| Said afterwards | “Your account is public.”, “Your account is private.” | Nothing; the switch shows it | different on purpose | The website’s lock button has no words beside it to change. |
| Blocked people | The same list and sentence; someone who has gone is “Deleted account” | The same | same |  |
| Edit profile | Boxes in Account | A window of its own | different on purpose | Layout. |
| Sign out | Puts the lists away for the next sign-in; “Signed out.” | The same, no message | same |  |
| Delete account | What goes, what to type, how to prove it’s you, save a copy first | The same | same | “This device” and “this phone”. |
| Where Delete account is | Account, or Backups without a username | Account | different on purpose | The support and privacy pages explain it. |
| Deleted on another device | A message at once | An alert at once | same |  |

## Syncing, backups and import

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Status | Synced, Saving…, Syncing…, Waiting to sync, Sync off | The same, with Signed out | different on purpose | “Sync off” is for a full browser, which a phone doesn’t have. |
| Waiting | “Couldn’t connect. Your changes are safe on this device and will sync when it connects.” | “Your changes are safe on this phone and will sync when it connects.” | different on purpose | The website’s is a passing message; the app’s sits under “Waiting to sync”. |
| Joining two lists | The same rules | The same rules | same | Held by shared cases. |
| Removals remembered | 5,000 a list | 5,000 a list | same | Versions 1.0.2 to 1.0.5 keep 1,000. |
| Name of the button | Restore an earlier version; Backups in the bar for someone without a username | The same, always in Account | different on purpose | Without a username the website has no Account window. The support page says so. |
| Backups explained | “… and before a big removal such as Clear all.” | “… and before a big removal.” | different on purpose | The app has no Clear all. |
| A copy’s name | December 4, 2026; with the time before a removal, or when two are from one day | The same | same |  |
| Restoring | “Restore December 4, 2026?”, “Brought back 3 titles.” | The same | same | Neither posts to the Feed. |
| Backups won’t load | “Couldn’t load your backups. Check your connection and try again.” | The same | same |  |
| Where the import is | My Ranking, movies, signed in | Account, signed in or not | different on purpose | The website keeps it beside the list. The help page explains both. |
| Introduction | “Bring in the movies you’ve rated on Letterboxd. …” | The same, with three steps | same |  |
| Choosing the file | Choose file | The same | same |  |
| What it reads | The same files, columns and stars; a ZIP is told by its contents | The same | same |  |
| Finding a film | By name and the year it first came out | The same | same | In the app from the next version. |
| Going private when picking a username | In the same save | The same | same | In the app from the next version. |
| Problems with the file | “This ZIP file has no ratings.csv. Is it Letterboxd’s export?” and so on | The same | same |  |
| Merge | Merge, or Import into an empty list | Add 12 movies | same | The same placing. |
| Replace all | Yes, with a question | No | only on the website | On purpose, says the app’s code: it only adds. |
| Undo | For a day, in that browser | While the screen is open | different on purpose | Undoing a merge takes off only what was added, on both. The help page explains both. |
| Couldn’t reach TMDB | Says so, offers Try again | The same | same |  |

## Only about the phone

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| Notifications | No | New followers and requests, your follow requests approved, likes, reviews of titles you’ve ranked | only in the app |  |
| Home Screen widgets | No | Top Ranked, Watchlist | only in the app |  |
| Newer version | No need | “Movirank 1.0.6 is out.”, Update, Not now | only in the app |  |

## Credits and help

| Item | Website | App | Status | Note |
|---|---|---|---|---|
| TMDB notice | In every footer | In About | different on purpose | Kept to one place in the app on purpose. |
| Help links | How it works, iPhone app, Privacy, Support | Privacy, Support | different on purpose | The app has no link to How it works. |
| Made by | “a website by” on the home page, “Made by” on the help pages | “Made by” | different on purpose | The home page has the owner’s own credit line. |

## Whole features on one side only

Checked against the home page, `iphone.html`, `support.html`, `how-it-works.html`, `letterboxd-import.html`, `privacy.html`, `llms.txt` and the messages in the website and the app.

**Only on the website**

| Feature | Promised on the other side? |
|---|---|
| New York Times lists, tags and stats line | No. No help page mentions them. |
| Clear all | Not by name. After an account is deleted on another device, the app says the rankings left there are “yours to keep or clear”, and the app can only remove them one at a time. |
| Replace all in the Letterboxd import | No. The help page says it is on the website. |
| Creating an account with an email address | No. The app’s page says “Sign in with Apple, Google or email”, which is true for an account that exists. |
| Light and dark switch | No. |
| Post on X | No. |
| The page a Compare link opens | No. The help pages say it is on the website, and say the same of Back, Quick or careful and “Does this look right?” until the next app version is out. |

**Only in the app**

| Feature | Promised on the other side? |
|---|---|
| Home Screen widgets | No. `llms.txt` lists them under iPhone. |
| Notifications | No. `llms.txt` lists them under iPhone, and the privacy page speaks of an iPhone. |
| Searching your own ranking | No. |
| A look at a title during a matchup | No. |
| Invite from Contacts | No. Only the app’s page mentions contacts. |
| Newer version notice and rating request | No. They are about the app. |

The App Store text is not in this repository, so it was not checked again for this page. What was found in it earlier is in the log.
