    // Pure logic shared with the iPhone app's tests (see shared/fixtures).
    import { getScore, scoreClass } from "./core/score.mjs";
    import { QUICK_MATCHUPS, canBeQuick, globalIndexOf, createSession, positionIn, recordChoice } from "./core/ranking.mjs";
    import { computeCompatibility } from "./core/compatibility.mjs";
    import { computeStats } from "./core/stats.mjs";
    import { findFilm, mergeImported, orderMatches, parseLetterboxdRatings, ratingsFileName, putBack, undoImport } from "./core/letterboxd.mjs";
    import { afterCheck, checksLeft, dayOf, markRough, nextCheck, readChecks, readRough, stillFits } from "./core/checks.mjs";
    import { COMPARE_TITLES, agreement, compareChoices, compareLink } from "./core/compare.mjs";
    import { mergeLists } from "./core/merge.mjs";
    import { joinTabs, markOf } from "./core/tabs.mjs";
    import { backupDate, backupNames, isBeforeRemoval } from "./core/backups.mjs";
    import { LATELY, afterRanking, daysBefore, rankedOn } from "./core/diary.mjs";
    import { countryName, watchOptions, watchRegion } from "./core/watch.mjs";
    import { ENOUGH_TO_SUGGEST, createBrowse, favorites, mixed } from "./core/browse.mjs";
    import { searchTitles } from "./core/search.mjs";
    import { milestoneReached } from "./core/feed.mjs";
    import { nowPrivate } from "./core/people.mjs";
    import { firstName, rankingsLink, shareCaption } from "./core/share.mjs";
    import { ownTitle, parseTitle, titleFacts, withYear } from "./core/title.mjs";
    import { closeWindowsIn, useDialog, usePopup } from "./dialog.mjs";
    import { countGenres, parseGenres, titleGenres, wholeListMove } from "./core/genres.mjs";
    import { createSync, rebaseList } from "./core/sync.mjs";
    import { createCloud } from "./cloud.mjs";
    import { createSocial } from "./social.mjs";
    import { TROPHY_DESCRIPTIONS, computePersonalBadges, computeTrophies } from "./core/awards.mjs";
    import { createEraser, rankingsCopy, removeAccount } from "./account.mjs";
    import { deleteAccount, finishDeletion } from "./core/deletion.mjs";
    import { accountProof, joinExisting } from "./core/joining.mjs";
    import { AddAppleModal, Avatar, NewcomerModal, AccountModal, AdminPanel, DeleteAccountModal, DiaryList, DiaryWindow, FeedTab, InviteModal, MyDiary, ProfileHeader, TitleDiary, TitleReviews, UsernameModal, mayLeaveReview, useActivity, useSocial } from "./social-ui.jsx";

    const { useState, useEffect, useRef, useMemo, useCallback } = React;

    // Keeps an error in one part of the page to that part: without this, React takes the
    // whole page away. `onBack` is a way out, where there is one.
    class Guard extends React.Component {
      constructor(props) { super(props); this.state = { failed: false }; }
      static getDerivedStateFromError() { return { failed: true }; }
      componentDidCatch(error) { console.error("Couldn't show this part:", error); }
      render() {
        if (!this.state.failed) return this.props.children;
        const { onBack } = this.props;
        return (
          <div style={{ textAlign: "center", padding: 60 }} role="alert">
            <p style={{ color: "var(--text-muted)" }}>Couldn’t show this. Your rankings are safe.</p>
            <button className="profile-back" onClick={() => this.setState({ failed: false })}>Try again</button>{" "}
            {onBack && <button className="profile-back" onClick={onBack}>&#x2190; Back</button>}
          </div>
        );
      }
    }

    // ─── This browser's storage ─────────────────────────────────
    // It can be full, or blocked for the site. Neither may stop the page.
    const browserStore = {
      get(key) { try { return localStorage.getItem(key); } catch { return null; } },
      set(key, value) { try { localStorage.setItem(key, value); return true; } catch { return false; } },
      remove(key) { try { localStorage.removeItem(key); } catch { /* blocked: nothing is there */ } },
    };
    const LIST_KEYS = { movies: "movi-ranked-list", tvShows: "movi-tv-ranked-list", watchlist: "movi-watchlist", tvWatchlist: "movi-tv-watchlist" };

    // A stored list, or null if there is none or it can't be read.
    function parseList(text) {
      try {
        const list = JSON.parse(text);
        return Array.isArray(list) ? list.filter(m => m && m.id != null) : null;
      } catch { return null; }
    }

    // Whose lists this browser holds: an account's id, or null for nobody's. Undefined
    // when that isn't recorded.
    function storedOwner() {
      try { return JSON.parse(browserStore.get("movi-sync")).owner; } catch { return undefined; }
    }
    // The titles known here when an account signed in, those already taken off included.
    function broughtIn() {
      try { return JSON.parse(browserStore.get("movi-sync")).brought || {}; } catch { return {}; }
    }
    // Whether they were cleared because their account was deleted here.
    function wasCleared() {
      try { return !!JSON.parse(browserStore.get("movi-sync")).cleared; } catch { return false; }
    }

    // What the last Letterboxd import changed, kept for a day: { uid, at, imported,
    // watch, watchOrder } and, if it replaced the list, `before`. See undoImport.
    const IMPORT_KEY = "movi-import-backup";
    function readImport() {
      try {
        const record = JSON.parse(browserStore.get(IMPORT_KEY));
        return record && record.uid && Array.isArray(record.imported) ? record : null;
      } catch { return null; }
    }

    // ─── Firebase Init ──────────────────────────────────────────
    const FIREBASE_READY = typeof FIREBASE_CONFIG !== "undefined"
      && FIREBASE_CONFIG.apiKey
      && FIREBASE_CONFIG.apiKey !== "YOUR_API_KEY_HERE";

    // For trying things out: on this computer only, ?practice uses the local practice
    // server (npm run practice) instead of the real accounts, until the tab closes.
    const PRACTICE = (() => {
      if (!["localhost", "127.0.0.1"].includes(location.hostname)) return false;
      try {
        if (new URLSearchParams(location.search).has("practice")) sessionStorage.setItem("movi-practice", "1");
        return sessionStorage.getItem("movi-practice") === "1";
      } catch { return false; }
    })();

    let db = null;
    let auth = null;
    if (FIREBASE_READY) {
      firebase.initializeApp(PRACTICE ? { ...FIREBASE_CONFIG, projectId: "demo-movi" } : FIREBASE_CONFIG);
      auth = firebase.auth();
      db = firebase.firestore();
      if (PRACTICE) {
        auth.useEmulator("http://127.0.0.1:9099");
        db.useEmulator("127.0.0.1", 8085);
      }
    }

    const ADMIN_UID = "lF7taXh4NETa3h2UPZI6SGnWWcj2";
    // Movirank on the App Store. Without a country, so each visitor gets their own store.
    const APP_STORE_URL = "https://apps.apple.com/app/id6841715070";

    // Apple's own badge, near the top of the page, where people look first.
    function AppStoreBadge() {
      return (
        <a className="app-store-badge" href={APP_STORE_URL} target="_blank" rel="noopener noreferrer">
          <img src="/app-store-badge.svg" alt="Download Movirank on the App Store" width="120" height="40" />
        </a>
      );
    }

    function AppStoreLink() {
      return (
        <div className="app-store-link">
          <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer">
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" /></svg>
            Get the free iPhone app
          </a>
        </div>
      );
    }

    // ─── Process Movie Database ─────────────────────────────────
    const TMDB_IMG = "https://image.tmdb.org/t/p/w200";
    const TMDB_IMG_LG = "https://image.tmdb.org/t/p/w300";
    const TMDB_IMG_XL = "https://image.tmdb.org/t/p/w500";
    // Share-card sizes must not be used anywhere else. <Poster> fetches without
    // crossOrigin, and TMDB sends its CORS header only to requests that ask; a card that
    // reuses one of those URLs gets the cached copy without it and loses the poster.
    // tests/share-card.test.mjs checks this.
    const CARD_IMG = "https://image.tmdb.org/t/p/w780";
    const CARD_IMG_NEIGHBOR = "https://image.tmdb.org/t/p/w342";
    const TMDB_API_KEY = (typeof TMDB_API_KEY_CONFIG !== "undefined" && TMDB_API_KEY_CONFIG)
      ? TMDB_API_KEY_CONFIG : "39a17d2f20e6ebc19af8eadbf015f5ab";
    const TMDB_SEARCH_URL = "https://api.themoviedb.org/3/search/movie";

    const GENRE_MAP = {28:"Action",12:"Adventure",16:"Animation",35:"Comedy",80:"Crime",99:"Documentary",18:"Drama",10751:"Family",14:"Fantasy",36:"History",27:"Horror",10402:"Music",9648:"Mystery",10749:"Romance",878:"Sci-Fi",10770:"TV Movie",53:"Thriller",10752:"War",37:"Western"};
    const TV_GENRE_MAP = {10759:"Action & Adventure",16:"Animation",35:"Comedy",80:"Crime",99:"Documentary",18:"Drama",10751:"Family",10762:"Kids",9648:"Mystery",10763:"News",10764:"Reality",10765:"Sci-Fi & Fantasy",10766:"Soap",10767:"Talk",10768:"War & Politics",37:"Western"};

    const seen = new Set();
    const MOVIE_DB = MOVIE_DATA
      .map(([id, title, year, genre, poster]) => ({ id, title, year: String(year), genre, poster }))
      .filter(m => { if (seen.has(m.id)) return false; seen.add(m.id); return true; });

    const tvSeen = new Set();
    const TV_DB = (typeof TV_DATA !== "undefined" ? TV_DATA : [])
      .map(([id, title, year, genre, poster]) => ({ id, title, year: String(year), genre, poster }))
      .filter(m => { if (tvSeen.has(m.id)) return false; tvSeen.add(m.id); return true; });

    // The New York Times' "100 Best" lists (nyt-lists.js), in NYT order. Entries
    // carry TMDB ids, so being ranked = "I've seen it" and being on the
    // watchlist = "I want to see it", with nothing extra to store.
    function buildNytList(rows) {
      return rows.map(([nytRank, id, title, year, genre, poster]) => ({ id, title, year: String(year), genre, poster }));
    }
    const NYT_TV = buildNytList(typeof NYT_TV_100 !== "undefined" ? NYT_TV_100 : []);
    const NYT_MOVIES = buildNytList(typeof NYT_MOVIES_100 !== "undefined" ? NYT_MOVIES_100 : []);
    const NYT_TV_RANK = new Map(NYT_TV.map((m, i) => [m.id, i + 1]));
    const NYT_MOVIE_RANK = new Map(NYT_MOVIES.map((m, i) => [m.id, i + 1]));
    const NYT_LIST_INFO = {
      tv: { name: "100 Best TV Shows of the 21st Century", url: "https://www.nytimes.com/bestTV" },
      movie: { name: "100 Best Movies of the 21st Century", url: "https://www.nytimes.com/interactive/2025/movies/best-movies-21st-century.html" },
    };
    function nytRankFor(id, isTV) {
      return (isTV ? NYT_TV_RANK : NYT_MOVIE_RANK).get(id) || null;
    }

    // An answer from TMDB. Throws when it can't be reached or refuses.
    async function askTMDB(path, query) {
      const params = new URLSearchParams({ api_key: TMDB_API_KEY, language: "en-US", ...query });
      const resp = await fetch(`https://api.themoviedb.org/3/${path}?${params}`);
      if (!resp.ok) throw Object.assign(new Error("TMDB " + resp.status), { status: resp.status });
      return resp.json();
    }

    // TMDB's titles with the fields a profile stores.
    function titlesFrom(results, isTV) {
      const genres = isTV ? TV_GENRE_MAP : GENRE_MAP;
      return (results || []).filter(m => m && (isTV ? m.name : m.title)).map(m => ({
        id: m.id,
        title: isTV ? m.name : m.title,
        year: ((isTV ? m.first_air_date : m.release_date) || "").slice(0, 4),
        genre: (m.genre_ids && genres[m.genre_ids[0]]) || "Drama",
        poster: m.poster_path || null,
        rating: m.vote_average || null,
      }));
    }

    async function searchTMDB(query, isTV) {
      const data = await askTMDB(isTV ? "search/tv" : "search/movie", { query, include_adult: false, page: 1 });
      return titlesFrom(data.results, isTV);
    }

    // ─── Title URLs ─────────────────────────────────────────────
    // Every movie and show has a page at /movie/<tmdb id> or /tv/<tmdb id>. The
    // site is static, so 404.html forwards those paths here as /?movie=<id>.
    function readTitleRoute() {
      var path = window.location.pathname.match(/^\/(movie|tv)\/(\d+)\/?$/);
      if (path) return { id: Number(path[2]), isTV: path[1] === "tv" };
      var params = new URLSearchParams(window.location.search);
      var movieId = params.get("movie");
      var tvId = params.get("tv");
      if (movieId && /^\d+$/.test(movieId)) return { id: Number(movieId), isTV: false };
      if (tvId && /^\d+$/.test(tvId)) return { id: Number(tvId), isTV: true };
      return null;
    }

    // Someone's profile is at /u/<username> (or /?user=, as 404.html forwards it).
    function readUserRoute() {
      var path = window.location.pathname.match(/^\/u\/@?([A-Za-z0-9_]{3,20})\/?$/);
      var name = path ? path[1] : new URLSearchParams(window.location.search).get("user");
      return name && /^[A-Za-z0-9_]{3,20}$/.test(name) ? name.toLowerCase() : null;
    }

    // Comparing with someone is at /compare/<username> (or /?compare=, as 404.html forwards it).
    function readCompareRoute() {
      const path = window.location.pathname.match(/^\/compare\/@?([A-Za-z0-9_]{3,20})\/?$/);
      const name = path ? path[1] : new URLSearchParams(window.location.search).get("compare");
      return name && /^[A-Za-z0-9_]{3,20}$/.test(name) ? name.toLowerCase() : null;
    }

    // My own diary is at /?diary.
    const isDiaryRoute = () => new URLSearchParams(window.location.search).has("diary");

    function titlePath(id, isTV) {
      return "/" + (isTV ? "tv" : "movie") + "/" + id;
    }

    // Custom entries have no TMDB id, so there is no page to link to.
    function isCustomTitle(id) {
      return typeof id === "string" && id.indexOf("custom_") === 0;
    }

    function copyTitleLink(id, isTV, onToast) {
      var url = window.location.origin + titlePath(id, isTV);
      if (!navigator.clipboard) { onToast("Link: " + url); return; }
      navigator.clipboard.writeText(url).then(function() {
        onToast("Link copied");
      }).catch(function() {
        onToast("Link: " + url);
      });
    }

    // ─── Poster Component ───────────────────────────────────────
    // `small` is for the 40 px ones in rows, which need less than the usual file. `inView` is
    // for one that is always on screen: Safari's lazy images don't share readyPoster's file.
    const SMALL_POSTERS = [92, 154, 200];
    function Poster({ poster, title, className, style, size, small, inView }) {
      const [failed, setFailed] = React.useState(false);
      // A new poster path deserves a fresh attempt
      React.useEffect(() => { setFailed(false); }, [poster]);
      const base = size === "xl" ? TMDB_IMG_XL : size === "lg" ? TMDB_IMG_LG : TMDB_IMG;
      if (poster && !failed) {
        // src comes last: React sets these in order, and Safari starts on it at once.
        const sizes = small ? { sizes: "40px", srcSet: SMALL_POSTERS.map(w => `https://image.tmdb.org/t/p/w${w}${poster} ${w}w`).join(", ") } : {};
        return <img loading={inView ? "eager" : "lazy"} {...sizes} src={`${base}${poster}`} alt={title} className={className} style={style} onError={() => setFailed(true)} />;
      }
      return (
        <div className={`poster-placeholder ${className || ""}`} style={style}>
          {title ? title.slice(0, 20) : "?"}
        </div>
      );
    }

    // The larger file for the title's own window, asked for as a row is pressed.
    const readyPoster = movie => { if (movie.poster) new Image().src = TMDB_IMG + movie.poster; };

    // ─── Share Card Canvas ──────────────────────────────────────
    // Draws a shareable social image entirely with Canvas 2D. Deliberately
    // reads from literal constants rather than CSS variables so the export is
    // identical regardless of light/night theme / viewport / device pixel ratio.
    const SHARE_TAGLINE = "Every movie ranked, one matchup at a time.";
    const SHARE_TAGLINE_TV = "Every show ranked, one matchup at a time.";

    // Mirrors the Matinee tokens in index.html (light theme): paper, ink, one
    // accent. TV frames get rounded corners, like the site header.
    const SHARE_THEMES = {
      movie: {
        bg: "#F5EFE4", bgRGB: "245,239,228", surface: "#FFFBF3", surface2: "#EBE3D4",
        text: "#1C1A17", muted: "#6A635A", faint: "#A0978A", ink: "28,26,23",
        accent: "#C8361F", shadow: "rgba(60,40,20,0.38)", scoreHigh: "#2F6B45", frameRadius: 3,
      },
      tv: {
        bg: "#EEF0E5", bgRGB: "238,240,229", surface: "#F8F9F2", surface2: "#E2E6D8",
        text: "#1A1D19", muted: "#5F665C", faint: "#9AA095", ink: "26,29,25",
        // Ink, not green, so a high score doesn't read as the TV accent
        accent: "#1F6B4E", shadow: "rgba(30,45,35,0.38)", scoreHigh: "#1A1D19", frameRadius: 10,
      },
    };
    const SHARE_SCORE_MID = "#8A6400";
    const SERIF = '"Fraunces", Georgia, "Times New Roman", serif';
    const SANS = '"Instrument Sans", "Helvetica Neue", Arial, sans-serif';

    // Every coordinate lives here so both aspect ratios share one drawing pass.
    const SHARE_LAYOUTS = {
      feed: {
        w: 1080, h: 1350, pad: 72,
        logoY: 40, logoScale: 0.88, wordmarkY: 178, wordmarkSize: 64, wordmarkTrack: -2,
        bylineY: 214, bylineSize: 25,
        rowH: 126, posterW: 84, rowGap: 24,
        aboveY: 232, heroY: 382, heroX: 305, heroW: 470, heroH: 705, belowY: 1124,
        footerY: 1296, footerSize: 40, taglineSize: 24, taglineGap: 34,
        heroTitleSizes: [54, 48, 42, 36],
        rankSize: 44, rankBadgeH: 74, scoreSize: 76, scorePillH: 112,
      },
      // Kept clear of the Story UI: nothing above y=200 or below y=1760.
      story: {
        w: 1080, h: 1920, pad: 80,
        logoY: 210, logoScale: 1.0, wordmarkY: 372, wordmarkSize: 76, wordmarkTrack: -2.5,
        bylineY: 416, bylineSize: 28,
        rowH: 150, posterW: 100, rowGap: 28,
        aboveY: 452, heroY: 626, heroX: 270, heroW: 540, heroH: 810, belowY: 1490,
        footerY: 1706, footerSize: 46, taglineSize: 27, taglineGap: 40,
        heroTitleSizes: [60, 53, 46, 40],
        rankSize: 50, rankBadgeH: 84, scoreSize: 86, scorePillH: 126,
      },
    };

    function shareScoreColor(score, theme) {
      if (score >= 7) return theme.scoreHigh;
      if (score >= 4) return SHARE_SCORE_MID;
      return theme.muted;
    }

    // Resolves to null (never rejects) so one dead poster degrades to a
    // placeholder tile instead of failing the whole card.
    function loadImageCORS(url) {
      return new Promise(function(resolve) {
        if (!url) { resolve(null); return; }
        var settled = false;
        var done = function(v) { if (!settled) { settled = true; resolve(v); } };
        var img = new Image();
        img.crossOrigin = "anonymous"; // must be set before src
        img.onload = function() { done(img); };
        img.onerror = function() { done(null); };
        img.src = url;
        setTimeout(function() { done(null); }, 6000);
      });
    }

    // ctx.roundRect only landed in Safari 16.4 and this site runs as an iOS PWA.
    function roundRectPath(ctx, x, y, w, h, r) {
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") { ctx.roundRect(x, y, w, h, r); return; }
      var rr = Math.min(r, w / 2, h / 2);
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y,     x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x,     y + h, rr);
      ctx.arcTo(x,     y + h, x,     y,     rr);
      ctx.arcTo(x,     y,     x + w, y,     rr);
      ctx.closePath();
    }

    function drawImageCover(ctx, img, x, y, w, h, r) {
      ctx.save();
      roundRectPath(ctx, x, y, w, h, r);
      ctx.clip();
      var iw = img.naturalWidth || img.width;
      var ih = img.naturalHeight || img.height;
      var scale = Math.max(w / iw, h / ih);
      var dw = iw * scale;
      var dh = ih * scale;
      ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      ctx.restore();
    }

    function truncateToWidth(ctx, text, maxW) {
      if (ctx.measureText(text).width <= maxW) return text;
      var lo = 0, hi = text.length;
      while (lo < hi) {
        var mid = Math.ceil((lo + hi) / 2);
        if (ctx.measureText(text.slice(0, mid) + "…").width <= maxW) lo = mid; else hi = mid - 1;
      }
      return text.slice(0, lo).replace(/\s+$/, "") + "…";
    }

    function wrapText(ctx, text, maxW, maxLines) {
      var words = String(text == null ? "" : text).split(/\s+/).filter(Boolean);
      var lines = [];
      var cur = "";
      var i = 0;
      while (i < words.length && lines.length < maxLines) {
        var trial = cur ? cur + " " + words[i] : words[i];
        if (!cur || ctx.measureText(trial).width <= maxW) { cur = trial; i++; }
        else { lines.push(cur); cur = ""; }
      }
      if (cur && lines.length < maxLines) { lines.push(cur); cur = ""; }
      if (!lines.length) return [];
      var last = lines.length - 1;
      var leftover = (i < words.length) || cur;
      lines[last] = truncateToWidth(ctx, leftover ? lines[last] + " " + (words[i] || "") : lines[last], maxW);
      return lines;
    }

    // Picks the largest size that fits without ellipsizing; falls back to the
    // smallest. Keeps "The Assassination of Jesse James…" readable.
    function fitText(ctx, text, maxW, maxLines, sizes, weight, family) {
      for (var i = 0; i < sizes.length; i++) {
        ctx.font = weight + " " + sizes[i] + "px " + family;
        var lines = wrapText(ctx, text, maxW, maxLines);
        var clipped = lines.some(function(l) { return l.slice(-1) === "…"; });
        if (!clipped) return { size: sizes[i], lines: lines };
      }
      var small = sizes[sizes.length - 1];
      ctx.font = weight + " " + small + "px " + family;
      return { size: small, lines: wrapText(ctx, text, maxW, maxLines) };
    }

    // Always drawn char-by-char: ctx.letterSpacing is Chrome 99+/Safari 17.4+
    // and the wordmark and small-caps labels depend on their tracking.
    function trackedWidth(ctx, text, tracking) {
      var w = 0;
      for (var i = 0; i < text.length; i++) w += ctx.measureText(text[i]).width + tracking;
      return w - (text.length ? tracking : 0);
    }

    function drawTracked(ctx, text, cx, y, tracking, align) {
      var total = trackedWidth(ctx, text, tracking);
      var x = align === "left" ? cx : (align === "right" ? cx - total : cx - total / 2);
      var prev = ctx.textAlign;
      ctx.textAlign = "left";
      for (var i = 0; i < text.length; i++) {
        ctx.fillText(text[i], x, y);
        x += ctx.measureText(text[i]).width + tracking;
      }
      ctx.textAlign = prev;
      return total;
    }

    // Titles without artwork get a ghosted film frame rather than their own
    // name — the title is already spelled out next to (or on top of) the tile.
    function drawFilmGlyph(ctx, cx, cy, scale, color) {
      ctx.save();
      ctx.translate(cx - 31 * scale, cy - 41 * scale);
      ctx.scale(scale, scale);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 3;
      roundRectPath(ctx, 0, 0, 62, 82, 4);
      ctx.stroke();
      roundRectPath(ctx, 24, 5, 14, 5, 1); ctx.fill();
      roundRectPath(ctx, 24, 72, 14, 5, 1); ctx.fill();
      ctx.restore();
    }

    function drawPosterPlaceholder(ctx, x, y, w, h, r, theme) {
      ctx.save();
      roundRectPath(ctx, x, y, w, h, r);
      ctx.fillStyle = theme.surface2;
      ctx.fill();
      ctx.strokeStyle = "rgba(" + theme.ink + ",0.12)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.clip();
      drawFilmGlyph(ctx, x + w / 2, y + h * 0.42, Math.max(0.5, w / 190), "rgba(" + theme.ink + ",0.18)");
      ctx.restore();
    }

    // Film-strip mark, matching the site header and og-image.png.
    // Natural bounds 198x82, drawn centered on cx.
    function drawLogoStrip(ctx, cx, top, scale, theme) {
      ctx.save();
      ctx.translate(cx - (198 * scale) / 2, top);
      ctx.scale(scale, scale);
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = "center";

      var idle = function(fx, label) {
        roundRectPath(ctx, fx, 8, 62, 74, theme.frameRadius);
        ctx.strokeStyle = "rgba(" + theme.ink + ",0.22)";
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = "rgba(" + theme.ink + ",0.12)";
        roundRectPath(ctx, fx + 24, 13, 14, 4, 1); ctx.fill();
        roundRectPath(ctx, fx + 24, 73, 14, 4, 1); ctx.fill();
        ctx.font = "600 30px " + SERIF;
        ctx.fillStyle = theme.faint;
        ctx.fillText(label, fx + 31, 56);
      };
      idle(0, "3");
      idle(136, "2");

      ctx.save();
      ctx.translate(93, 45); ctx.scale(1.1, 1.1); ctx.translate(-93, -45);
      roundRectPath(ctx, 62, 0, 62, 82, theme.frameRadius);
      ctx.fillStyle = theme.surface;
      ctx.fill();
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.fillStyle = theme.accent;
      ctx.globalAlpha = 0.35;
      roundRectPath(ctx, 86, 5, 14, 4, 1); ctx.fill();
      roundRectPath(ctx, 86, 73, 14, 4, 1); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.font = "800 36px " + SERIF;
      ctx.fillText("1", 93, 54);
      ctx.restore();

      ctx.restore();
    }

    // A neighbour row: rank number, small poster, title, year - genre.
    function drawNeighborRow(ctx, L, y, entry, rank, img, theme) {
      var h = L.rowH;
      var pw = L.posterW;
      var px = L.pad + 96;
      ctx.save();
      ctx.globalAlpha = 0.72;

      ctx.textBaseline = "alphabetic";
      ctx.textAlign = "right";
      ctx.font = "italic 700 42px " + SERIF;
      ctx.fillStyle = "rgba(" + theme.ink + ",0.4)";
      ctx.fillText("#" + rank, L.pad + 78, y + h / 2 + 14);

      if (img) drawImageCover(ctx, img, px, y, pw, h, 6);
      else drawPosterPlaceholder(ctx, px, y, pw, h, 6, theme);

      var tx = px + pw + L.rowGap;
      var maxW = L.w - tx - L.pad;
      ctx.textAlign = "left";
      ctx.fillStyle = theme.text;
      var fitted = fitText(ctx, entry.title, maxW, 1, [36, 32, 28], "600", SANS);
      ctx.fillText(fitted.lines[0] || "", tx, y + h / 2 + 2);

      ctx.font = "400 26px " + SANS;
      ctx.fillStyle = theme.muted;
      var meta = [entry.year, entry.genre].filter(Boolean).join("  ·  ");
      ctx.fillText(truncateToWidth(ctx, meta, maxW), tx, y + h / 2 + 42);

      ctx.restore();
    }

    // Stand-in when the ranked title has no neighbour above/below it.
    function drawSentinelRow(ctx, L, y, label, theme) {
      var h = L.rowH;
      var cy = y + h / 2;
      ctx.save();
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      ctx.font = "700 26px " + SANS;
      ctx.fillStyle = "rgba(" + theme.ink + ",0.42)";
      var w = drawTracked(ctx, label, L.w / 2, cy, 4, "center");
      ctx.strokeStyle = "rgba(" + theme.ink + ",0.14)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(L.pad, cy); ctx.lineTo(L.w / 2 - w / 2 - 28, cy);
      ctx.moveTo(L.w / 2 + w / 2 + 28, cy); ctx.lineTo(L.w - L.pad, cy);
      ctx.stroke();
      ctx.restore();
    }

    /**
     * Renders the share card and returns the canvas.
     * opts: { movie, rank, total, score, isTV, above, below, displayName, format }
     */
    async function renderShareCard(opts) {
      var L = SHARE_LAYOUTS[opts.format] || SHARE_LAYOUTS.feed;
      var theme = opts.isTV ? SHARE_THEMES.tv : SHARE_THEMES.movie;
      var kind = opts.isTV ? "TV" : "movie";

      // Google serves subsetted woff2 with display=swap, so load() has to be
      // given the actual glyphs or fillText silently falls back to a system font.
      var glyphs = (opts.movie.title || "") + (opts.movie.genre || "") + (opts.displayName || "");
      var digits = "#0123456789./";
      try {
        await Promise.all([
          document.fonts.load('800 60px "Fraunces"', "Movirank1" + digits),
          document.fonts.load('700 56px "Fraunces"', glyphs + digits + "movirank.com"),
          document.fonts.load('600 36px "Fraunces"', "32"),
          document.fonts.load('italic 700 44px "Fraunces"', digits),
          document.fonts.load('italic 500 28px "Fraunces"', glyphs + SHARE_TAGLINE + SHARE_TAGLINE_TV + "My first ranked show movie TV ’s ranking · ranked" + digits),
          document.fonts.load('400 26px "Instrument Sans"', glyphs + digits + "·"),
          document.fonts.load('600 36px "Instrument Sans"', glyphs),
          document.fonts.load('700 26px "Instrument Sans"', "TOP BOTTOM OF MY LIST"),
        ]);
        await document.fonts.ready;
      } catch (e) { /* fall back to system fonts rather than block the card */ }

      var loads = [
        loadImageCORS(opts.movie.poster ? CARD_IMG + opts.movie.poster : null),
        loadImageCORS(opts.above && opts.above.poster ? CARD_IMG_NEIGHBOR + opts.above.poster : null),
        loadImageCORS(opts.below && opts.below.poster ? CARD_IMG_NEIGHBOR + opts.below.poster : null),
      ];
      var imgs = await Promise.all(loads);
      var heroImg = imgs[0], aboveImg = imgs[1], belowImg = imgs[2];

      var canvas = document.createElement("canvas");
      canvas.width = L.w;
      canvas.height = L.h;
      var ctx = canvas.getContext("2d");
      ctx.textBaseline = "alphabetic";

      // 1. paper
      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, L.w, L.h);

      // Blurred hero poster behind everything (Safari has no ctx.filter, so it gets
      // plain paper). A paper veil, heaviest at the top
      // and bottom, keeps the header, byline and footer legible over it.
      var canBlur = "filter" in ctx;
      if (heroImg && canBlur) {
        ctx.save();
        ctx.filter = "blur(60px) saturate(1.15)";
        ctx.globalAlpha = 0.8;
        drawImageCover(ctx, heroImg, -80, -80, L.w + 160, L.h + 160, 0);
        ctx.restore();
        ctx.filter = "none";
        var veil = ctx.createLinearGradient(0, 0, 0, L.h);
        veil.addColorStop(0, "rgba(" + theme.bgRGB + ",0.84)");
        veil.addColorStop(0.2, "rgba(" + theme.bgRGB + ",0.5)");
        veil.addColorStop(0.5, "rgba(" + theme.bgRGB + ",0.2)");
        veil.addColorStop(0.8, "rgba(" + theme.bgRGB + ",0.5)");
        veil.addColorStop(1, "rgba(" + theme.bgRGB + ",0.88)");
        ctx.fillStyle = veil;
        ctx.fillRect(0, 0, L.w, L.h);
      }

      // 2. header: film strip + wordmark
      drawLogoStrip(ctx, L.w / 2, L.logoY, L.logoScale, theme);
      ctx.font = "800 " + L.wordmarkSize + "px " + SERIF;
      ctx.fillStyle = theme.text;
      drawTracked(ctx, "Movirank", L.w / 2, L.wordmarkY, L.wordmarkTrack, "center");

      // byline
      var first = firstName(opts.displayName);
      var byline;
      if (opts.total <= 1) byline = "My first ranked " + (opts.isTV ? "TV show" : "movie");
      else byline = (first ? first + "\u2019s " : "My ") + kind + " ranking \u00b7 " + opts.total + " ranked";
      ctx.font = "italic 500 " + L.bylineSize + "px " + SERIF;
      ctx.fillStyle = theme.muted;
      ctx.textAlign = "center";
      ctx.fillText(truncateToWidth(ctx, byline, L.w - L.pad * 2), L.w / 2, L.bylineY);

      // 3. above / hero / below
      if (opts.above) drawNeighborRow(ctx, L, L.aboveY, opts.above, opts.rank - 1, aboveImg, theme);
      else drawSentinelRow(ctx, L, L.aboveY, "\u25B2  TOP OF MY LIST", theme);

      if (opts.below) drawNeighborRow(ctx, L, L.belowY, opts.below, opts.rank + 1, belowImg, theme);
      else drawSentinelRow(ctx, L, L.belowY, "\u25BC  BOTTOM OF MY LIST", theme);

      // hero poster
      ctx.save();
      ctx.shadowColor = theme.shadow;
      ctx.shadowBlur = 50;
      ctx.shadowOffsetY = 22;
      roundRectPath(ctx, L.heroX, L.heroY, L.heroW, L.heroH, 14);
      ctx.fillStyle = theme.surface;
      ctx.fill();
      ctx.restore();

      if (heroImg) drawImageCover(ctx, heroImg, L.heroX, L.heroY, L.heroW, L.heroH, 14);
      else drawPosterPlaceholder(ctx, L.heroX, L.heroY, L.heroW, L.heroH, 14, theme);

      // Measured up front: the pill overlaps the poster's bottom-right, so the
      // "year · genre" line underneath has to know how much room is left.
      var scoreColor = shareScoreColor(opts.score, theme);
      var scoreLabel = opts.score.toFixed(1);
      var sufSize = Math.round(L.scoreSize * 0.36);
      ctx.font = "700 " + L.scoreSize + "px " + SERIF;
      var scoreW = ctx.measureText(scoreLabel).width;
      ctx.font = "600 " + sufSize + "px " + SERIF;
      var sufW = ctx.measureText("/10").width;
      var pillPad = Math.round(L.scoreSize * 0.40);
      var pillW = scoreW + 8 + sufW + pillPad * 2;
      var pillH = L.scorePillH;

      // title scrim baked onto the poster keeps the above/hero/below sandwich tight
      ctx.save();
      roundRectPath(ctx, L.heroX, L.heroY, L.heroW, L.heroH, 14);
      ctx.clip();
      var scrimTop = L.heroY + L.heroH - 300;
      var scrim = ctx.createLinearGradient(0, scrimTop, 0, L.heroY + L.heroH);
      scrim.addColorStop(0, "rgba(" + theme.ink + ",0)");
      scrim.addColorStop(0.55, "rgba(" + theme.ink + ",0.72)");
      scrim.addColorStop(1, "rgba(" + theme.ink + ",0.94)");
      ctx.fillStyle = scrim;
      ctx.fillRect(L.heroX, scrimTop, L.heroW, 300);

      var tx = L.heroX + 28;
      var tMaxW = L.heroW - 56;
      var metaBaseline = L.heroY + L.heroH - 40;
      ctx.textAlign = "left";
      ctx.font = "400 26px " + SANS;
      ctx.fillStyle = "rgba(255,251,243,0.78)";
      var meta = [opts.movie.year, opts.movie.genre].filter(Boolean).join("  ·  ");
      var metaMaxW = Math.max(150, L.heroW - pillW - 18);
      ctx.fillText(truncateToWidth(ctx, meta, metaMaxW), tx, metaBaseline);

      var fitted = fitText(ctx, opts.movie.title, tMaxW, 2, L.heroTitleSizes, "700", SERIF);
      ctx.fillStyle = "#FFFBF3";
      var lh = fitted.size * 1.12;
      var titleBottom = metaBaseline - 46;
      for (var li = 0; li < fitted.lines.length; li++) {
        var yy = titleBottom - (fitted.lines.length - 1 - li) * lh;
        ctx.fillText(fitted.lines[li], tx, yy);
      }
      ctx.restore();

      // accent ring with a paper gap, like the picked poster in a matchup
      ctx.save();
      roundRectPath(ctx, L.heroX - 8, L.heroY - 8, L.heroW + 16, L.heroH + 16, 21);
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();

      // rank badge, overlapping the hero's top-left corner
      ctx.save();
      ctx.font = "italic 700 " + L.rankSize + "px " + SERIF;
      var rankLabel = "#" + opts.rank;
      var badgeW = Math.max(92, ctx.measureText(rankLabel).width + 42);
      var badgeH = L.rankBadgeH;
      var badgeX = L.heroX - 24;
      var badgeY = L.heroY - 28;
      ctx.shadowColor = theme.shadow;
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
      roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 16);
      ctx.fillStyle = theme.accent;
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.fillStyle = "#FFFBF3";
      ctx.textAlign = "center";
      ctx.fillText(rankLabel, badgeX + badgeW / 2, badgeY + badgeH / 2 + Math.round(L.rankSize * 0.34));
      ctx.restore();

      // Score pill, overlapping the hero's bottom-right corner. This is the
      // headline number — deliberately larger than the rank badge, and suffixed
      // "/10" so a viewer reads it as a rating rather than another position.
      ctx.save();
      var pillX = L.heroX + L.heroW + 26 - pillW;
      var pillY = L.heroY + L.heroH - pillH / 2 - 10;
      ctx.shadowColor = theme.shadow;
      ctx.shadowBlur = 30;
      ctx.shadowOffsetY = 10;
      roundRectPath(ctx, pillX, pillY, pillW, pillH, pillH / 2);
      ctx.fillStyle = theme.surface;
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = "rgba(" + theme.ink + ",0.14)";
      ctx.lineWidth = 2;
      ctx.stroke();

      var baseline = pillY + pillH / 2 + Math.round(L.scoreSize * 0.34);
      ctx.textAlign = "left";
      ctx.font = "700 " + L.scoreSize + "px " + SERIF;
      ctx.fillStyle = scoreColor;
      ctx.fillText(scoreLabel, pillX + pillPad, baseline);
      ctx.font = "600 " + sufSize + "px " + SERIF;
      ctx.fillStyle = theme.muted;
      ctx.fillText("/10", pillX + pillPad + scoreW + 8, baseline);
      ctx.restore();

      // 4. footer branding — the whole reason the card exists
      ctx.save();
      ctx.textAlign = "center";
      ctx.font = "700 " + L.footerSize + "px " + SERIF;
      ctx.fillStyle = theme.accent;
      ctx.fillText("movirank.com", L.w / 2, L.footerY);
      ctx.font = "italic 500 " + L.taglineSize + "px " + SERIF;
      ctx.fillStyle = theme.muted;
      ctx.fillText(opts.isTV ? SHARE_TAGLINE_TV : SHARE_TAGLINE, L.w / 2, L.footerY + L.taglineGap);
      ctx.restore();

      return canvas;
    }

    // ─── Letterboxd Import ──────────────────────────────────────
    // What opens a ZIP, fetched the first time one is chosen. Named by its version, so a
    // browser holding an older copy loads a new one.
    let zipOpener = null;
    function loadJSZip() {
      if (!zipOpener) zipOpener = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "/jszip.js?v=3.10.1";
        script.onload = () => window.JSZip ? resolve(window.JSZip) : script.onerror();
        script.onerror = () => { script.remove(); zipOpener = null; reject(new Error("Fetching jszip.js failed")); };
        document.head.appendChild(script);
      });
      return zipOpener;
    }

    // The rated movies in a Letterboxd export (the ZIP, or ratings.csv), best first.
    // Throws an Error whose message is shown.
    async function extractLetterboxdRatings(file) {
      let bytes;
      try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { throw new Error("That file couldn’t be read."); }
      let text;
      // By what's in it, not its name: a ZIP starts with "PK".
      if (bytes[0] === 0x50 && bytes[1] === 0x4B) {
        let JSZip, zip, name;
        try { JSZip = await loadJSZip(); } catch (e) {
          console.error(e);
          throw new Error("Couldn’t open the ZIP file. Check your connection and try again.");
        }
        try { zip = await JSZip.loadAsync(bytes); } catch (e) {
          console.error("Couldn't open the ZIP file:", e);
          throw new Error("This ZIP file is damaged.");
        }
        name = ratingsFileName(Object.keys(zip.files));
        if (!name) throw new Error("This ZIP file has no ratings.csv. Is it Letterboxd’s export?");
        try { text = await zip.files[name].async("string"); } catch { throw new Error("This ZIP file is damaged."); }
      } else {
        text = new TextDecoder().decode(bytes);
      }
      let entries;
      try { entries = parseLetterboxdRatings(text); } catch (e) {
        throw new Error(e.message === "CSV file is empty" ? "There are no ratings in this file." : "This doesn’t look like Letterboxd’s ratings.");
      }
      if (!entries.length) throw new Error("There are no rated movies in this file.");
      return entries;
    }

    // Asks again after a moment if TMDB is busy or the connection drops, then throws.
    async function searchTMDBFor(title, when) {
      const url = `${TMDB_SEARCH_URL}?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(title)}&include_adult=false&language=en-US&page=1${Object.entries(when).map(([field, year]) => `&${field}=${encodeURIComponent(year)}`).join("")}`;
      for (let attempt = 0; ; attempt++) {
        try {
          const resp = await fetch(url);
          if (resp.ok) return (await resp.json()).results || [];
          // A name TMDB won't search for isn't a lost connection.
          if ([400, 404, 422].includes(resp.status)) return [];
          throw new Error("TMDB answered " + resp.status);
        } catch (e) {
          if (attempt === 2) throw e;
          await new Promise(r => setTimeout(r, 700 * 2 ** attempt));
        }
      }
    }

    // TMDB's film with this name and year. Null if it has none. Throws if TMDB can't be
    // reached.
    async function lookupTMDB(title, year) {
      const m = await findFilm(title, year, searchTMDBFor);
      if (!m) return null;
      const baseGenre = m.genre_ids && m.genre_ids.length ? (GENRE_MAP[m.genre_ids[0]] || "Drama") : "Drama";
      return { id: m.id, title: m.title, year: m.release_date ? m.release_date.slice(0, 4) : "", genre: baseGenre, poster: m.poster_path || null, rating: m.vote_average || null };
    }

    // ─── Firestore Helpers ──────────────────────────────────────
    async function writeActivityEvent(event) {
      if (!db) return;
      try {
        await db.collection("activity").add(event);
        _lastActivityWrite = Date.now();
      } catch (e) {
        console.error("Failed to write activity:", e);
      }
    }

    var _lastActivityWrite = 0;

    const social = db && createSocial({ db, firebase });
    // This account's card, once it has one. Saves keep it up to date.
    let myCard = null;

    const cloud = db && createCloud({
      db, firebase,
      documents: PRACTICE ? "http://127.0.0.1:8085/v1/projects/demo-movi/databases/(default)/documents"
        : `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents`,
      token: async uid => {
        const user = auth.currentUser;
        if (!user || user.uid !== uid) throw new Error("Signed out");
        return user.getIdToken();
      },
      hasCard: uid => !!myCard && myCard.uid === uid,
      onCard: card => social.cardSaved(card),
      // Another device's changes may have moved the ranks on reviews.
      onElsewhere: () => social.reviewsChanged(),
      identity: () => ({
        displayName: (myCard && myCard.displayName) || (auth.currentUser && auth.currentUser.displayName) || "Anonymous",
        photoURL: (auth.currentUser && auth.currentUser.photoURL) || null,
      }),
    });

    // The highest milestone posted from this browser, by account.
    function postedMilestones() {
      try { return JSON.parse(browserStore.get("movi-milestones")) || {}; } catch (e) { return {}; }
    }

    // Announces what the user just did on this device (see edits in sync.mjs).
    function writeActivity(user, { edits, library, created }) {
      if (!user) return;
      const posted = postedMilestones(), total = library.movies ? library.movies.length : 0;
      const milestone = created ? null : milestoneReached(total - edits.added.movies.length, total, posted[user.uid]);
      // At most one post every 30 seconds, except a milestone: it only comes once.
      if (!milestone && Date.now() - _lastActivityWrite < 30000) return;
      const event = fields => writeActivityEvent({
        uid: user.uid,
        displayName: (myCard && myCard.displayName) || user.displayName || "Anonymous",
        photoURL: user.photoURL || null,
        visibility: library.isPrivate ? "followers" : "public",
        timestamp: firebase.firestore.FieldValue.serverTimestamp(),
        movie: null, rank: null, count: null,
        ...fields,
      });
      const ranked = (list, ids, extra) => {
        const index = list.findIndex(m => ids.includes(String(m.id)));
        if (index === -1) return false;
        const m = list[index];
        event({ type: "ranked", movie: { id: m.id, title: m.title, poster: m.poster || null }, rank: index + 1, ...extra });
        return true;
      };

      // Priority: joined > milestone > top10 > ranked (check both movies and TV)
      if (created) { event({ type: "joined" }); return; }
      if (milestone) {
        browserStore.set("movi-milestones", JSON.stringify({ ...posted, [user.uid]: milestone }));
        event({ type: "milestone", count: milestone });
        return;
      }
      if (edits.top10.movies) { event({ type: "top10" }); return; }
      if (ranked(library.movies, edits.added.movies)) return;
      if (ranked(library.tvShows, edits.added.tvShows, { isTV: true })) return;
      if (edits.top10.tvShows) event({ type: "top10", isTV: true });
    }

    // These throw when they fail, for whoever asked to say so.
    async function adminSaveProfile(uid, movies, tvShows, before) {
      const toSave = m => ({ id: m.id, title: m.title, year: m.year, genre: m.genre, poster: m.poster, rating: m.rating || null });
      // Say which titles were taken off, or the owner's devices will take
      // them for lost and put them back.
      const gone = (was, now) => {
        const kept = new Set(now.map(m => m.id));
        return (was || []).filter(m => !kept.has(m.id)).map(m => String(m.id));
      };
      const { increment, arrayUnion, serverTimestamp } = firebase.firestore.FieldValue;
      const fields = {
        movies: movies.map(toSave),
        movieCount: movies.length,
        tvShows: tvShows.map(toSave),
        tvShowCount: tvShows.length,
        rev: increment(1),
        updatedAt: serverTimestamp(),
      };
      const goneMovies = gone(before.movies, movies), goneShows = gone(before.tvShows, tvShows);
      if (goneMovies.length) fields["removed.movies"] = arrayUnion(...goneMovies);
      if (goneShows.length) fields["removed.tvShows"] = arrayUnion(...goneShows);
      const ref = db.collection("profiles").doc(uid);
      await db.runTransaction(async tx => {
        const now = await tx.get(ref);
        // Saving over lists that changed since would lose what was added to them.
        if (!now.exists || (now.data().rev || 0) !== (before.rev || 0)) throw Object.assign(new Error("changed"), { code: "changed" });
        tx.update(ref, fields);
      });
    }

    const removePerson = uid => removeAccount(createEraser({ db, firebase, uid, byAdmin: true }));

    // Admin only: the rules let nobody else list every profile.
    async function loadAllProfiles() {
      const snap = await db.collection("profiles").orderBy("updatedAt", "desc").limit(200).get({ source: "server" });
      return snap.docs.map(d => ({ uid: d.id, ...d.data() }));
    }

    // ─── Lists to choose from ───────────────────────────────────
    const POPULAR_MOVIE_IDS = [278,155,13,550,27205,603,680,329,597,98,862,8587,12,105,76341,157336,872585,361743,545611,496243,475557,346698,693134,533535,402431,299534,299536,24428,1726,118340,284054,293660,263115,324857,634649,414906,109445,277834,354912,301528,10681,585,38,37799,106646,562,949,807,274,769,500,115,578,694,348,679,62,85,10193,14160,9806,2062,244786,1124,77,6977,24,73,7345,210577,335984,78,37165,68718,16869,424,424694,332562,419430,530915,374720,313369];
    const POPULAR_TV_IDS = [1396,1399,66732,1418,60735,456,1402,1668,63174,71446,82856,76479,1100,95557,84958,2316,94997,93405,60574,62560,87108,85552,100088,114472,71712,44217,1405,63926,31917,67744,69478,32726,4614,1434,2190,1622,246,84773,1395,1104,2382,72879,61889,96677,2734,61175,4607,68507,75006,71789];

    // Kept while the page is open, so going between tabs, or between movies and TV
    // shows, brings the lists back at once.
    const browseLists = {};
    function browseFor(isTV) {
      const key = isTV ? "tv" : "movie";
      if (!browseLists[key]) {
        const place = "movi-browse-" + key;
        browseLists[key] = createBrowse({
          isTV, today: () => dayOf(new Date()),
          catalog: isTV ? TV_DB : MOVIE_DB, popular: isTV ? POPULAR_TV_IDS : POPULAR_MOVIE_IDS,
          // Titles without a poster are left out of these lists, but not out of a search.
          fetchPage: (path, query, page) => askTMDB(path, { ...query, page })
            .then(data => ({ movies: titlesFrom(data.results, isTV).filter(m => m.poster), totalPages: data.total_pages || 1 })),
          saved: {
            get() { try { return JSON.parse(sessionStorage.getItem(place)); } catch (e) { return null; } },
            set(value) { try { sessionStorage.setItem(place, JSON.stringify(value)); } catch (e) { /* full, or not allowed */ } },
          },
        });
      }
      return browseLists[key];
    }

    // " · NYT #12" after a row's year/genre line when the title is on the list
    function NytTag({ id, isTV }) {
      var rank = nytRankFor(id, isTV);
      if (!rank) return null;
      return (
        <>
          {" \u00b7 "}
          <span className="nyt-tag" title={"#" + rank + " on NYT’s " + NYT_LIST_INFO[isTV ? "tv" : "movie"].name}>NYT #{rank}</span>
        </>
      );
    }

    function NytProgress({ list, rankedIds, watchlistIds, isTV }) {
      var seen = 0, want = 0;
      list.forEach(function(m) {
        if (rankedIds.has(m.id)) seen++;
        else if (watchlistIds && watchlistIds.has(m.id)) want++;
      });
      var info = NYT_LIST_INFO[isTV ? "tv" : "movie"];
      return (
        <div className="nyt-progress">
          <div className="nyt-progress-text">
            <span><strong>{seen}</strong> of {list.length} ranked{want > 0 ? " \u00b7 " + want + " on your watchlist" : ""}</span>
            <a className="nyt-source" href={info.url} target="_blank" rel="noopener noreferrer">NYT list &#x2197;</a>
          </div>
          <div className="nyt-progress-bar" role="progressbar" aria-label={"Ranked from NYT’s " + info.name}
            aria-valuemin="0" aria-valuemax={list.length} aria-valuenow={seen}>
            <div className="nyt-progress-fill" style={{ width: (list.length ? seen / list.length * 100 : 0) + "%" }} />
          </div>
        </div>
      );
    }

    function Recommendations({ onSelect, onOpen, rankedIds, watchlistIds, rankedList, isTV }) {
      const browse = browseFor(isTV);
      React.useSyncExternalStore(browse.subscribe, () => browse.version);
      const [expandedKey, setExpandedKey] = useState(null);
      // How many cards each row shows: a few at first, more as it scrolls.
      const ROW_STEP = 20;
      const [rowLimits, setRowLimits] = useState({});
      const limitOf = key => rowLimits[key] || ROW_STEP;
      const gridRef = useRef(null);

      useEffect(() => { browse.load(rankedList); }, [browse, favorites(rankedList).join()]);

      // Ranking a title takes it out of the lists, but not out of NYT's, where it counts.
      const nytList = isTV ? NYT_TV : NYT_MOVIES;
      const nyt = nytList.length ? [{ key: "nyt", title: isTV ? "NYT’s 100 Best TV Shows" : "NYT’s 100 Best Movies", movies: nytList, nyt: true }] : [];
      const rows = nyt.concat(browse.lists
        .filter(list => list.key !== "forYou" || rankedList.length >= ENOUGH_TO_SUGGEST)
        .map(list => {
          const shelf = browse.shelves[list.key];
          return { key: list.key, title: list.title, movies: shelf ? shelf.movies.filter(m => !rankedIds.has(m.id)) : null,
            hasMore: !!shelf && !!shelf.nextPage, isLoading: browse.isGettingMore(list.key) };
        })
        .filter(row => !row.movies || row.movies.length || row.hasMore));
      const expanded = expandedKey && rows.find(row => row.key === expandedKey && row.movies) || null;
      const dialog = useDialog(!!expanded, () => setExpandedKey(null), expanded && expanded.title);
      const loadMore = key => browse.loadMore(key, rankedIds);

      // A tall window can show everything there is without scrolling, so nothing would ask
      // for more.
      const shown = expanded ? expanded.movies.length : 0;
      useEffect(() => {
        const grid = gridRef.current;
        if (expandedKey && grid && grid.scrollHeight <= grid.clientHeight + 300) loadMore(expandedKey);
      }, [expandedKey, shown]);

      function card(m, row) {
        const isRanked = rankedIds.has(m.id), isWaiting = watchlistIds.has(m.id);
        const nytRank = row.nyt ? nytRankFor(m.id, isTV) : null;
        return (
          <button key={m.id} type="button" className={"rec-card" + (isRanked ? " ranked" : "")}
            aria-label={`${isRanked ? "" : "Rank "}${m.title}${m.year ? ", " + m.year : ""}${isRanked ? ", ranked" : isWaiting ? ", on your watchlist" : ""}`}
            onClick={() => { setExpandedKey(null); if (isRanked) onOpen(m); else onSelect(m); }}>
            {nytRank && <span className="rec-card-nyt-rank">{nytRank}</span>}
            {isRanked && <span className="rec-card-badge">Ranked</span>}
            {isWaiting && !isRanked && <span className="rec-card-badge">&#x2605;</span>}
            <Poster poster={m.poster} title={m.title}
              style={{ width: "100%", height: "auto", aspectRatio: "2/3", borderRadius: 8 }} />
            <span className="rec-card-title">{m.title}</span>
            <span className="rec-card-year">{m.year}</span>
          </button>
        );
      }

      function scrolledRow(e, row) {
        const el = e.currentTarget;
        if (el.scrollLeft + el.clientWidth < el.scrollWidth - 300) return;
        if (limitOf(row.key) < row.movies.length) setRowLimits(prev => ({ ...prev, [row.key]: limitOf(row.key) + ROW_STEP }));
        else loadMore(row.key);
      }

      return (
        <div className="recs-section">
          {browse.offline && (
            <p className="recs-offline" role="status">
              Couldn’t reach TMDB, so these are titles saved on Movirank. <button type="button" onClick={() => browse.load(rankedList, true)}>Try again</button>
            </p>
          )}
          {rows.map(row => (
            <section key={row.key} className="recs-category" aria-label={row.title}>
              <h2 className="recs-category-heading">
                <button type="button" className="recs-category-title" disabled={!row.movies} onClick={() => { setExpandedKey(row.key); }}>
                  {row.title} <span className="expand-hint">See all &rsaquo;</span>
                </button>
              </h2>
              {row.nyt && <NytProgress list={row.movies} rankedIds={rankedIds} watchlistIds={watchlistIds} isTV={isTV} />}
              <div className="recs-row" aria-busy={!row.movies} onScroll={row.movies ? e => scrolledRow(e, row) : undefined}>
                {row.movies ? row.movies.slice(0, limitOf(row.key)).map(m => card(m, row))
                  : Array.from({ length: 8 }, (_, i) => <div key={i} className="rec-card rec-card-loading" aria-hidden="true"><div className="poster-placeholder" /></div>)}
                {row.isLoading && <div className="recs-row-loader"><div className="recs-spinner"></div></div>}
              </div>
            </section>
          ))}

          {expanded && (
            <div className="expanded-cat-overlay" {...dialog.backdrop}>
              <div className="expanded-cat-modal" {...dialog.box}>
                <div className="expanded-cat-header">
                  <h2>{expanded.title}</h2>
                  <button type="button" className="expanded-cat-close" aria-label="Close" onClick={() => setExpandedKey(null)}>&times;</button>
                </div>
                {expanded.nyt && (
                  <div className="expanded-cat-sub">
                    <NytProgress list={expanded.movies} rankedIds={rankedIds} watchlistIds={watchlistIds} isTV={isTV} />
                  </div>
                )}
                <div className="expanded-cat-grid" ref={gridRef} onScroll={e => {
                  const el = e.currentTarget;
                  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 300) loadMore(expanded.key);
                }}>
                  {expanded.movies.map(m => card(m, expanded))}
                  {expanded.isLoading && <div className="expanded-cat-loader"><div className="recs-spinner"></div></div>}
                  {!expanded.isLoading && !expanded.hasMore && <div className="expanded-cat-end">That’s all.</div>}
                </div>
              </div>
            </div>
          )}
        </div>
      );
    }

    // ─── Search Bar ─────────────────────────────────────────────
    // The titles Movirank carries at once, then any others TMDB has. Finds a title to
    // rank, or, with `forWatchlist`, one to add to the watchlist.
    function SearchBar({ onSelect, onBookmark, onRerank, rankedIds, watchlistIds, isTV, forWatchlist }) {
      const [query, setQuery] = useState("");
      const [open, setOpen] = useState(false);
      // TMDB's answer, and what was asked.
      const [online, setOnline] = useState({ query: "", titles: [], failed: false });
      const containerRef = useRef(null);
      const noun = isTV ? "TV show" : "movie";
      const text = query.trim();

      const own = useMemo(() => searchTitles(text, isTV ? TV_DB : MOVIE_DB), [text, isTV]);

      // Waits for a pause in typing. An answer to an earlier search is dropped.
      useEffect(() => {
        if (!text) return;
        let live = true;
        const timer = setTimeout(() => {
          searchTMDB(text, isTV).then(titles => ({ titles, failed: false }), e => {
            console.error("TMDB search error:", e);
            return { titles: [], failed: true };
          }).then(answer => { if (live) setOnline({ query: text, ...answer }); });
        }, 350);
        return () => { live = false; clearTimeout(timer); };
      }, [text, isTV]);

      const mine = ownTitle(text);
      const answered = !!text && online.query === text;
      const results = useMemo(() => mixed([own.concat(answered ? online.titles : [])]), [own, answered, online]);

      useEffect(() => {
        function handleClick(e) {
          if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false);
        }
        document.addEventListener("mousedown", handleClick);
        return () => document.removeEventListener("mousedown", handleClick);
      }, []);

      function choose(movie) {
        setQuery(""); setOpen(false);
        if (!forWatchlist && rankedIds.has(movie.id)) onRerank(movie);
        else onSelect(movie);
      }

      const label = forWatchlist ? `Search for a ${noun} to add` : `Search for a ${noun} to rank`;
      return (
        <div className="search-section" ref={containerRef}
          onKeyDown={e => { if (e.key === "Escape") setOpen(false); }}
          onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
          <input className="search-input" type="text" placeholder={label} aria-label={label} autoComplete="off"
            value={query} onChange={e => { setQuery(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)} />
          {open && text && (
            <div className="search-results">
              {results.map(m => {
                const isRanked = rankedIds.has(m.id), isWaiting = watchlistIds.has(m.id);
                const isDone = forWatchlist && (isRanked || isWaiting);
                const state = forWatchlist ? (isRanked ? "Ranked" : isWaiting ? "Added" : null) : isRanked ? "Re-rank" : null;
                return (
                  <div key={m.id} className={"search-item" + (isDone ? " done" : "")}>
                    <button type="button" className="search-item-pick" disabled={isDone} onClick={() => choose(m)}>
                      <Poster small poster={m.poster} title={m.title} className="search-item-poster" />
                      <span className="search-item-info">
                        <span className="search-item-title">{m.title}</span>
                        <span className="search-item-year">{[m.year, m.genre].filter(Boolean).join(" · ")}</span>
                      </span>
                      {state && <span className={"search-item-dupe" + (isDone ? "" : " rerank")}>{state}</span>}
                    </button>
                    {onBookmark && !isRanked && (
                      <button type="button" className={`bookmark-btn ${isWaiting ? "bookmarked" : ""}`} disabled={isWaiting}
                        onClick={() => onBookmark(m)} title={isWaiting ? "On your watchlist" : "Add to watchlist"}
                        aria-label={isWaiting ? `${m.title} is on your watchlist` : `Add ${m.title} to watchlist`}>
                        {isWaiting ? "\u2605" : "\u2606"}
                      </button>
                    )}
                  </div>
                );
              })}
              {!answered && <div className="search-note" role="status">Searching TMDB…</div>}
              {answered && online.failed && <div className="search-note" role="status">Couldn’t search TMDB. Check your connection and try again.</div>}
              {answered && !online.failed && !results.length && <div className="search-note" role="status">Nothing called “{text}” on TMDB.</div>}
              {/* For what TMDB doesn't have, so not until it has answered. */}
              {answered && (
                <button type="button" className="search-add-custom" onClick={() => choose({ id: "custom_" + Date.now(), title: mine, year: "", genre: "", poster: null })}>
                  <span className="search-add-icon">+</span>
                  <span>Add “{mine}” as your own {noun}</span>
                </button>
              )}
            </div>
          )}
        </div>
      );
    }

    // ─── A question before something that matters ────────────────
    // `no` and `onRefuse`: for when saying no is an answer of its own, not just closing it.
    function ConfirmBox({ title, children, yes, no = "Cancel", onYes, onNo, onRefuse = onNo }) {
      const box = usePopup(onNo);
      return (
        <div className="confirm-overlay">
          <div className="confirm-box" ref={box} tabIndex={-1} role="alertdialog" aria-modal="true" aria-label={title}>
            <h3>{title}</h3>
            {children && <p>{children}</p>}
            <div className="confirm-btns">
              <button className="confirm-yes" onClick={onYes}>{yes}</button>
              <button className="confirm-no" onClick={onRefuse}>{no}</button>
            </div>
          </div>
        </div>
      );
    }

    // ─── Comparison View ────────────────────────────────────────
    function ComparisonCard({ movie, onClick, score, state }) {
      return (
        <button type="button" className={"comparison-card" + (state ? " is-" + state : "")} onClick={onClick} aria-label={`I prefer ${withYear(movie)}`}>
          <Poster poster={movie.poster} title={movie.title} size="lg" />
          <span className="comparison-card-info">
            <span className="comparison-card-title">{movie.title}</span>
            <span className="comparison-card-year">
              {[movie.year, movie.genre].filter(Boolean).join(" \u00b7 ")}
              {score !== undefined && (
                <span className={`score-badge ${scoreClass(score)}`} style={{marginLeft: 8, fontSize: "0.7rem", padding: "2px 6px"}}>
                  {score.toFixed(1)}
                </span>
              )}
            </span>
            <span className="comparison-label">I prefer this</span>
          </span>
        </button>
      );
    }

    // onWatchlist is null for a title that is ranked or on the watchlist already.
    function ComparisonView({ session, ...rest }) {
      if (!session || session.done) return null;
      return <Matchup session={session} {...rest} />;
    }

    // onQuick changes between quick and careful placing, before the first answer.
    // `among` ({ at, of }) is for titles being ranked among themselves only: it counts the
    // titles, and their scores mean nothing yet.
    // onBack is null when there is no answer to take back.
    function Matchup({ session, onChoice, onBack, onCancel, onWatchlist, onQuick, among }) {
      const { newMovie, compareMovie, step, maxSteps } = session;
      // The choice on show, before it counts.
      const [picked, setPicked] = useState(null);
      const settling = useRef(null);
      const choice = useRef(onChoice);
      choice.current = onChoice;
      function settle() { clearTimeout(settling.current); settling.current = null; }
      // The second tap of a double tap on what opened this lands on whatever is under it.
      const openedAt = useRef(Date.now());
      const isMeant = () => Date.now() - openedAt.current > 500;
      useEffect(() => settle, [step, newMovie.id]);
      const box = usePopup(() => { settle(); onCancel(); });

      function choose(preferNew) {
        if (settling.current || !isMeant()) return;
        setPicked({ step, title: newMovie.id, preferNew });
        // The next poster, while this choice is on show.
        const next = recordChoice(session, preferNew);
        if (!next.done && next.compareMovie.poster) new Image().src = TMDB_IMG_LG + next.compareMovie.poster;
        settling.current = setTimeout(() => { settling.current = null; choice.current(preferNew); }, 200);
      }
      // An answer still on show hasn't counted yet, so Back takes just that one.
      function goBack() {
        const waiting = !!settling.current;
        settle();
        setPicked(null);
        if (waiting) return;
        // The button goes with the first answer, and the focus would go with it.
        if (step <= 1) box.current.focus({ preventScroll: true });
        onBack();
      }
      const stateOf = isNew => !picked || picked.step !== step || picked.title !== newMovie.id ? null : picked.preferNew === isNew ? "winning" : "losing";

      let compareScore;
      if (session.phase === 1) {
        const globalMid = globalIndexOf(session.list, session.genreList[session.mid]);
        compareScore = globalMid >= 0 ? getScore(globalMid, session.list.length) : undefined;
      } else {
        compareScore = getScore(session.mid, session.list.length);
      }

      const total = Math.max(maxSteps, 1), current = Math.min(step + 1, total);
      return (
        <div className="comparison-overlay">
          <div className="comparison-box" ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Which do you prefer?">
            <div className="comparison-title">Which do you <em>prefer?</em></div>
            {!among && <div className="comparison-strip" aria-hidden="true">
              {Array.from({ length: total }, (_, i) => (
                <span key={i} className={"comparison-strip-cell" + (i < step ? " filled" : "") + (i === current - 1 ? " current" : "")} />
              ))}
            </div>}
            <div className="comparison-strip-text" role="status">
              <span aria-hidden="true">{among ? `Title ${among.at} of ${among.of}` : `${current} of ${total}`}</span>
              <span className="visually-hidden">{among ? `Title ${among.at} of ${among.of}` : `Matchup ${current} of ${total}`}: {newMovie.title} or {compareMovie.title}</span>
            </div>
            <div className="comparison-cards">
              <ComparisonCard movie={newMovie} onClick={() => choose(true)} state={stateOf(true)} />
              <ComparisonCard movie={compareMovie} onClick={() => choose(false)} score={among ? undefined : compareScore} state={stateOf(false)} />
            </div>
            <div className="comparison-others">
              {onBack && (
                <button className="comparison-cancel" onClick={goBack} aria-label="Back to the matchup before"><span aria-hidden="true">&#x2190; </span>Back</button>
              )}
              {onWatchlist && (
                <button className="comparison-cancel" onClick={() => { if (!isMeant()) return; settle(); onWatchlist(); }} style={{borderColor:"var(--gold)",color:"var(--gold)"}}>
                  <span aria-hidden="true">&#x2606; </span>Add to watchlist
                </button>
              )}
              <button className="comparison-cancel" onClick={() => choose(Math.random() < 0.5)} style={{borderColor:"var(--accent)",color:"var(--accent-text)"}}>
                <span aria-hidden="true">&#x1F3B2; </span>Can’t decide
              </button>
              <button className="comparison-cancel" onClick={() => { settle(); onCancel(); }}>Cancel</button>
            </div>
            {onQuick && step === 0 && canBeQuick(session.list) && (
              <div className="comparison-pace" role="group" aria-label="How many matchups">
                {[[true, "Quick", `${QUICK_MATCHUPS} matchups, rough spot`], [false, "Careful", `Up to ${createSession(newMovie, session.list).maxSteps}, exact spot`]].map(([quick, name, what]) => (
                  <button key={name} type="button" aria-pressed={!!session.quick === quick} onClick={() => { settle(); setPicked(null); onQuick(quick); }}>
                    <b>{name}</b> <small>{what}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }

    // ─── Does this look right? ──────────────────────────────────
    // A question or two a day about places in the ranking. `onSwap` moves a title to just
    // above another; `onPlace` ranks one with a rough spot again.
    function PlaceCheck({ list, isTV, rough, onSwap, onPlace }) {
      const name = isTV ? "tvShows" : "movies";
      const [all, setAll] = useState(() => readChecks(browserStore.get("movi-checks")));
      const checks = all[name], today = dayOf(new Date());
      const [check, setCheck] = useState(null);
      const [answer, setAnswer] = useState(null); // { text, undo }
      const box = useRef(null);
      const left = checksLeft(checks, today);
      const current = check && stillFits(check, list, rough) ? check : null;
      useEffect(() => {
        if (!answer && !current) setCheck(left ? nextCheck(list, checks.asked, rough) : null);
      }, [list, rough, answer, current, left]);
      function note(question) {
        const next = { ...all, [name]: afterCheck(checks, today, question) };
        setAll(next);
        setCheck(null);
        browserStore.set("movi-checks", JSON.stringify(next));
      }
      const say = said => { setAnswer(said); if (box.current) box.current.focus({ preventScroll: true }); };
      if (!answer && !current) return null;
      const place = current && !current.rough ? list.findIndex(m => m.id === current.above.id) + 1 : 0;
      function prefer(wantsBelow) {
        const { question, above, below } = current;
        note(question);
        if (wantsBelow) onSwap(below.id, above.id);
        say(wantsBelow ? { text: `${below.title} is now #${place}, just above ${above.title}.`, undo: () => onSwap(above.id, below.id) }
          : { text: `${above.title} stays at #${place}, just above ${below.title}.` });
      }
      const choice = (title, wantsBelow) => (
        <button type="button" className="check-choice" aria-label={`I prefer ${withYear(title)}`} onClick={() => prefer(wantsBelow)}>
          <Poster small poster={title.poster} title={title.title} className={title.poster ? "ranked-poster" : "ranked-poster-ph poster-placeholder"} />
          <span><b>{title.title}</b><small>{[title.year, `#${wantsBelow ? place + 1 : place}`].filter(Boolean).join(" \u00b7 ")}</small></span>
        </button>
      );
      return (
        <section className="place-check" ref={box} tabIndex={-1} aria-label="Does this look right?">
          <h3>Does this look right?</h3>
          {answer ? <>
            <p role="status">{answer.text}</p>
            <div className="check-btns">
              {answer.undo && <button className="share-btn" onClick={() => { answer.undo(); setAnswer({ text: "Put back as it was." }); }}>Undo</button>}
              {left > 0 && <button className="share-btn" onClick={() => setAnswer(null)}>One more</button>}
              <button className="share-btn" onClick={() => { setAnswer(null); note(null); }}>Done</button>
            </div>
          </> : current.rough ? <>
            <p>{current.rough.title} was placed quickly, at about #{list.findIndex(m => m.id === current.rough.id) + 1}. A few more matchups find its exact spot.</p>
            <div className="check-btns">
              <button className="share-btn" onClick={() => { note(current.question); onPlace(current.rough); }}>Find its spot</button>
              <button className="share-btn" onClick={() => note(null)}>Not now</button>
            </div>
          </> : <>
            <p>These two are next to each other on your list. Which do you prefer?</p>
            <div className="check-pair">{choice(current.above, false)}{choice(current.below, true)}</div>
            <div className="check-btns"><button className="share-btn" onClick={() => note(null)}>Not now</button></div>
          </>}
        </section>
      );
    }

    // ─── Every genre of each title ──────────────────────────────
    // A profile keeps only a title's first genre. The rest are looked up at TMDB once
    // and kept in this browser, so a list can be sorted by every genre, as in the app.
    // Only titles are looked up; the profile itself never changes.
    const GENRE_BOOK_KEY = "movi-genres";
    const genreBook = (function() {
      try {
        var saved = JSON.parse(localStorage.getItem(GENRE_BOOK_KEY) || "{}");
        return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
      } catch (e) { return {}; }
    })();
    const genreAsking = new Set(); // being looked up now, by any list
    const genreWaiting = new Set(); // each list on the page: told when more have arrived, or were left
    function genreKey(id, isTV) { return (isTV ? "tv:" : "movie:") + id; }

    // A list's looked-up genres, and a count that changes when more have arrived, whoever
    // asked: a ranking and its stats show the same titles.
    // Until a title's arrive, or if they can't, the genre it keeps stands in.
    function useGenreBook(list, isTV) {
      const [found, setFound] = useState(0);
      const [retry, setRetry] = useState(0);
      const running = useRef(0);
      const ids = list.map(m => m.id).join(",");
      useEffect(function() {
        // One that is looking some up goes on with it.
        const list = { arrived: () => setFound(n => n + 1), left: () => { if (!running.current) setRetry(n => n + 1); } };
        genreWaiting.add(list);
        return () => { genreWaiting.delete(list); };
      }, []);
      useEffect(function() {
        var missing = list.map(m => m.id).filter(id => /^\d+$/.test(String(id)))
          .filter(id => !genreBook[genreKey(id, isTV)] && !genreAsking.has(genreKey(id, isTV)));
        if (!missing.length) return;
        missing.forEach(id => genreAsking.add(genreKey(id, isTV)));
        running.current++;
        var counted = true;
        const stop = () => { if (counted) running.current--; counted = false; };
        var queue = missing.slice(), stopped = false, got = 0;
        async function lookUp() {
          while (queue.length && !stopped) {
            var id = queue.shift();
            try {
              var r = await fetch(`https://api.themoviedb.org/3/${isTV ? "tv" : "movie"}/${id}?api_key=${TMDB_API_KEY}&language=en-US`);
              var names = r.ok ? parseGenres(await r.json(), isTV ? TV_GENRE_MAP : GENRE_MAP) : null;
              if (names) { genreBook[genreKey(id, isTV)] = names; got++; }
            } catch (e) { /* tried again next time */ }
          }
        }
        // A few at a time: TMDB allows far more, but a long list shouldn't crowd out posters.
        Promise.all([1, 2, 3, 4, 5, 6].map(lookUp)).then(function() {
          missing.forEach(id => genreAsking.delete(genreKey(id, isTV)));
          stop();
          if (got) {
            try { localStorage.setItem(GENRE_BOOK_KEY, JSON.stringify(genreBook)); } catch (e) {}
            genreWaiting.forEach(list => list.arrived());
          }
          // Stopped for a newer list, or because the page was left: whatever wasn't asked
          // for goes to a list that shows it now.
          if (stopped && queue.length) genreWaiting.forEach(list => list.left());
        });
        return function() { stopped = true; stop(); };
      }, [ids, isTV, retry]);
      const known = useCallback(id => genreBook[genreKey(id, isTV)], [isTV]);
      return [known, found];
    }

    // ─── Ranked List (with optional read-only mode) ─────────────
    function RankedList({ list, onRemove, onClear, onShare, onShareCard, onMove, readOnly, user, onAddMovie, onBookmark, rankedIds, watchlistIds, itemLabel, onMovieClick, isPrivate, rough, onCompareLink, onTogglePrivate, canTogglePrivate = true, onImport, importToUndo, onUndoImport, onDiary, loading, unreached }) {
      const [confirmClear, setConfirmClear] = useState(false);
      const [confirmUndo, setConfirmUndo] = useState(false);
      const [chosenGenre, setGenreFilter] = useState(null);
      const [said, setSaid] = useState(""); // where a title went, read aloud
      const [dragIndex, setDragIndex] = useState(null);
      const [overIndex, setOverIndex] = useState(null);
      const [rankShowAll, setRankShowAll] = useState(false);
      const RANK_INITIAL_LIMIT = 50;
      const listRef = useRef(null);
      const isDraggingRef = useRef(false);
      const startPosRef = useRef({ x: 0, y: 0, index: null });
      const refocusRef = useRef(null);
      const cloneRef = useRef(null);
      const scrollIntervalRef = useRef(null);
      const itemRectsRef = useRef([]);
      const lastClientYRef = useRef(0);
      const total = list.length;
      const indexMap = useMemo(() => { var m = new Map(); list.forEach(function(movie, idx) { m.set(movie.id, idx); }); return m; }, [list]);
      const isTV = itemLabel === "TV show";
      const [knownGenres, genresFound] = useGenreBook(list, isTV);
      // Every genre in the list, most titles first.
      const genres = useMemo(() => countGenres(list, knownGenres), [list, knownGenres, genresFound]);
      // A genre that has left the list, or is the only one left, would hide the rest of it.
      const genreFilter = genres.length > 1 && genres.some(g => g.name === chosenGenre) ? chosenGenre : null;
      useEffect(() => { if (chosenGenre && !genreFilter) setGenreFilter(null); }, [chosenGenre, genreFilter]);
      const filteredList = useMemo(() => genreFilter ? list.filter(m => titleGenres(m, knownGenres(m.id)).includes(genreFilter)) : list,
        [list, genreFilter, knownGenres, genresFound]);
      // Movies and shows have different genres.
      useEffect(() => { setGenreFilter(null); }, [isTV]);
      const displayList = (!rankShowAll && filteredList.length > RANK_INITIAL_LIMIT) ? filteredList.slice(0, RANK_INITIAL_LIMIT) : filteredList;
      const hasMoreRanked = filteredList.length > RANK_INITIAL_LIMIT && !rankShowAll;

      useEffect(() => {
        return () => {
          if (cloneRef.current) { cloneRef.current.remove(); cloneRef.current = null; }
          if (scrollIntervalRef.current) { clearInterval(scrollIntervalRef.current); scrollIntervalRef.current = null; }
        };
      }, []);

      // Where each row is, relative to the list
      function measureRows() {
        const listTop = listRef.current.getBoundingClientRect().top;
        itemRectsRef.current = Array.from(listRef.current.querySelectorAll(".ranked-item")).map(el => {
          const r = el.getBoundingClientRect();
          return { top: r.top - listTop + listRef.current.scrollTop, height: r.height };
        });
      }

      function computeOverIndex(clientY) {
        if (!listRef.current) return null;
        // Titles can come or go meanwhile, from another device.
        if (listRef.current.children.length !== itemRectsRef.current.length) measureRows();
        var listTop = listRef.current.getBoundingClientRect().top;
        var relY = clientY - listTop + listRef.current.scrollTop;
        var rects = itemRectsRef.current;
        for (var r = 0; r < rects.length; r++) {
          var mid = rects[r].top + rects[r].height / 2;
          if (relY < mid) return r;
        }
        return rects.length;
      }

      function startAutoScroll(clientY) {
        if (scrollIntervalRef.current) return;
        scrollIntervalRef.current = setInterval(function() {
          var y = lastClientYRef.current;
          var edge = 60;
          if (y < edge) {
            var speed = Math.round(2 + 6 * (1 - y / edge));
            window.scrollBy(0, -speed);
          } else if (y > window.innerHeight - edge) {
            var dist = y - (window.innerHeight - edge);
            var speed2 = Math.round(2 + 6 * (dist / edge));
            window.scrollBy(0, speed2);
          } else return;
          // The list has moved under a pointer that hasn't.
          setOverIndex(computeOverIndex(y));
        }, 16);
      }

      function stopAutoScroll() {
        if (scrollIntervalRef.current) { clearInterval(scrollIntervalRef.current); scrollIntervalRef.current = null; }
      }

      function removeClone() {
        if (cloneRef.current) { cloneRef.current.remove(); cloneRef.current = null; }
      }

      function handleDragStart(e, index) {
        startPosRef.current = { x: e.clientX, y: e.clientY, index: index, id: displayList[index].id };
        isDraggingRef.current = false;
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
      }

      function handleDragMove(e) {
        var sp = startPosRef.current;
        if (sp.index === null) return;

        if (!isDraggingRef.current) {
          var dx = Math.abs(e.clientX - sp.x);
          var dy = Math.abs(e.clientY - sp.y);
          if (dx + dy < 5) return;
          isDraggingRef.current = true;
          setDragIndex(sp.index);

          if (listRef.current) measureRows();

          // Create floating clone
          var items2 = listRef.current.querySelectorAll(".ranked-item");
          var srcEl = items2[sp.index];
          if (srcEl) {
            var rect = srcEl.getBoundingClientRect();
            var clone = srcEl.cloneNode(true);
            clone.style.cssText = "position:fixed;z-index:9999;pointer-events:none;width:" +
              rect.width + "px;left:" + rect.left + "px;top:" + rect.top + "px;opacity:0.92;" +
              "box-shadow:0 8px 32px rgba(0,0,0,0.35);transform:scale(1.02);border-radius:14px;" +
              "transition:none;background:var(--surface);border:1px solid var(--accent);";
            clone.setAttribute("aria-hidden", "true");
            // Inside the theme, whose colors it uses.
            (listRef.current.closest(".app-theme") || document.body).appendChild(clone);
            cloneRef.current = clone;
            startPosRef.current.offsetY = e.clientY - rect.top;
          }
          startAutoScroll(e.clientY);
        }

        if (isDraggingRef.current) {
          lastClientYRef.current = e.clientY;
          if (cloneRef.current) {
            cloneRef.current.style.top = (e.clientY - (startPosRef.current.offsetY || 0)) + "px";
          }
          var newOver = computeOverIndex(e.clientY);
          setOverIndex(function(prev) { return newOver !== prev ? newOver : prev; });
        }
      }

      function handleDragEnd(e) {
        if (isDraggingRef.current && startPosRef.current.index !== null) {
          moveTo(filteredList.findIndex(m => m.id === startPosRef.current.id), computeOverIndex(e.clientY));
        }
        removeClone();
        stopAutoScroll();
        setDragIndex(null);
        setOverIndex(null);
        isDraggingRef.current = false;
        startPosRef.current = { x: 0, y: 0, index: null };
      }

      // Within a genre, or above "Show all", a title lands just above the one it's
      // dropped in front of, or just below the last one shown, not at the very end.
      function moveTo(from, to) {
        if (from === -1 || to === null || !onMove) return false;
        const move = wholeListMove([from], to, filteredList.map(m => indexMap.get(m.id)));
        if (!move) return false;
        const [source] = move.source, target = move.destination;
        onMove(list[source].id, target < list.length ? list[target].id : null);
        setSaid(`${list[source].title} is now number ${target > source ? target : target + 1}.`);
        return true;
      }

      // The arrow keys move a title one place, as dragging does.
      function handleMoveKey(e, index) {
        const down = e.key === "ArrowDown";
        if (!down && e.key !== "ArrowUp") return;
        e.preventDefault();
        if (!moveTo(index, down ? index + 2 : index - 1)) return;
        refocusRef.current = filteredList[index].id;
        if (down && index === displayList.length - 1) setRankShowAll(true);
      }
      // Moving its row can take the keyboard's place away from the button.
      useEffect(() => {
        if (refocusRef.current === null || !listRef.current) return;
        const at = displayList.findIndex(m => m.id === refocusRef.current);
        const handle = at >= 0 && listRef.current.children[at].querySelector(".drag-handle");
        refocusRef.current = null;
        if (handle) handle.focus();
      }, [list, rankShowAll]);

      function handleDragCancel(e) {
        removeClone();
        stopAutoScroll();
        setDragIndex(null);
        setOverIndex(null);
        isDraggingRef.current = false;
        startPosRef.current = { x: 0, y: 0, index: null };
      }

      const noun = itemLabel || "movie";
      const heading = readOnly || onAddMovie ? "Ranking" : "My Ranking";
      const stillComing = loading ? "Loading your ranking…" : "Couldn’t load your ranking. Check your connection. It will show here as soon as it arrives.";
      const diaryButton = onDiary && <button className="share-btn" onClick={onDiary}><span aria-hidden="true">&#x1F4C5;</span> Diary</button>;
      const undoButton = importToUndo && (
        <button className="share-btn" onClick={() => setConfirmUndo(true)} style={{background: "var(--surface2)"}}>
          <span aria-hidden="true">&#x21A9;</span> Undo import
        </button>
      );
      const count = importToUndo ? importToUndo.imported.length : 0;
      const undoQuestion = confirmUndo && importToUndo && (
        <ConfirmBox title="Undo the import?" yes="Undo import" onYes={() => { setConfirmUndo(false); onUndoImport(); }} onNo={() => setConfirmUndo(false)}>
          {importToUndo.before ? "The ranking it replaced comes back. Anything you’ve ranked since stays."
            : count === 1 ? "Takes the movie it added off your ranking again." : `Takes the ${count} movies it added off your ranking again.`}
        </ConfirmBox>
      );

      if (total === 0 && !readOnly) {
        return (
          <div className="ranked-section">
            <div className="ranked-header"><h2 tabIndex={-1} data-focus-home>{heading}</h2></div>
            <div className="ranked-empty">
              <p aria-hidden="true">{isTV ? "\uD83D\uDCFA" : "\uD83C\uDFAC"}</p>
              {loading || unreached ? <p role="status">{stillComing}</p>
                : <p>Nothing ranked yet. Choose a {noun} you’ve seen to start your list.</p>}
              {(onDiary || (user && !loading && !unreached && (onImport || importToUndo))) && (
                <div className="ranked-empty-btns">
                  {diaryButton}
                  {user && !loading && !unreached && onImport && <button className="share-btn" onClick={onImport}><span aria-hidden="true">&#x1F4E5;</span> Import from Letterboxd</button>}
                  {user && !loading && !unreached && undoButton}
                </div>
              )}
            </div>
            {undoQuestion}
          </div>
        );
      }

      if (total === 0 && readOnly) {
        return (
          <div className="ranked-section">
            <div className="ranked-empty">
              <p aria-hidden="true">{itemLabel === "TV show" ? "\uD83D\uDCFA" : "\uD83C\uDFAC"}</p>
              {loading || unreached ? <p role="status">{stillComing}</p> : <p>Nothing ranked yet.</p>}
            </div>
          </div>
        );
      }

      return (
        <div className="ranked-section">
          <div className="ranked-header">
            <h2 tabIndex={-1} data-focus-home>{heading} ({genreFilter ? `${filteredList.length} of ${total} \u00b7 ${genreFilter}` : total})</h2>
            {!readOnly && (
              <div className="ranked-header-btns">
                {diaryButton}
                {user && onTogglePrivate && (
                  <button className={`private-toggle ${isPrivate ? "active" : ""}`} onClick={onTogglePrivate} disabled={!canTogglePrivate}
                    aria-label={isPrivate ? "Private account. Make it public" : "Public account. Make it private"}
                    title={isPrivate ? "Make your account public" : "Make your account private"}>
                    <span aria-hidden="true">{isPrivate ? "\uD83D\uDD12" : "\uD83D\uDD13"}</span> {isPrivate ? "Private" : "Public"}
                  </button>
                )}
                {user && onImport && (
                  <button className="share-btn" onClick={onImport} title="Import from Letterboxd">
                    <span aria-hidden="true">&#x1F4E5;</span> Import
                  </button>
                )}
                {undoButton}
                {user && onShare && (
                  <button className="share-btn" onClick={onShare}>
                    <span aria-hidden="true">&#x1F517;</span> Share
                  </button>
                )}
                {onCompareLink && total >= COMPARE_TITLES && (
                  <button className="share-btn" onClick={onCompareLink} title="A link for friends to compare their taste with yours">
                    <span aria-hidden="true">&#x1F91D;</span> Compare
                  </button>
                )}
                {onShareCard && (
                  <button className="share-btn" onClick={() => onShareCard(list[0])}>
                    <span aria-hidden="true">&#x1F4E3;</span> Share card
                  </button>
                )}
                <button className="clear-btn" onClick={() => setConfirmClear(true)}>Clear all</button>
              </div>
            )}
          </div>
          {genres.length > 1 && (
            <div className="genre-pills">
              <button className={"genre-pill" + (!genreFilter ? " active" : "")} aria-pressed={!genreFilter} onClick={() => setGenreFilter(null)}>All</button>
              {genres.map(({ name: g }) => (
                <button key={g} className={"genre-pill" + (genreFilter === g ? " active" : "")} aria-pressed={genreFilter === g} onClick={() => setGenreFilter(genreFilter === g ? null : g)}>{g}</button>
              ))}
            </div>
          )}
          <div className={"ranked-list" + (dragIndex !== null ? " is-dragging" : "")} ref={listRef}>
            {displayList.map((movie, displayIdx) => {
              var i = indexMap.has(movie.id) ? indexMap.get(movie.id) : list.indexOf(movie);
              const score = getScore(i, total);
              var itemClass = "ranked-item";
              if (dragIndex === displayIdx) itemClass += " dragging-source";
              if (i === 0) itemClass += " is-first";
              if (overIndex === displayIdx && overIndex !== dragIndex && overIndex !== dragIndex + 1) itemClass += " drop-before";
              if (overIndex === displayList.length && displayIdx === overIndex - 1 && dragIndex !== displayIdx) itemClass += " drop-after";
              const Row = onMovieClick ? "button" : "div";
              const isRough = !!rough && rough.includes(String(movie.id));
              return (
                <div key={movie.id} className={itemClass} style={{"--score-scale": Math.max(0.04, Math.min(1, score / 10))}}>
                  <Row className="ranked-item-tap" onPointerDown={onMovieClick && (() => readyPoster(movie))} onClick={onMovieClick && (() => onMovieClick(movie))}
                    aria-label={onMovieClick && `Number ${i + 1}, ${movie.title}, score ${score.toFixed(1)}${isRough ? ", rough spot" : ""}`}>
                    <span className="rank-number">{i + 1}</span>
                    <Poster small poster={movie.poster} title={movie.title}
                      className={movie.poster ? "ranked-poster" : "ranked-poster-ph poster-placeholder"} />
                    <span className="ranked-item-info">
                      <span className="ranked-item-title">{movie.title}</span>
                      <span className="ranked-item-year">
                        {[movie.year, movie.genre].filter(Boolean).join(" \u00b7 ")}
                        <NytTag id={movie.id} isTV={isTV} />
                        {isRough && <span className="rough-tag" title="Placed quickly. Re-rank it for an exact spot.">Rough spot</span>}
                      </span>
                    </span>
                    <span className={`score-badge ${scoreClass(score)}`}>{score.toFixed(1)}</span>
                  </Row>
                  {!readOnly && onMove && (
                    <button className="drag-handle"
                      onPointerDown={(e) => handleDragStart(e, displayIdx)}
                      onPointerMove={handleDragMove}
                      onPointerUp={handleDragEnd}
                      onPointerCancel={handleDragCancel}
                      onKeyDown={(e) => handleMoveKey(e, displayIdx)}
                      aria-label={`Move ${movie.title} with the up and down arrow keys`}
                      title="Drag to reorder">&#x2807;</button>
                  )}
                  {!readOnly && <button className="remove-btn" onClick={() => onRemove(movie.id)} title="Remove" aria-label={`Remove ${movie.title}`}>&#x2715;</button>}
                  {onBookmark && (
                    <button className={`bookmark-btn ${watchlistIds && watchlistIds.has(movie.id) ? "bookmarked" : ""}`}
                      disabled={watchlistIds && watchlistIds.has(movie.id) || (rankedIds && rankedIds.has(movie.id))}
                      onClick={(e) => { e.stopPropagation(); onBookmark(movie); }}
                      title={watchlistIds && watchlistIds.has(movie.id) ? "On your watchlist" : "Add to watchlist"}
                      aria-label={watchlistIds && watchlistIds.has(movie.id) ? `${movie.title} is on your watchlist` : `Add ${movie.title} to watchlist`}>
                      {watchlistIds && watchlistIds.has(movie.id) ? "\u2605" : "\u2606"}
                    </button>
                  )}
                  {onAddMovie && (
                    <button className="profile-add-btn"
                      disabled={rankedIds && rankedIds.has(movie.id)}
                      onClick={(e) => { e.stopPropagation(); onAddMovie(movie); }}
                      aria-label={rankedIds && rankedIds.has(movie.id) ? `${movie.title} is in your ranking` : `Rank ${movie.title}`}>
                      {rankedIds && rankedIds.has(movie.id) ? "Ranked" : "Rank"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {hasMoreRanked && (
            <button className="show-more-ranked" onClick={() => setRankShowAll(true)}>
              Show all {filteredList.length} {noun}s <span aria-hidden="true">&#x25BC;</span>
            </button>
          )}
          {rankShowAll && filteredList.length > RANK_INITIAL_LIMIT && (
            <button className="show-more-ranked" onClick={() => setRankShowAll(false)}>
              Show less <span aria-hidden="true">&#x25B2;</span>
            </button>
          )}
          <div className="visually-hidden" role="status">{said}</div>
          {confirmClear && (
            <ConfirmBox title={total === 1 ? `Remove your only ranked ${noun}?` : `Remove all ${total} ${noun}s from your ranking?`} yes="Clear all"
              onYes={() => { onClear(); setConfirmClear(false); }} onNo={() => setConfirmClear(false)} />
          )}
          {undoQuestion}
        </div>
      );
    }

    // ─── Letterboxd Import Modal ─────────────────────────────────
    const movieCount = n => `${n} ${n === 1 ? "movie" : "movies"}`;

    function LetterboxdImport({ onImport, onClose, ranked }) {
      const [step, setStep] = useState("upload"); // then "matching", "results" and maybe "replace"
      const askedAt = useRef(0); // when "replace" began: its button is where the last one was, so a double tap would answer it
      const [problem, setProblem] = useState("");
      const [progress, setProgress] = useState({ current: 0, total: 0 });
      // Each film in the file: { entry, movie }, where movie is null if TMDB has none
      // and undefined if TMDB couldn't be asked.
      const [films, setFilms] = useState([]);
      const [showFailed, setShowFailed] = useState(false);
      const live = useRef(true);
      useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
      const box = usePopup(step === "matching" ? null : onClose);

      function handleFile(e) {
        const file = e.target.files[0];
        e.target.value = ""; // so the same file can be chosen again
        if (!file) return;
        setProblem("");
        extractLetterboxdRatings(file).then(entries => {
          // Best first, so a film listed more than once keeps its best rating.
          const seen = new Set(), once = entries.filter(e => !seen.has(e.title + "|" + e.year) && seen.add(e.title + "|" + e.year));
          if (live.current) return match(once.map(entry => ({ entry })));
        },
          err => { if (live.current) setProblem(err.message); });
      }

      // Looks up the films that have no answer yet, a few at a time.
      async function match(all) {
        const queue = all.map((film, i) => i).filter(i => all[i].movie === undefined);
        let done = all.length - queue.length, lost = 0;
        const next = all.slice();
        setStep("matching");
        setProgress({ current: done, total: all.length });
        async function lookUp() {
          // After a few failures in a row the connection has gone: stop asking.
          while (queue.length && lost < 4 && live.current) {
            const i = queue.shift(), { entry } = next[i];
            try {
              next[i] = { entry, movie: await lookupTMDB(entry.title, entry.year) };
              lost = 0;
            } catch (e) {
              console.error("Lookup failed:", e);
              lost++;
            }
            if (live.current) setProgress({ current: ++done, total: all.length });
          }
        }
        await Promise.all([1, 2, 3, 4].map(lookUp));
        if (!live.current) return;
        setFilms(next);
        setStep("results");
      }

      const found = orderMatches(films.filter(f => f.movie).map(f => ({ movie: f.movie, lbRating: f.entry.lbRating })));
      const missed = films.filter(f => f.movie === null).map(({ entry }) => entry.title + (entry.year ? ` (${entry.year})` : ""));
      const unasked = films.filter(f => f.movie === undefined).length;
      const has = new Set(ranked.map(m => String(m.id))), gets = new Set(found.map(m => String(m.movie.id)));
      const added = found.filter(m => !has.has(String(m.movie.id))).length, already = found.length - added;
      const leaving = ranked.filter(m => !gets.has(String(m.id))).length;

      let content;
      if (step === "upload") {
        content = <>
          <h3>Import from Letterboxd</h3>
          <p>Bring in the movies you’ve rated on Letterboxd. Each is placed by its stars among what you’ve ranked: five stars near the top, half a star near the bottom.</p>
          <p>On Letterboxd’s website, signed in, open Settings, then Data, and export your data. Then choose the ZIP file here. <a href="https://letterboxd.com/settings/data/" target="_blank" rel="noopener noreferrer">Open Letterboxd’s data page</a></p>
          {problem && <p className="auth-error" role="alert">{problem}</p>}
          <label className="import-file-input">
            <span aria-hidden="true">{"📁"}</span> Choose file
            <input type="file" className="visually-hidden" accept=".zip,.csv,.txt" onChange={handleFile} />
          </label>
          <div className="import-btns">
            <button className="import-btn import-btn-cancel" onClick={onClose}>Cancel</button>
          </div>
        </>;
      } else if (step === "matching") {
        content = <>
          <h3>Finding your movies…</h3>
          <div className="import-progress-bar" aria-hidden="true">
            <div className="import-progress-fill" style={{ width: (progress.total ? progress.current / progress.total * 100 : 0) + "%" }}></div>
          </div>
          <div className="import-status">{progress.current} of {progress.total}</div>
          <div className="import-status">Keep this page open until it’s done.</div>
        </>;
      } else if (step === "replace") {
        content = <>
          <h3>Replace your ranking?</h3>
          <p>{leaving === 0 ? "" : leaving === 1 ? "1 movie you’ve ranked leaves. " : `${leaving} movies you’ve ranked leave. `}
            {found.length === 1 ? "The 1 movie from Letterboxd becomes your ranking." : `The ${found.length} movies from Letterboxd become your ranking, in the order of their stars.`} You can undo this for a day.</p>
          <div className="import-btns">
            <button className="import-btn import-btn-primary" onClick={() => { if (Date.now() - askedAt.current > 600) onImport(found, "replace"); }}>Replace all</button>
            <button className="import-btn import-btn-cancel" onClick={() => setStep("results")}>Cancel</button>
          </div>
        </>;
      } else {
        content = <>
          <h3>{found.length ? "Found your movies" : "Import from Letterboxd"}</h3>
          <div className="import-results">
            {!found.length && unasked > 0 ? null : found.length
              ? <div className="import-success">Found {films.length - missed.length - unasked} of {movieCount(films.length)} on TMDB.</div>
              : <p>None of the movies in this file could be found on TMDB.</p>}
            {unasked > 0 && (
              <p role="alert">{!found.length ? "Couldn’t reach TMDB." : `Couldn’t look up ${movieCount(unasked)}.`} Check your connection and try again.</p>
            )}
            {missed.length > 0 && found.length > 0 && (
              <button className="import-failed-toggle" aria-expanded={showFailed} onClick={() => setShowFailed(!showFailed)}>
                {showFailed ? "Hide" : "Show"} the {missed.length} not found
              </button>
            )}
            {missed.length > 0 && (showFailed || !found.length) && (
              <div className="import-failed-list">{missed.map((name, i) => <div key={i}>{name}</div>)}</div>
            )}
            {found.length > 0 && ranked.length > 0 && (
              <p>{added === 0 ? (already === 1 ? "It’s already in your ranking." : "All of them are already in your ranking.") : <>
                Merge adds {added === 1 ? "1 new movie" : `${added} new movies`}.
                {already === 1 ? " 1 you’ve ranked already stays where it is." : already > 1 ? ` ${already} you’ve ranked already stay where they are.` : ""}</>}</p>
            )}
          </div>
          <div className="import-btns">
            {unasked > 0 && <button className="import-btn import-btn-secondary" onClick={() => match(films)}>Try again</button>}
            {added > 0 && (
              <button className="import-btn import-btn-primary" onClick={() => onImport(found, "merge")}>{ranked.length ? "Merge" : `Import ${movieCount(added)}`}</button>
            )}
            {/* Never with only part of the file: the rest would be missing from the new list. */}
            {found.length > 0 && ranked.length > 0 && !unasked && (
              <button className="import-btn import-btn-secondary" onClick={() => { askedAt.current = Date.now(); setStep("replace"); }}>Replace all</button>
            )}
            {!found.length && !unasked && <button className="import-btn import-btn-secondary" onClick={() => setStep("upload")}>Choose another file</button>}
            <button className="import-btn import-btn-cancel" onClick={onClose}>Cancel</button>
          </div>
        </>;
      }
      return (
        // A click beside the window closes it only while there's nothing to lose.
        <div className="import-overlay" onClick={step === "upload" ? onClose : undefined}>
          <div className="import-modal" ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Import from Letterboxd" onClick={e => e.stopPropagation()}>
            {/* Its own key, so one step's buttons don't fade into the next's. */}
            <React.Fragment key={step}>{content}</React.Fragment>
          </div>
        </div>
      );
    }

    // ─── Community View ─────────────────────────────────────────
    function timeAgo(timestamp) {
      if (!timestamp) return "";
      var date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
      var seconds = Math.floor((Date.now() - date.getTime()) / 1000);
      if (seconds < 60) return "just now";
      var minutes = Math.floor(seconds / 60);
      if (minutes < 60) return minutes + "m ago";
      var hours = Math.floor(minutes / 60);
      if (hours < 24) return hours + "h ago";
      var days = Math.floor(hours / 24);
      if (days < 30) return days + "d ago";
      var months = Math.floor(days / 30);
      return months + "mo ago";
    }

    function TrophyShelf({ title, trophies, uid, onViewProfile }) {
      const [selected, setSelected] = useState(null);
      if (!trophies || trophies.length === 0) return null;
      const open = selected === null ? null : trophies[selected];
      const winners = t => [t.winner, t.winner2].filter(Boolean);
      return (
        <div>
          <div className="trophy-section-title">🏆 {title}</div>
          {open && (
            <div className="trophy-explainer" role="status">
              <button className="trophy-explainer-close" aria-label="Close" onClick={() => setSelected(null)}>&times;</button>
              <strong>{open.emoji} {open.name}</strong>: {TROPHY_DESCRIPTIONS[open.name] || ""}. {open.detail}.
              <div className="trophy-explainer-people">
                {winners(open).filter(p => p.uid !== uid).map(p => (
                  <button key={p.uid} onClick={() => onViewProfile(p.uid)}>See {p.displayName || "their profile"}</button>
                ))}
              </div>
            </div>
          )}
          <div className="trophy-shelf">
            {trophies.map((t, i) => (
              <button key={t.name} className={"trophy-card" + (selected === i ? " trophy-card-selected" : "")} aria-expanded={selected === i}
                onClick={() => setSelected(selected === i ? null : i)}>
                <span className="trophy-emoji" aria-hidden="true">{t.emoji}</span>
                <span className="trophy-name">{t.name}</span>
                <span className="trophy-winner-row">
                  {winners(t).map(p => <Avatar key={p.uid} person={p} size={null} className="trophy-avatar" letterClass="trophy-avatar-ph" />)}
                  <span className="trophy-winner-name">
                    {t.winner2 ? winners(t).map(p => (p.displayName || "Someone").split(" ")[0]).join(" & ") : t.winner.displayName || "Someone"}
                  </span>
                </span>
                <span className="trophy-detail">{t.detail}</span>
              </button>
            ))}
          </div>
        </div>
      );
    }

    // ─── Profile View (someone's rankings) ──────────────────────
    // `mine` is set for my own: { card, name, photoURL, movies, tvShows, loading, unreached }, the lists
    // as they are on this page, so nothing needs loading.
    function ProfileView({ uid, onBack, onAddMovie, onBookmark, rankedIds, tvRankedIds, watchlistIds, tvWatchlistIds, defaultTab, isAdmin, onCompare, onTabChange, onMovieClick, ctx, myMovies, myTv, mine, onToast, onReady }) {
      const [theirs, setProfile] = useState(null);
      const [theirCard, setCard] = useState(null);
      const profile = mine ? { displayName: mine.name, photoURL: mine.photoURL, movies: mine.movies, tvShows: mine.tvShows } : theirs;
      const card = mine ? mine.card : theirCard;
      const [loading, setLoading] = useState(!mine);
      const [failed, setFailed] = useState(false);
      const [attempt, setAttempt] = useState(0);
      const [profileTab, setProfileTab] = useState(defaultTab || "movies");
      const [editedMovies, setEditedMovies] = useState(null);
      const [editedTv, setEditedTv] = useState(null);
      const [saving, setSaving] = useState(false);

      // A private account's lists open up the moment a request is approved, and
      // close again on unfollowing.
      const connected = ctx.connections.following.has(uid);
      const viewer = [uid, ctx.uid, isAdmin].join();
      const shownFor = useRef(null); // whom the lists on screen loaded for
      useEffect(() => {
        if (mine) return;
        // Lists already open stay as they are on following.
        if (connected && shownFor.current === viewer) return;
        shownFor.current = null;
        let on = true;
        setFailed(false);
        Promise.all([
          // An admin's changes are saved from these, so they get the titles as stored.
          social.visibleProfiles([uid], { raw: isAdmin }).then(list => list[0] && { ...list[0], raw: isAdmin }),
          social.getCards([uid], { fresh: true }).then(m => m.get(uid) || null),
        ]).then(([p, c]) => {
          if (!on) return;
          if (p) shownFor.current = viewer;
          setProfile(p || null);
          setCard(c);
          setEditedMovies(p ? p.movies || [] : null);
          setEditedTv(p ? p.tvShows || [] : null);
          setLoading(false);
        }, e => {
          console.error("Profile couldn't load:", e);
          if (on) { setFailed(true); setLoading(false); }
        });
        return () => { on = false; };
      }, [uid, connected, ctx.uid, isAdmin, attempt]);
      useEffect(() => { if (!loading) onReady(card); }, [loading, card]);

      const name = (card && card.displayName) || (profile && profile.displayName) || null;
      useEffect(() => {
        if (!name) return;
        const previous = document.title;
        document.title = name + (card && card.username ? ` (@${card.username})` : "") + " · Movirank";
        return () => { document.title = previous; };
      }, [name, card && card.username]);

      if (loading) {
        return (
          <div style={{ textAlign: "center", padding: 60 }}>
            <div className="spinner"></div>
            <p style={{ color: "var(--text-muted)", marginTop: 12 }}>Loading rankings…</p>
          </div>
        );
      }

      if (failed) {
        return (
          <div style={{ textAlign: "center", padding: 60 }} role="status">
            <p style={{ color: "var(--text-muted)" }}>Couldn’t load this profile. Check your connection and try again.</p>
            <button className="profile-back" onClick={() => { setLoading(true); setAttempt(n => n + 1); }}>Try again</button>{" "}
            <button className="profile-back" onClick={onBack}>&#x2190; Back</button>
          </div>
        );
      }

      const blocked = ctx.connections.blocked.has(uid);
      const heading = <>
        <Avatar person={{ displayName: name, photoURL: card ? card.photoURL : profile && profile.photoURL }} size={null} className="profile-avatar" letterClass="profile-avatar-ph" />
        <h1 className="profile-name" tabIndex={-1} data-focus-home>{name || "Someone"}</h1>
      </>;
      if (card && (!profile || blocked)) {
        return (
          <div className="profile-banner">
            {heading}
            <ProfileHeader person={card} ctx={ctx} onToast={onToast} />
            <p className="profile-locked">{blocked ? "You blocked this person."
              : !card.isPrivate ? "These rankings aren’t available."
              : <>🔒 This account is private. {ctx.connections.requested.has(uid) ? "Your request is waiting for approval." : "Only followers they approve can see their rankings."}</>}</p>
            <button className="profile-back" onClick={onBack}>&#x2190; Back</button>
          </div>
        );
      }

      if (!profile) {
        return (
          <div style={{ textAlign: "center", padding: 60 }}>
            <p style={{ color: "var(--text-muted)" }}>Profile not found.</p>
            <button className="profile-back" onClick={onBack}>&#x2190; Back</button>
          </div>
        );
      }

      const editable = isAdmin && !!profile.raw;
      const movieList = editable && editedMovies ? editedMovies : (profile.movies || []);
      const tvList = editable && editedTv ? editedTv : (profile.tvShows || []);
      const activeList = profileTab === "movies" ? movieList : tvList;
      const activeIds = profileTab === "movies" ? rankedIds : tvRankedIds;
      const activeWlIds = profileTab === "movies" ? watchlistIds : tvWatchlistIds;
      const counts = [
        movieList.length > 0 && `${movieList.length} ${movieList.length === 1 ? "movie" : "movies"}`,
        tvList.length > 0 && `${tvList.length} ${tvList.length === 1 ? "show" : "shows"}`,
      ].filter(Boolean);

      function handleAdminRemove(id) {
        if (profileTab === "movies") {
          setEditedMovies(prev => prev.filter(m => m.id !== id));
        } else {
          setEditedTv(prev => prev.filter(m => m.id !== id));
        }
      }

      function handleAdminMove(draggedId, beforeId) {
        const setter = profileTab === "movies" ? setEditedMovies : setEditedTv;
        setter(prev => {
          const next = prev.slice();
          const fromIdx = next.findIndex(m => m.id === draggedId);
          if (fromIdx === -1) return prev;
          const [item] = next.splice(fromIdx, 1);
          if (beforeId === null) {
            next.push(item);
            return next;
          }
          const toIdx = next.findIndex(m => m.id === beforeId);
          if (toIdx === -1) {
            next.push(item);
            return next;
          }
          next.splice(toIdx, 0, item);
          return next;
        });
      }

      async function handleAdminSave() {
        setSaving(true);
        try {
          await adminSaveProfile(uid, editedMovies || [], editedTv || [], profile);
          setAttempt(n => n + 1);
        } catch (e) {
          console.error("Admin save failed:", e);
          onToast(e.code === "changed" ? "Their lists have changed since. Reload the page and try again." : "Couldn’t save. Check your connection and try again.", 5000);
        }
        setSaving(false);
      }

      // Lists of mine that haven't arrived aren't empty.
      const howMany = l => (mine && !l.length && (mine.loading || mine.unreached) ? "" : ` (${l.length})`);

      const hasChanges = editable && (
        JSON.stringify(editedMovies) !== JSON.stringify(profile.movies || []) ||
        JSON.stringify(editedTv) !== JSON.stringify(profile.tvShows || [])
      );

      return (
        <div>
          <div className="profile-banner">
            {heading}
            {card && <ProfileHeader person={card} ctx={ctx} onToast={onToast}
              score={ctx.uid && ctx.uid !== uid ? computeCompatibility(myMovies, myTv, movieList, tvList) : null} />}
            {isAdmin && <div style={{color:"var(--gold)",fontSize:"0.75rem",fontWeight:600,marginBottom:4}}>Admin mode{profile.isPrivate ? " \uD83D\uDD12 Private" : ""}</div>}
            {counts.length > 0 && <div className="profile-count">{counts.join(" · ")} ranked</div>}
            {!mine && !isAdmin && card && card.username && [movieList, tvList].some(l => compareChoices(l).length >= COMPARE_TITLES) && (
              <div className="profile-actions"><button className="follow-btn" onClick={() => onCompare(card.username, profileTab === "tv")}>Compare your taste</button></div>
            )}
            <div className="profile-subtabs" role="tablist">
              {[["movies", "Movies" + howMany(movieList)], ["tv", "TV Shows" + howMany(tvList)], ["diary", "Diary"]].map(([id, label]) => (
                <button key={id} role="tab" aria-selected={profileTab === id} className={`profile-subtab ${profileTab === id ? "active" : ""}`}
                  onClick={() => { setProfileTab(id); if (id !== "diary") onTabChange(id); }}>{label}</button>
              ))}
            </div>
            {hasChanges && (
              <button className="profile-back" onClick={handleAdminSave}
                style={{background:"#2e7d32",marginRight:8}} disabled={saving}>
                {saving ? "Saving…" : "Save changes"}
              </button>
            )}
            <button className="profile-back" onClick={onBack}>&#x2190; Back</button>
          </div>
          {profileTab === "diary" ? (
            <DiaryList ctx={ctx} uid={uid} onMovieClick={(movie, tv) => { onTabChange(tv ? "tv" : "movies"); onMovieClick(movie, tv); }} />
          ) : editable ? (
            <RankedList list={activeList} readOnly={false}
              onRemove={handleAdminRemove} onMove={handleAdminMove}
              onClear={() => profileTab === "movies" ? setEditedMovies([]) : setEditedTv([])}
              onAddMovie={(movie) => onAddMovie(movie, profileTab === "tv" ? "tv" : "movies")}
              onBookmark={(movie) => onBookmark(movie, profileTab === "tv" ? "tv" : "movies")}
              rankedIds={activeIds} watchlistIds={activeWlIds}
              onMovieClick={movie => onMovieClick(movie, profileTab === "tv")}
              itemLabel={profileTab === "tv" ? "TV show" : "movie"} />
          ) : (
            <RankedList list={activeList} readOnly={true} loading={!!mine && mine.loading} unreached={!!mine && mine.unreached}
              onAddMovie={mine ? null : (movie) => onAddMovie(movie, profileTab === "tv" ? "tv" : "movies")}
              onBookmark={mine ? null : (movie) => onBookmark(movie, profileTab === "tv" ? "tv" : "movies")}
              rankedIds={activeIds} watchlistIds={activeWlIds}
              onMovieClick={movie => onMovieClick(movie, profileTab === "tv")}
              itemLabel={profileTab === "tv" ? "TV show" : "movie"} />
          )}
        </div>
      );
    }

    // ─── Compare with someone ───────────────────────────────────
    const POPULAR = { movies: MOVIE_DB.map(m => m.id), tv: TV_DB.map(m => m.id) };
    const CHOICES_SHOWN = 24;

    // A visitor, signed in or not, ranks five of someone's titles and sees how alike the two
    // orders are. The answers stay on this page unless the visitor keeps them.
    function CompareView({ name, startTV, ctx, onBack, onProfile, onKeep, canKeep, onToast }) {
      const [found, setFound] = useState(null); // { card, profile }, or { missing } or { failed }
      const [attempt, setAttempt] = useState(0);
      const [isTV, setIsTV] = useState(startTV);
      const [chosen, setChosen] = useState([]);
      const [showAll, setShowAll] = useState(false);
      const [turn, setTurn] = useState(null); // { ranked, left, session, previous }
      const [result, setResult] = useState(null); // my order
      const heading = useRef(null);
      useEffect(() => {
        let on = true;
        setFound(null);
        (async () => {
          const uid = await ctx.social.uidFor(name);
          if (!uid) return { missing: true };
          const [profiles, cards] = await Promise.all([ctx.social.visibleProfiles([uid]), ctx.social.getCards([uid], { fresh: true })]);
          return { uid, card: cards.get(uid) || null, profile: profiles[0] || null };
        })().then(got => { if (on) setFound(got); }, e => { console.error("Comparing couldn't load:", e); if (on) setFound({ failed: true }); });
        return () => { on = false; };
      }, [name, ctx.uid, attempt]);
      useEffect(() => {
        const before = document.title;
        document.title = `Compare with @${name} · Movirank`;
        return () => { document.title = before; };
      }, [name]);
      const choices = useMemo(() => {
        const p = found && found.profile;
        return { movies: compareChoices(p ? p.movies : [], POPULAR.movies), tv: compareChoices(p ? p.tvShows : [], POPULAR.tv) };
      }, [found]);
      const enough = { movies: choices.movies.length >= COMPARE_TITLES, tv: choices.tv.length >= COMPARE_TITLES };
      const tv = enough.tv && (isTV || !enough.movies);
      const kind = tv ? "tv" : "movies", noun = tv ? "shows" : "movies";

      const back = <button className="profile-back" onClick={onBack}>&#x2190; Back</button>;
      const note = (text, more) => <div className="compare-page compare-note" role="status"><p>{text}</p>{more}{" "}{back}</div>;
      if (!found) return <div className="compare-page compare-note" role="status"><div className="spinner"></div><p>Loading…</p></div>;
      if (found.failed) return note("Couldn’t load this ranking. Check your connection and try again.", <button className="profile-back" onClick={() => setAttempt(n => n + 1)}>Try again</button>);
      if (found.missing || !found.card) return note(`There’s no @${name} on Movirank.`);
      const who = firstName(found.card.displayName) || "@" + name;
      if (ctx.connections.blocked.has(found.uid)) return note("You blocked this person.");
      if (found.uid === ctx.uid) return note("This is your own link. Send it to a friend to see how well you match.",
        <button className="profile-back" onClick={() => copyLink(compareLink(name, startTV), onToast, "Link copied.")}>Copy link</button>);
      if (!found.profile) return note("This account is private. Only followers they approve can compare.");
      if (!enough.movies && !enough.tv) return note(`${who} hasn’t ranked enough to compare yet.`);

      // Ranks the next chosen title among those before it, until none is left.
      function goOn(state) {
        let { ranked, left } = state;
        while (left.length) {
          const session = createSession(left[0], ranked);
          if (!session.done) return setTurn({ ranked, left, session, previous: state.previous || null });
          ranked = [...ranked.slice(0, session.insertIndex), left[0], ...ranked.slice(session.insertIndex)];
          left = left.slice(1);
        }
        setTurn(null);
        setResult(ranked);
        setTimeout(() => heading.current && heading.current.focus(), 0);
      }
      function answer(preferNew) {
        const session = recordChoice(turn.session, preferNew);
        if (!session.done) return setTurn({ ...turn, session, previous: turn });
        const { ranked, left } = turn, at = session.insertIndex;
        goOn({ ranked: [...ranked.slice(0, at), left[0], ...ranked.slice(at)], left: left.slice(1), previous: turn });
      }
      function again() { setResult(null); setChosen([]); setTurn(null); window.scrollTo(0, 0); }

      if (result) {
        const mine = new Set(result.map(m => m.id));
        const theirs = (tv ? found.profile.tvShows : found.profile.movies).filter(m => mine.has(m.id));
        const { same, pairs, score } = agreement(result, theirs);
        const text = `${who} and I have a ${score}% match on five ${noun}. How well do you match?`, link = compareLink(name, tv);
        const share = () => {
          if (navigator.share) navigator.share({ title: "Movirank", text, url: link }).catch(() => {});
          else copyLink(text + " " + link, onToast, "Result copied.");
        };
        const order = (title, list) => (
          <div><h3>{title}</h3><ol>{list.map(m => <li key={m.id}><Poster small poster={m.poster} title={m.title} className={m.poster ? "ranked-poster" : "ranked-poster-ph poster-placeholder"} /><span>{m.title}</span></li>)}</ol></div>
        );
        return (
          <div className="compare-page">
            <h1 ref={heading} tabIndex={-1} className="compare-score"><b>{score}%</b> match with {who}</h1>
            <p>You agree on {same} of the {pairs} pairs you can make from these five {noun}.</p>
            <div className="compare-lists">{order("You", result)}{order(who, theirs)}</div>
            <div className="compare-btns">
              {canKeep(tv) && <button className="import-btn import-btn-primary" onClick={() => onKeep(result, tv)}>Start my ranking with these</button>}
              <button className="import-btn import-btn-secondary" onClick={share}>Share result</button>
              <button className="import-btn import-btn-secondary" onClick={() => onProfile(found.uid)}>See {who}’s ranking</button>
              <button className="import-btn import-btn-cancel" onClick={again}>Try five others</button>
            </div>
            {back}
          </div>
        );
      }

      const all = choices[kind], shown = showAll ? all : all.slice(0, CHOICES_SHOWN), full = chosen.length === COMPARE_TITLES;
      const toggle = m => setChosen(now => (now.some(c => c.id === m.id) ? now.filter(c => c.id !== m.id) : now.length < COMPARE_TITLES ? [...now, m] : now));
      return (
        <div className="compare-page">
          <h1 tabIndex={-1} data-focus-home>Compare with {who}</h1>
          <p>Choose five {noun} you’ve both seen and answer a few matchups. Then see how well your order matches {who}’s. They won’t see your answers.</p>
          {enough.movies && enough.tv && (
            <div className="profile-subtabs" role="group" aria-label="Movies or TV shows">
              {[[false, "Movies"], [true, "TV Shows"]].map(([value, label]) => (
                <button key={label} aria-pressed={tv === value} className={"profile-subtab" + (tv === value ? " active" : "")} onClick={() => { setIsTV(value); setChosen([]); setShowAll(false); }}>{label}</button>
              ))}
            </div>
          )}
          <div className="compare-grid">
            {shown.map(m => {
              const on = chosen.some(c => c.id === m.id);
              return (
                <button key={m.id} type="button" className={"compare-choice" + (on ? " is-on" : "")} aria-pressed={on} disabled={full && !on} onClick={() => toggle(m)}>
                  <Poster poster={m.poster} title={m.title} />
                  <span>{m.title}{m.year ? <small> {m.year}</small> : null}</span>
                </button>
              );
            })}
          </div>
          {all.length > shown.length && <button className="show-more-ranked" onClick={() => setShowAll(true)}>Show all {all.length} {noun}</button>}
          <div className="compare-go">
            <span role="status">{chosen.length} of {COMPARE_TITLES} chosen</span>
            <button className="import-btn import-btn-primary" disabled={!full} onClick={() => goOn({ ranked: [], left: chosen })}>Start</button>
          </div>
          {back}
          {turn && <Matchup session={turn.session} onChoice={answer} onBack={turn.previous ? () => setTurn(turn.previous) : null} onCancel={() => setTurn(null)}
            among={{ at: turn.ranked.length + 1, of: COMPARE_TITLES }} />}
        </div>
      );
    }

    // Copies text, and shows it if the browser won't.
    function copyLink(text, onToast, done) {
      if (!navigator.clipboard) return onToast(text, 8000);
      navigator.clipboard.writeText(text).then(() => onToast(done), () => onToast(text, 8000));
    }

    // ─── Auth Bar ───────────────────────────────────────────────
    function AppleButton({ onClick }) {
      return (
        <button className="auth-btn auth-btn-apple" onClick={onClick}>
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" /></svg>
          Sign in with Apple
        </button>
      );
    }

    // Someone who gave no name. Apple's stand-in addresses mean nothing to anyone.
    const shownAs = user => user.displayName || (user.email && !user.email.endsWith("@privaterelay.appleid.com") ? user.email : "Signed in with Apple");

    function AuthBar({ user, onAppleSignIn, card, syncStatus, onAccount, onProfile, onDiary, onRestore, onSignIn, onSignOut, authLoading, authMode, setAuthMode,
      authEmail, setAuthEmail, authPassword, setAuthPassword, authDisplayName, setAuthDisplayName,
      authError, onEmailSignIn, onEmailSignUp, onForgotPassword, hint }) {
      if (!FIREBASE_READY) return null;

      if (authLoading) {
        return (
          <div className="auth-bar">
            <div className="spinner"></div>
          </div>
        );
      }

      const field = (label, value, set, props) => (
        <input className="auth-input" placeholder={label} aria-label={label} value={value} onChange={e => set(e.target.value)} {...props} />
      );
      if (!user && authMode === "signin") {
        return (
          <form className="auth-form" onSubmit={e => { e.preventDefault(); onEmailSignIn(); }}>
            <button type="button" className="auth-back" onClick={() => setAuthMode(null)}>&larr; Back</button>
            <h3>Sign in</h3>
            {authError && <div className="auth-error" role="alert">{authError}</div>}
            {field("Email", authEmail, setAuthEmail, { type: "email", name: "email", autoComplete: "username" })}
            {field("Password", authPassword, setAuthPassword, { type: "password", name: "password", autoComplete: "current-password" })}
            <button type="submit" className="auth-form-submit">Sign in</button>
            <div className="auth-form-footer">
              <button type="button" className="auth-link" onClick={onForgotPassword}>Forgot password?</button>
            </div>
            <div className="auth-form-footer">
              Don’t have an account?{" "}
              <button type="button" className="auth-link" onClick={() => setAuthMode("signup")}>Create account</button>
            </div>
          </form>
        );
      }

      if (!user && authMode === "signup") {
        return (
          <form className="auth-form" onSubmit={e => { e.preventDefault(); onEmailSignUp(); }}>
            <button type="button" className="auth-back" onClick={() => setAuthMode(null)}>&larr; Back</button>
            <h3>Create account</h3>
            {authError && <div className="auth-error" role="alert">{authError}</div>}
            {field("Name", authDisplayName, setAuthDisplayName, { type: "text", name: "name", autoComplete: "name", maxLength: 50 })}
            {field("Email", authEmail, setAuthEmail, { type: "email", name: "email", autoComplete: "username" })}
            {field("Password (at least 6 characters)", authPassword, setAuthPassword, { type: "password", name: "password", autoComplete: "new-password" })}
            <button type="submit" className="auth-form-submit">Create account</button>
            <div className="auth-form-footer">
              Already have an account?{" "}
              <button type="button" className="auth-link" onClick={() => setAuthMode("signin")}>Sign in</button>
            </div>
          </form>
        );
      }

      if (!user) {
        return (
          <div className="auth-bar" style={{flexDirection: "column", alignItems: "stretch", gap: "8px"}}>
            {hint && <p className="auth-hint">{hint}</p>}
            <button className="auth-btn auth-btn-signin" onClick={onSignIn}>
              Sign in with Google
            </button>
            <AppleButton onClick={onAppleSignIn} />
            <div className="auth-divider">or</div>
            <button className="auth-btn auth-btn-email" onClick={() => setAuthMode("signin")}>
              Sign in with email
            </button>
          </div>
        );
      }

      const name = card ? card.displayName : shownAs(user);
      const me = <>
        <Avatar person={{ displayName: name, photoURL: user.photoURL }} size={null} className="auth-avatar" letterClass="auth-avatar-placeholder" />
        <span className="auth-name">{name}{card && <small className="person-username"> @{card.username}</small>}</span>
      </>;
      return (
        <div className="auth-bar">
          <div className="auth-sync">
            <span className={"auth-sync-dot" + (syncStatus === "synced" ? "" : " pending")}></span>{" "}
            {{ synced: "Synced", saving: "Saving\u2026", loading: "Syncing\u2026", blocked: "Sync off" }[syncStatus] || "Waiting to sync"}
          </div>
          {/* My name leads to my profile, once there is one. */}
          <div className="auth-user">{card ? <button className="auth-me" title="Your profile" onClick={onProfile}>{me}</button> : me}</div>
          {onDiary && <button className="auth-btn auth-btn-signout" onClick={onDiary}><span aria-hidden="true">&#x1F4C5;</span> Diary</button>}
          {card !== undefined && <button className="auth-btn auth-btn-signout" onClick={card ? onAccount : onRestore}>{card ? "Account" : "Backups"}</button>}
          <button className="auth-btn auth-btn-signout" onClick={onSignOut}>Sign out</button>
        </div>
      );
    }

    // ─── Backups ───────────────────────────────────────────────
    function Backups({ uid, busy, onRestore, onDelete, onClose }) {
      const [items, setItems] = useState(null);
      const [failed, setFailed] = useState(false);
      const [restoring, setRestoring] = useState(null);
      const box = usePopup(onClose);
      const load = useCallback(() => {
        let live = true;
        setFailed(false);
        cloud.listBackups(uid).then(all => { if (live) setItems(all); }, e => { console.error("Failed to load backups:", e); if (live) setFailed(true); });
        return () => { live = false; };
      }, [uid]);
      useEffect(load, [load]);
      const names = useMemo(() => backupNames((items || []).map(({ label, data }) => ({ label, savedAt: data.savedAt && data.savedAt.toDate ? data.savedAt.toDate() : null }))), [items]);
      const nameOf = ({ label }) => names.get(label);
      const holds = ({ movies = [], tvShows = [] }) => [
        movies.length && movieCount(movies.length),
        tvShows.length && `${tvShows.length} ${tvShows.length === 1 ? "show" : "shows"}`,
      ].filter(Boolean).join(", ") || "Nothing ranked";
      return (
        <div className="import-overlay" onClick={onClose}>
          <div className="import-modal" ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Backups" onClick={e => e.stopPropagation()}>
            <h3>Backups</h3>
            <p>A copy of your rankings is kept each day you use Movirank, and before a big removal such as Clear all. Restoring brings back missing titles and that copy’s order. Anything you’ve ranked since stays.</p>
            {failed && <>
              <p role="alert">Couldn’t load your backups. Check your connection and try again.</p>
              <div className="import-btns"><button className="import-btn import-btn-secondary" onClick={load}>Try again</button></div>
            </>}
            {!failed && !items && <div className="spinner"></div>}
            {items && items.length === 0 && <p>No backups yet.</p>}
            {items && items.map(item => (
              <div key={item.label} className="backup-row">
                <span>{nameOf(item)}{isBeforeRemoval(item.label) ? ", before a big removal" : ""}
                  <small>{holds(item.data)}</small></span>
                <button className="import-btn import-btn-secondary" disabled={busy} aria-label={`Restore ${nameOf(item)}`} onClick={() => setRestoring(item)}>Restore</button>
              </div>
            ))}
            <div className="import-btns"><button className="import-btn import-btn-secondary" onClick={onClose}>Close</button></div>
            {onDelete && <div className="social-links"><button className="social-danger" onClick={onDelete}>Delete account</button></div>}
          </div>
          {restoring && (
            <div onClick={e => e.stopPropagation()}>
              <ConfirmBox title={`Restore ${nameOf(restoring)}?`} yes="Restore" onYes={() => onRestore(restoring.data)} onNo={() => setRestoring(null)}>
                Missing titles come back, and your lists take that copy’s order. Nothing you’ve ranked since is removed.
              </ConfirmBox>
            </div>
          )}
        </div>
      );
    }

    // ─── Stats ─────────────────────────────────────────────────
    function StatsView({ rankedList, watchlist, isTV }) {
      const total = rankedList.length;
      const [known] = useGenreBook(rankedList, isTV);

      if (total === 0) {
        return <div className="stats-empty">Rank some {isTV ? "TV shows" : "movies"} to see your stats.</div>;
      }

      const nytSeen = rankedList.filter(m => nytRankFor(m.id, isTV)).length;
      const { watchlist: wlCount, topGenre, genres: genreSorted, decades: decadeSorted, insights } =
        computeStats(rankedList, { isTV, watchlist: (watchlist || []).length, nytSeen, known });
      const maxGenre = genreSorted[0] ? genreSorted[0][1] : 1;
      const maxDecade = decadeSorted.length ? Math.max(...decadeSorted.map(d => d[1])) : 1;

      return (
        <div className="stats-content">
          <div className="stats-cards">
            <div className="stats-card">
              <div className="stats-card-number">{total}</div>
              <div className="stats-card-label">{isTV ? "TV show" : "movie"}{total === 1 ? "" : "s"} ranked</div>
            </div>
            <div className="stats-card">
              <div className="stats-card-number">{wlCount}</div>
              <div className="stats-card-label">on your watchlist</div>
            </div>
            <div className="stats-card">
              <div className="stats-card-number stats-card-word">{topGenre}</div>
              <div className="stats-card-label">top genre</div>
            </div>
            <div className="stats-card">
              <div className="stats-card-number">{genreSorted.length}</div>
              <div className="stats-card-label">{genreSorted.length === 1 ? "genre" : "genres"}</div>
            </div>
          </div>

          <h4 className="stats-section-title">Genres</h4>
          <div className="stats-bar-chart">
            {genreSorted.slice(0, 10).map(([genre, count]) => (
              <div className="stats-bar-row" key={genre}>
                <div className="stats-bar-label">{genre}</div>
                <div className="stats-bar-track">
                  <div className="stats-bar-fill" style={{
                    width: Math.round((count / maxGenre) * 100) + "%"
                  }} />
                </div>
                <div className="stats-bar-count">{count}</div>
              </div>
            ))}
          </div>

          <h4 className="stats-section-title">By decade</h4>
          <div className="stats-bar-chart">
            {decadeSorted.map(([decade, count]) => (
              <div className="stats-bar-row" key={decade}>
                <div className="stats-bar-label">{decade}</div>
                <div className="stats-bar-track">
                  <div className="stats-bar-fill" style={{
                    width: Math.round((count / maxDecade) * 100) + "%"
                  }} />
                </div>
                <div className="stats-bar-count">{count}</div>
              </div>
            ))}
          </div>

          {insights.length > 0 && (
            <>
              <h4 className="stats-section-title">Insights</h4>
              <div className="stats-insights">
                {insights.map((ins, i) => (
                  <div className="stats-insight" key={i}>
                    <span className="stats-insight-icon" aria-hidden="true">{ins.icon}</span>
                    <span>{ins.text}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      );
    }

    // ─── Toast ──────────────────────────────────────────────────
    // The outer element is always there, or screen readers wouldn't notice a message.
    function Toast({ message, actionLabel, onAction, secondLabel, onSecond, thirdLabel, onThird, diaryLabel, onDiary }) {
      return (
        <div role="status">
          {message && (
            <div className="toast">
              <span className="toast-text">{message}</span>
              {(actionLabel || secondLabel || thirdLabel || diaryLabel) && (
                <span className="toast-actions">
                  {actionLabel && onAction && <button className="toast-action" onClick={onAction}>{actionLabel}</button>}
                  {diaryLabel && <button className="toast-action" onClick={onDiary}>{diaryLabel}</button>}
                  {secondLabel && onSecond && <button className="toast-action" onClick={onSecond}>{secondLabel}</button>}
                  {thirdLabel && onThird && <button className="toast-action" onClick={onThird}>{thirdLabel}</button>}
                </span>
              )}
            </div>
          )}
        </div>
      );
    }

    // ─── Share Card ─────────────────────────────────────────────
    // Renders the canvas card off-screen, then hands the resulting blob to the
    // share sheet / clipboard / download. Pre-rendering on open is required,
    // not an optimisation: navigator.share on iOS must be reached from the
    // click handler without an intervening await.
    function ShareCard({ item, user, card, isPrivate, onClose, onToast, onMakePublic }) {
      var [format, setFormat] = useState(function() {
        try { return localStorage.getItem("movi-share-format") === "story" ? "story" : "feed"; }
        catch (e) { return "feed"; }
      });
      var [previewUrl, setPreviewUrl] = useState(null);
      var [busy, setBusy] = useState(false);
      var [error, setError] = useState(null);
      var blobRef = useRef(null);
      var canvasRef = useRef(null);

      var canShareFiles = typeof navigator !== "undefined" && !!navigator.canShare && !!navigator.share;
      var canCopyImage = typeof ClipboardItem !== "undefined" &&
        typeof navigator !== "undefined" && !!navigator.clipboard && !!navigator.clipboard.write;

      // The name set in Movirank. None rather than an email address.
      var name = card ? card.displayName : null;
      var dialog = useDialog(!!item, onClose, "Share your ranking");

      useEffect(function() {
        try { localStorage.setItem("movi-share-format", format); } catch (e) {}
      }, [format]);

      useEffect(function() {
        if (!item) { setPreviewUrl(null); blobRef.current = null; canvasRef.current = null; return; }
        var cancelled = false;
        var url = null;
        setBusy(true);
        setError(null);
        renderShareCard({
          movie: item.movie, rank: item.rank, total: item.total, score: item.score,
          isTV: item.isTV, above: item.above, below: item.below,
          displayName: name, format: format,
        }).then(function(canvas) {
          if (cancelled) return;
          canvasRef.current = canvas;
          // A tainted canvas throws here, which the catch below turns into a
          // visible message rather than a modal stuck on "Building…".
          return new Promise(function(res) { canvas.toBlob(res, "image/jpeg", 0.92); });
        }).then(function(blob) {
          if (cancelled) return;
          if (!blob) { setError("Couldn’t build the card. Check your connection and try again."); setBusy(false); return; }
          blobRef.current = blob;
          url = URL.createObjectURL(blob);
          setPreviewUrl(url);
          setBusy(false);
        }).catch(function(e) {
          if (cancelled) return;
          console.error("Share card render failed:", e);
          setError("Couldn’t build the card. Check your connection and try again.");
          setBusy(false);
        });
        return function() {
          cancelled = true;
          if (url) URL.revokeObjectURL(url);
        };
      }, [item, format, name]);

      if (!item) return null;

      var link = rankingsLink({ username: card && card.username, uid: user && user.uid, isPrivate: isPrivate, isTV: item.isTV });
      var caption = shareCaption(item, name, link);
      var fileName = "movirank-" + String(item.movie.title || "card").toLowerCase()
        .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) + "-" + item.rank + ".jpg";

      function shareFile() {
        if (!blobRef.current) return false;
        var file = new File([blobRef.current], fileName, { type: "image/jpeg" });
        // files + text only: passing url as well makes iOS drop the file for
        // some share targets.
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], text: caption }).catch(function() {});
          return true;
        }
        return false;
      }

      function downloadImage() {
        if (!previewUrl) return;
        var a = document.createElement("a");
        if (!("download" in a)) { window.open(previewUrl, "_blank"); return; }
        a.href = previewUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }

      function copyCaption() {
        if (!navigator.clipboard) { onToast("Caption: " + caption); return; }
        navigator.clipboard.writeText(caption)
          .then(function() { onToast("Caption copied"); })
          .catch(function() { onToast("Couldn’t copy the caption. Select it below and copy it by hand."); });
      }

      function copyCaptionSilently() {
        if (navigator.clipboard) navigator.clipboard.writeText(caption).catch(function() {});
      }

      function handleInstagram() {
        if (shareFile()) return;
        downloadImage();
        copyCaptionSilently();
        onToast("Image saved and caption copied. Post it from Instagram on your phone.", 5000);
      }

      function handleX() {
        // The share sheet is the only route that carries the image into the
        // installed X app. The web intent opens a logged-out browser session
        // instead of handing off, and twitter:// URLs cannot attach a file —
        // so on mobile the sheet wins, and the intent is the desktop fallback.
        if (shareFile()) return;
        downloadImage();
        copyCaptionSilently();
        window.open("https://x.com/intent/post?text=" + encodeURIComponent(caption), "_blank", "noopener");
        onToast("Image saved. Add it to your post on X.", 5000);
      }

      function handleCopyImage() {
        if (!canvasRef.current) return;
        // The promise must be handed to ClipboardItem synchronously or Safari
        // treats the write as detached from the user gesture.
        var png = new Promise(function(res) { canvasRef.current.toBlob(res, "image/png"); });
        navigator.clipboard.write([new ClipboardItem({ "image/png": png })])
          .then(function() { onToast("Image copied"); })
          .catch(function() { onToast("Couldn’t copy the image. Save it instead."); });
      }

      return (
        <div className="sharecard-overlay" {...dialog.backdrop}>
          <div className="sharecard-modal" {...dialog.box}>
            <button className="sharecard-close" onClick={onClose} aria-label="Close">&times;</button>
            <h3 className="sharecard-title">Share your ranking</h3>

            <div className="sharecard-formats">
              <button className={"sharecard-pill" + (format === "feed" ? " active" : "")} aria-pressed={format === "feed"}
                onClick={function() { setFormat("feed"); }}>Feed 4:5</button>
              <button className={"sharecard-pill" + (format === "story" ? " active" : "")} aria-pressed={format === "story"}
                onClick={function() { setFormat("story"); }}>Story 9:16</button>
            </div>

            <div className={"sharecard-preview" + (format === "story" ? " story" : "")}>
              {error ? (
                <div className="sharecard-status" role="alert">{error}</div>
              ) : previewUrl ? (
                <img src={previewUrl} alt={"Card: " + item.movie.title + ", number " + item.rank + " of " + item.total + ", score " + item.score.toFixed(1)} />
              ) : (
                <div className="sharecard-status">Building your card…</div>
              )}
            </div>

            {user && isPrivate && (
              <div className="sharecard-note">
                Your account is private, so the caption links to movirank.com instead of your list.
                {onMakePublic && (
                  <button className="sharecard-note-btn" onClick={onMakePublic}>Make public</button>
                )}
              </div>
            )}
            {!user && (
              <div className="sharecard-note">
                Sign in to link people straight to your own list.
              </div>
            )}

            <div className="sharecard-actions">
              {canShareFiles && (
                <button className="sharecard-btn primary" disabled={busy || !previewUrl}
                  onClick={function() { if (!shareFile()) handleInstagram(); }}>
                  <span aria-hidden="true">&#x2934;</span> Share
                </button>
              )}
              <button className="sharecard-btn ig" disabled={busy || !previewUrl} onClick={handleInstagram}>
                <span aria-hidden="true">&#x1F4F7;</span> {canShareFiles ? "Instagram" : "Save for Instagram"}
              </button>
              <button className="sharecard-btn" disabled={busy || !previewUrl} onClick={handleX}>
                <span aria-hidden="true">&#x1D54F;</span> Post on X
              </button>
              <button className="sharecard-btn" disabled={busy || !previewUrl} onClick={downloadImage}>
                <span aria-hidden="true">&#x2B07;</span> Save image
              </button>
              {canCopyImage && (
                <button className="sharecard-btn" disabled={busy || !previewUrl} onClick={handleCopyImage}>
                  <span aria-hidden="true">&#x1F5BC;</span> Copy image
                </button>
              )}
              <button className="sharecard-btn" onClick={copyCaption}>
                <span aria-hidden="true">&#x1F4CB;</span> Copy caption
              </button>
            </div>

            <div className="sharecard-caption">{caption}</div>
          </div>
        </div>
      );
    }

    // Loads a title's TMDB record: credits and overview, plus the basics a title
    // page needs when the title isn't in the local catalog. `missing` means TMDB has no
    // such title; `failed` that it couldn't be asked.
    function useTmdbDetail(id, isTV) {
      const [state, setState] = useState({ detail: null, loading: id != null, failed: false, missing: false });
      const [again, setAgain] = useState(0);

      useEffect(function() {
        // Only fetch for real TMDB IDs (not custom entries)
        const canAsk = id != null && !!TMDB_API_KEY && !isCustomTitle(id);
        setState({ detail: null, loading: canAsk, failed: false, missing: false });
        if (!canAsk) return;
        let live = true; // until another title is opened
        askTMDB(`${isTV ? "tv" : "movie"}/${id}`, { append_to_response: "credits,watch/providers" }).then(data => {
          const region = watchRegion(navigator.language);
          const detail = {
            ...parseTitle(data, { isTV, genres: isTV ? TV_GENRE_MAP : GENRE_MAP }),
            region, watch: watchOptions(data["watch/providers"] && data["watch/providers"].results, region),
          };
          if (live) setState({ detail, loading: false, failed: false, missing: false });
        }).catch(e => {
          if (live) setState({ detail: null, loading: false, failed: e.status !== 404, missing: e.status === 404 });
        });
        return function() { live = false; };
      }, [id, isTV, again]);

      return { ...state, retry: () => setAgain(n => n + 1) };
    }

    // Which services have a title in this country. TMDB gets the list from
    // JustWatch, whose terms ask for the credit underneath.
    function WhereToWatch({ options, region }) {
      if (!options) return null;
      var country = countryName(region);
      var heading = country ? "Where to watch in " + country : "Where to watch";
      var rows = [["Stream", options.stream], ["Free", options.free], ["Rent or buy", options.buy]];
      return (
        <section className="watch" aria-label={heading}>
          <h3 className="watch-heading">{heading}</h3>
          {rows.map(function(r) {
            if (!r[1].length) return null;
            return (
              <div className="watch-row" key={r[0]}>
                <span className="movie-detail-meta-label">{r[0]}</span>
                <div className="watch-logos">
                  {r[1].slice(0, 12).map(function(p) {
                    return p.logo
                      ? <img key={p.id} className="watch-logo" loading="lazy" src={"https://image.tmdb.org/t/p/w92" + p.logo} alt={p.name} title={p.name} />
                      : <span key={p.id} className="watch-logo watch-logo-name">{p.name}</span>;
                  })}
                </div>
              </div>
            );
          })}
          <div className="watch-credit">
            {options.link && <><a href={options.link} target="_blank" rel="noopener noreferrer">Prices and links on TMDB</a>{" · "}</>}
            Streaming data from JustWatch
          </div>
        </section>
      );
    }

    // A title as a list would keep it. A post or a diary entry has only its name and
    // poster, so the rest comes from TMDB or the local catalog; null until it's known.
    function wholeTitle(movie, detail, isTV) {
      if (movie.genre || isCustomTitle(movie.id)) return movie;
      if (detail) return { id: movie.id, title: detail.title || movie.title, year: detail.year, genre: detail.genre, poster: detail.poster || movie.poster || null, rating: detail.rating };
      return (isTV ? TV_DB : MOVIE_DB).find(m => m.id === movie.id) || null;
    }

    // What the title's page and its details window both say about it.
    function TitleStanding({ id, isTV, detail, rankIndex, total }) {
      var score = rankIndex >= 0 ? getScore(rankIndex, total) : null;
      var nytRank = nytRankFor(id, isTV);
      return (
        <>
          {detail && detail.rating && (
            <div className="movie-detail-rating">
              <span className="tmdb-star" aria-hidden="true">&#x2605;</span> {detail.rating.toFixed(1)}/10 on TMDB
            </div>
          )}
          {score !== null && (
            <div className="movie-detail-rank">
              <strong>#{rankIndex + 1}</strong> of {total} in your ranking
              {" · "}
              <span className={scoreClass(score)}><strong>{score.toFixed(1)}</strong></span>
            </div>
          )}
          {nytRank && (
            <div className="movie-detail-nyt">
              #{nytRank} on NYT’s {NYT_LIST_INFO[isTV ? "tv" : "movie"].name}
            </div>
          )}
        </>
      );
    }

    function TitleAbout({ tmdb, isTV, overviewClass }) {
      var detail = tmdb.detail;
      if (tmdb.loading) return <div className="movie-detail-loading" role="status">Loading details…</div>;
      if (tmdb.failed) {
        return (
          <div className="movie-detail-loading" role="status">
            Couldn’t load the description. Check your connection and try again.
            <div><button type="button" className="title-page-btn" onClick={tmdb.retry}>Try again</button></div>
          </div>
        );
      }
      if (!detail) return null;
      return (
        <>
          {detail.overview && <p className={overviewClass}>{detail.overview}</p>}
          {(detail.makers.length > 0 || detail.cast.length > 0) && (
            <div className="movie-detail-meta">
              {detail.makers.length > 0 && (
                <div className="movie-detail-meta-row">
                  <span className="movie-detail-meta-label">{isTV ? "Created by" : detail.makers.length > 1 ? "Directors" : "Director"}</span>
                  {detail.makers.join(", ")}
                </div>
              )}
              {detail.cast.length > 0 && (
                <div className="movie-detail-meta-row">
                  <span className="movie-detail-meta-label">Cast</span>
                  {detail.cast.join(", ")}
                </div>
              )}
            </div>
          )}
          <WhereToWatch options={detail.watch} region={detail.region} />
        </>
      );
    }

    // A movie or show's own shareable page.
    function TitlePage({ id, isTV, rankedList, watchlistIds, onRank, onWatchlist, onRerank, onShareCard, onToast, onHome, ctx }) {
      var catalogEntry = useMemo(function() {
        return (isTV ? TV_DB : MOVIE_DB).find(function(m) { return m.id === id; }) || null;
      }, [id, isTV]);
      var tmdb = useTmdbDetail(id, isTV);
      var detail = tmdb.detail;

      var rankIndex = rankedList.findIndex(function(m) { return m.id === id; });
      var isRanked = rankIndex >= 0;
      var movie = isRanked ? rankedList[rankIndex] : catalogEntry;
      if (!movie && detail && detail.title) movie = wholeTitle({ id: id }, detail, isTV);

      var pageTitle = movie ? movie.title + (movie.year ? " (" + movie.year + ")" : "") + " · Movirank" : null;
      useEffect(function() {
        if (!pageTitle) return;
        var previous = document.title;
        document.title = pageTitle;
        return function() { document.title = previous; };
      }, [pageTitle]);

      if (!movie) {
        return (
          <main className="title-page">
            <button className="title-page-back" onClick={onHome}>&larr; Back to Movirank</button>
            <div className="title-page-status" role="status">
              {tmdb.loading ? "Loading…" : tmdb.failed ? "Couldn’t load this title. Check your connection and try again." : "We couldn’t find that title."}
              {tmdb.failed && <p><button className="title-page-btn" onClick={tmdb.retry}>Try again</button></p>}
            </div>
          </main>
        );
      }

      var onWatchlistAlready = watchlistIds.has(id);
      return (
        <main className="title-page">
          <button className="title-page-back" onClick={onHome}>&larr; Back to Movirank</button>
          <article className="title-page-card">
            <Poster poster={movie.poster || (detail && detail.poster)} title={movie.title} size="xl" className="title-page-poster" />
            <div className="title-page-info">
              <h1 className="title-page-title">{movie.title}</h1>
              <div className="title-page-facts">{titleFacts(movie, detail)}</div>
              <TitleStanding id={id} isTV={isTV} detail={detail} rankIndex={rankIndex} total={rankedList.length} />
              <TitleAbout tmdb={tmdb} isTV={isTV} overviewClass="title-page-overview" />
              <div className="title-page-actions">
                {isRanked ? (
                  <>
                    <button className="title-page-btn primary" onClick={function() { onShareCard(movie, isTV); }}>Share card</button>
                    <button className="title-page-btn" onClick={function() { onRerank(movie); }}>Re-rank</button>
                  </>
                ) : (
                  <>
                    <button className="title-page-btn primary" onClick={function() { onRank(movie); }}>Rank it</button>
                    <button className="title-page-btn" disabled={onWatchlistAlready} onClick={function() { onWatchlist(movie); }}>
                      {onWatchlistAlready ? "On your watchlist" : "Add to watchlist"}
                    </button>
                  </>
                )}
                <button className="title-page-btn" onClick={function() { copyTitleLink(id, isTV, onToast); }}>Copy link</button>
              </div>
            </div>
          </article>
          {/* Afresh for each account: what one could see isn't for the next. */}
          {ctx && <TitleDiary key={"d" + ctx.uid + (isTV ? "t" : "m") + movie.id} ctx={ctx} movie={movie} isTV={isTV} />}
          {ctx && <TitleReviews key={ctx.uid + (isTV ? "t" : "m") + movie.id} ctx={ctx} movie={movie} isTV={isTV} myRank={isRanked ? rankIndex + 1 : null} timeAgo={timeAgo} />}
        </main>
      );
    }

    function MovieDetail({ movie: opened, onClose, onRank, onWatchlist, onRerank, onRemove, rankedList, watchlistIds, isTV, onShareCard, onToast, ctx, writeReview }) {
      var tmdb = useTmdbDetail(opened ? opened.id : null, isTV);
      var dialog = useDialog(!!opened, onClose, opened ? opened.title : "");
      // onClose asks before dropping an unsaved review, and says whether it closed.
      function leaveTo(next) { if (onClose()) next(); }

      if (!opened) return null;
      var detail = tmdb.detail;
      var rankIndex = rankedList.findIndex(function(m) { return m.id === opened.id; });
      var isRanked = rankIndex >= 0;
      var whole = isRanked ? rankedList[rankIndex] : wholeTitle(opened, detail, isTV);
      var movie = whole || opened;
      var poster = movie.poster || (detail && detail.poster);
      var onWatchlistAlready = watchlistIds.has(movie.id);
      return (
        <div className="movie-detail-overlay" {...dialog.backdrop}>
          <div className="movie-detail-box" {...dialog.box}>
            <button className="movie-detail-close" aria-label="Close" onClick={onClose}>&#x2715;</button>
            <Poster inView poster={poster} title={movie.title} className="movie-detail-poster" />
            <div className="movie-detail-info">
              <h2 className="movie-detail-title">{movie.title}</h2>
              <div className="movie-detail-year">{titleFacts(movie, detail)}</div>
              <TitleStanding id={movie.id} isTV={isTV} detail={detail} rankIndex={rankIndex} total={rankedList.length} />
              <TitleAbout tmdb={tmdb} isTV={isTV} overviewClass="movie-detail-overview" />
            </div>
            {!isCustomTitle(movie.id) && (
              <div className="movie-detail-links">
                <a href={titlePath(movie.id, isTV)}>Open page</a>
                <button onClick={function() { copyTitleLink(movie.id, isTV, onToast); }}>Copy link</button>
              </div>
            )}
            {isRanked ? (
              <div className="movie-detail-actions">
                <button className="movie-detail-sharecard" onClick={function() { leaveTo(function() { onShareCard(movie, isTV); }); }}>
                  Share card
                </button>
                <button className="movie-detail-rerank" onClick={function() { leaveTo(function() { onRerank(movie); }); }}>
                  Re-rank
                </button>
                {/* onRemove asks first, and closes this if the answer is yes. */}
                <button className="movie-detail-remove" onClick={function() { onRemove(movie.id); }}>
                  Remove
                </button>
              </div>
            ) : (
              <div className="movie-detail-actions">
                <button className="movie-detail-rerank" disabled={!whole} onClick={function() { leaveTo(function() { onRank(whole); }); }}>Rank it</button>
                <button className="movie-detail-sharecard" disabled={!whole || onWatchlistAlready} onClick={function() { onWatchlist(whole); }}>
                  {onWatchlistAlready ? "On your watchlist" : "Add to watchlist"}
                </button>
              </div>
            )}
            {ctx && (
              <div className="movie-detail-reviews">
                <TitleDiary key={"d" + ctx.uid + (isTV ? "t" : "m") + movie.id} ctx={ctx} movie={movie} isTV={isTV} />
                <TitleReviews key={ctx.uid + (isTV ? "t" : "m") + movie.id} ctx={ctx} movie={movie} isTV={isTV} myRank={isRanked ? rankIndex + 1 : null}
                  startWriting={writeReview} timeAgo={timeAgo} />
              </div>
            )}
          </div>
        </div>
      );
    }

    // The logo, which leads home, and a line about what's here.
    function SiteHeader({ isTV, onHome, isHeading, children }) {
      const Wordmark = isHeading ? "h1" : "div";
      const frame = (n, active) => (
        <span className={"logo-frame" + (active ? " active" : "")}>
          <span className="sprocket sprocket-top"></span><span className="frame-num">{n}</span><span className="sprocket sprocket-bot"></span>
        </span>
      );
      return (
        <div className="header">
          <button type="button" className="logo-strip" onClick={onHome} aria-label="Movirank home">{frame(3)}{frame(1, true)}{frame(2)}</button>
          <Wordmark className="logo-wordmark">Movirank</Wordmark>
          <div className="logo-tv-sub">Television</div>
          <p>{children}</p>
          <AppStoreBadge />
        </div>
      );
    }

    function Footer() {
      return (
        <footer className="site-footer">
          <div>a website by Axel Hufford &middot; <a href="https://axelhufford.com" target="_blank" rel="noopener noreferrer">axelhufford.com</a></div>
          <a className="site-footer-tmdb" href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer">
            <img loading="lazy" src="https://www.themoviedb.org/assets/v4/logos/v2/blue_square_1-5bdc75aaebeb75dc7ae79426ddd9be3b2be1e342510f8202baf6bffa71d7f5c4.svg" alt="TMDB" />
            Data provided by TMDB
          </a>
          <div><a href="/how-it-works">How it works</a> &middot; <a href="/iphone">iPhone app</a> &middot; <a href="/privacy">Privacy</a> &middot; <a href="/support">Support</a></div>
          <small>This product uses the TMDB API but is not endorsed or certified by TMDB.</small>
        </footer>
      );
    }

    // Shows the mode you'd switch to: a moon in light mode, a sun in night mode.
    function ThemeToggle({ nightMode, onToggle }) {
      var label = nightMode ? "Switch to light mode" : "Switch to dark mode";
      return (
        <button className="theme-toggle" onClick={onToggle} title={label} aria-label={label}>
          {nightMode ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
            </svg>
          )}
        </button>
      );
    }

    const SIGNED_IN = "Signed in. Your rankings will be saved to your account.";

    // ─── App ────────────────────────────────────────────────────
    function App() {
      // Non-null while showing a title's own page (/movie/<id> or /tv/<id>).
      const [titleRoute, setTitleRoute] = useState(readTitleRoute);
      const [mode, setMode] = useState(() => {
        if (titleRoute) return titleRoute.isTV ? "tv" : "movies";
        const params = new URLSearchParams(window.location.search);
        return params.get("type") === "tv" ? "tv" : "movies";
      });
      // Light is the default. The old "movi-daymode" key was written on every
      // load, so it can't tell a deliberate dark choice from the old default;
      // it is ignored and only an explicit toggle is remembered.
      const [nightMode, setNightMode] = useState(() => browserStore.get("movi-theme") === "dark");
      const [isPrivate, setIsPrivate] = useState(() => browserStore.get("movi-private") === "true");
      // The lists as this tab last read or wrote them in the browser, as text.
      const storedTexts = useRef(null);
      if (!storedTexts.current) storedTexts.current = Object.fromEntries(Object.entries(LIST_KEYS).map(([name, key]) => [name, browserStore.get(key)]));
      const firstList = name => () => parseList(storedTexts.current[name]) || [];
      const [rankedList, setRankedList] = useState(firstList("movies"));
      const [tvRankedList, setTvRankedList] = useState(firstList("tvShows"));
      const [watchlist, setWatchlist] = useState(firstList("watchlist"));
      const [tvWatchlist, setTvWatchlist] = useState(firstList("tvWatchlist"));
      const setList = { movies: setRankedList, tvShows: setTvRankedList, watchlist: setWatchlist, tvWatchlist: setTvWatchlist };
      const [session, setSession] = useState(null);
      const [tvSession, setTvSession] = useState(null);
      const [toast, setToast] = useState("");
      // The ranking that just completed, offered via the toast action pill.
      const [justRanked, setJustRanked] = useState(null);
      // What the message on screen offers, for work that finishes after it was shown.
      const offered = useRef(null);
      // A ranking to explain the diary for, and one whose watch is being added or changed.
      const [explaining, setExplaining] = useState(null);
      const [diaryFor, setDiaryFor] = useState(null);
      // Non-null while the share modal is open; same shape as justRanked.
      const [shareCard, setShareCard] = useState(null);
      const [details, setDetails] = useState(null); // { movie, isTV }, for the window about a title
      // The title whose details open straight to writing a review.
      const [reviewFor, setReviewFor] = useState(null);
      const [showImport, setShowImport] = useState(false);
      const [lastImport, setLastImport] = useState(readImport);
      // What is being asked about: a title to remove, or going public.
      const [removing, setRemoving] = useState(null);
      const [goingPublic, setGoingPublic] = useState(false);
      const [showBackups, setShowBackups] = useState(false);
      const [showDelete, setShowDelete] = useState(false);
      const [addApple, setAddApple] = useState(false);
      const [user, setUser] = useState(null);
      const [authLoading, setAuthLoading] = useState(FIREBASE_READY);
      const [authMode, setAuthMode] = useState(null); // null, "signin", "signup"
      const [authEmail, setAuthEmail] = useState("");
      const [authPassword, setAuthPassword] = useState("");
      const [authDisplayName, setAuthDisplayName] = useState("");
      const [authError, setAuthError] = useState("");
      const [tab, setTab] = useState("rank"); // "rank", "community"
      const [viewingUid, setViewingUid] = useState(null);
      const [comparing, setComparing] = useState(null); // { name, isTV }, at /compare/<username>
      const [diaryOpen, setDiaryOpen] = useState(FIREBASE_READY && isDiaryRoute()); // my whole diary, at /?diary
      // While finding whose /u/<username> an address is: { name, failed }.
      const [finding, setFinding] = useState(null);
      // Why someone was sent to sign in: { text }.
      const [askedToSignIn, setAskedToSignIn] = useState(null);
      const [showAccount, setShowAccount] = useState(false);
      const [showInvite, setShowInvite] = useState(false);
      const [pickUsername, setPickUsername] = useState(null); // null, or why
      const [syncStatus, setSyncStatus] = useState("synced");
      const account = useSocial(social, user, syncStatus === "synced");
      myCard = account.card || null;
      const { connections } = account;
      // What this device had seen of new followers, as of this visit.
      const seenKey = user ? "movi-seen-follows-" + user.uid : null;
      const [seenAt, setSeenAt] = useState(Infinity);
      const [countedAt, setCountedAt] = useState(0);
      const [statsOpen, setStatsOpen] = useState(false);
      const syncHandlers = useRef({});
      // Local lists and the cloud profile, kept in step (src/core/sync.mjs).
      const [sync] = useState(() => db && createSync({
        backend: cloud,
        storage: {
          get: k => localStorage.getItem(k),
          set: (k, v) => localStorage.setItem(k, v),
          remove: k => localStorage.removeItem(k),
        },
        library: { movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist, isPrivate },
        // `seen` is what the engine last knew. An edit React has queued since
        // then is kept, moved onto the new list. `replace` is a different
        // account's lists, which share nothing with what was here.
        onLibrary: (next, seen, replace, stands, away) => {
          if (replace) {
            setRough(readRough(null)); // it was about the other lists
            return changeLists(next, stands, away);
          }
          const apply = (set, name) => set(prev => rebaseList(seen[name], prev, next[name], sync.removedIds()[name]));
          apply(setRankedList, "movies");
          apply(setTvRankedList, "tvShows");
          apply(setWatchlist, "watchlist");
          apply(setTvWatchlist, "tvWatchlist");
          // At once, as the note of whose lists these are is: another tab may read both now.
          if (next.isPrivate !== seen.isPrivate) browserStore.set("movi-private", next.isPrivate ? "true" : "false");
          setIsPrivate(prev => prev === seen.isPrivate ? next.isPrivate : prev);
        },
        onSaved: info => writeActivity(auth.currentUser, info),
        onStatus: (state, error) => syncHandlers.current.status(state, error),
      }));
      const toastTimerRef = useRef(null);

      // Places that are a guess (src/core/checks.mjs), and how to place the next title.
      const [rough, setRough] = useState(() => readRough(browserStore.get("movi-rough")));
      useEffect(() => { browserStore.set("movi-rough", JSON.stringify(rough)); }, [rough]);
      const noteRough = (useTV, id, isRough) => setRough(prev => markRough(prev, useTV ? "tvShows" : "movies", id, isRough));
      const [quick, setQuick] = useState(() => browserStore.get("movi-quick") === "true");

      // Titles only leave a list through here; anything else that goes missing is
      // put back by the next sync.
      function recordRemoved(name, ids) { if (sync) sync.removed(name, ids); }
      const idsNotIn = (list, kept) => {
        const keep = new Set(kept.map(m => m.id));
        return list.filter(m => !keep.has(m.id)).map(m => m.id);
      };

      const tellFailed = e => { console.error(e); showToast("That didn’t work. Check your connection and try again."); };
      const act = {
        follow: p => social.follow(user.uid, p.uid).then(s => showToast(s === "active" ? `Following ${p.displayName}` : `Asked to follow ${p.displayName}`), tellFailed),
        unfollow: p => social.unfollow(user.uid, p.uid).catch(tellFailed),
        approve: p => social.approve(user.uid, p.uid).then(() => showToast(`${p.displayName} now follows you`), tellFailed),
        removeFollower: (p, declined) => social.removeFollower(user.uid, p.uid).then(() => showToast(declined ? "Request declined" : `${p.displayName} no longer follows you`), tellFailed),
        block: p => social.block(user.uid, p.uid, connections).then(() => showToast(`Blocked ${p.displayName}`), tellFailed),
        unblock: p => social.unblock(user.uid, p.uid).then(() => showToast(`Unblocked ${p.displayName}`), tellFailed),
      };
      const needUsername = () => {
        if (account.card) return false;
        if (account.card === null) setPickUsername("Pick a username so people know who’s following them.");
        return true;
      };
      // Who I am on what I post.
      const identity = () => ({ displayName: (account.card && account.card.displayName) || (user && user.displayName) || "Anonymous", photoURL: (user && user.photoURL) || null });
      const ctx = { social, uid: account.uid, leaveOut, connections, act, needUsername, toast: showToast, onSignIn: askToSignIn, onViewProfile: handleViewProfile,
        identity, isPrivate };
      const activity = useActivity(ctx, !!account.card);

      useEffect(() => {
        if (!seenKey) return;
        let at = 0;
        try { at = Number(localStorage.getItem(seenKey)) || 0; } catch { /* private window */ }
        // A first visit has nothing "new": everyone is.
        setSeenAt(at || Date.now());
        if (!at) try { localStorage.setItem(seenKey, String(Date.now())); } catch { /* private window */ }
      }, [seenKey]);
      // Followers dismissed from the "New followers" list here, with when each had
      // followed: someone who follows again later shows up again.
      const dismissKey = user ? "movi-dismissed-follows-" + user.uid : null;
      const [dismissedFollowers, setDismissedFollowers] = useState({});
      useEffect(() => {
        let stored = {};
        try { stored = JSON.parse(dismissKey && localStorage.getItem(dismissKey)) || {}; } catch { /* unreadable: none */ }
        setDismissedFollowers(stored);
      }, [dismissKey]);
      function dismissFollower(uid) {
        const at = connections.followers.get(uid);
        if (!dismissKey || !at) return;
        // Only people who still follow are worth remembering.
        const next = Object.fromEntries(Object.entries({ ...dismissedFollowers, [uid]: at }).filter(([u]) => connections.followers.has(u)));
        setDismissedFollowers(next);
        try { localStorage.setItem(dismissKey, JSON.stringify(next)); } catch { /* private window */ }
      }
      function seeAllFollowers() {
        if (!seenKey) return;
        // Up to the newest follow too, in case the server's clock runs ahead of this one.
        const now = Math.max(Date.now(), ...connections.followers.values());
        setSeenAt(now);
        setCountedAt(now);
        try { localStorage.setItem(seenKey, String(now)); } catch { /* private window */ }
      }
      const newFollowers = [...connections.followers].filter(([u, at]) => at > Math.max(seenAt, countedAt) && !(dismissedFollowers[u] >= at)).length;
      const feedCount = connections.requests.size + newFollowers + activity.freshLikes;

      // Ask a new account for a username, once per visit
      useEffect(() => {
        if (account.card !== null || !user || syncStatus !== "synced") return;
        try { if (sessionStorage.getItem("movi-username-later") === user.uid) return; } catch { /* private window */ }
        setPickUsername("");
      }, [account.card, user, syncStatus]);

      // Whether the lists here are the account's, all saved. Not once syncing has stopped,
      // as when signing out or deleting: the page is emptied then, and that says nothing
      // about the account.
      const isSettled = () => syncStatus === "synced" && sync._state().ready && !sync.pending();

      // Once saved: the card matches the lists, older posts match the privacy
      // setting, and going public lets waiting requests in.
      const settledRef = useRef("");
      useEffect(() => {
        if (!user || account.card === undefined || !connections.ready || !isSettled()) return;
        const key = user.uid + isPrivate;
        const library = { movies: rankedList, tvShows: tvRankedList };
        if (account.card) social.refreshCard(account.card, library, isPrivate).then(changed => { if (changed) account.reloadCard(); }, e => console.error("Card not updated:", e));
        if (settledRef.current === key) return;
        settledRef.current = key;
        social.matchPostsToPrivacy(user.uid, isPrivate).catch(e => { settledRef.current = ""; console.error("Older posts not updated:", e); });
        if (!isPrivate && connections.requests.size) social.approveAll(user.uid, [...connections.requests.keys()]).catch(e => console.error(e));
      }, [user, account.card, connections.ready, syncStatus, isPrivate]);

      // Reviews show where I rank their titles now, so once the lists are saved the
      // ranks on my reviews follow them.
      useEffect(() => {
        if (!user || !account.card || !isSettled()) return;
        const timer = setTimeout(() => {
          social.moveReviewRanks(user.uid, { movies: rankedList, tvShows: tvRankedList }).catch(e => console.error("Review ranks not updated:", e));
        }, 4000);
        return () => clearTimeout(timer);
      }, [user, account.card, syncStatus, rankedList, tvRankedList]);

      // A title's page is about its own kind, whichever was last looked at.
      const isTV = titleRoute && !viewingUid && !diaryOpen ? titleRoute.isTV : mode === "tv";
      const activeList = isTV ? tvRankedList : rankedList;
      const setActiveList = isTV ? setTvRankedList : setRankedList;
      const activeSession = tvSession || session; // whatever page is behind it
      const openDetails = (movie, tv = isTV) => setDetails({ movie, isTV: tv });
      const rankedIds = new Set(rankedList.map(m => m.id));
      const tvRankedIds = new Set(tvRankedList.map(m => m.id));
      const activeIds = isTV ? tvRankedIds : rankedIds;
      const activeWatchlist = isTV ? tvWatchlist : watchlist;
      const setActiveWatchlist = isTV ? setTvWatchlist : setWatchlist;
      const watchlistIds = new Set(watchlist.map(m => m.id));
      const tvWatchlistIds = new Set(tvWatchlist.map(m => m.id));
      const activeWatchlistIds = isTV ? tvWatchlistIds : watchlistIds;

      // Apply theme to body background (the overscroll area outside the app).
      // Mirrors the body:has() rules in index.html for browsers without :has().
      useEffect(() => {
        document.body.style.background = "";
        document.body.style.backgroundColor = nightMode
          ? (isTV ? "#0D120F" : "#0F0E0D")
          : (isTV ? "#EEF0E5" : "#F5EFE4");
      }, [isTV, nightMode]);

      function toggleNightMode() {
        const next = !nightMode;
        browserStore.set("movi-theme", next ? "dark" : "light");
        setNightMode(next);
      }

      // Backfill TMDB ratings for movies/shows missing them
      async function backfillRatings(list, setList, type) {
        // Clean up any "Critically Acclaimed" that was previously appended to genres
        const needsCleanup = list.some(m => m.genre && m.genre.includes("Critically Acclaimed"));
        if (needsCleanup) {
          setList(prev => prev.map(m => m.genre && m.genre.includes("Critically Acclaimed")
            ? { ...m, genre: m.genre.replace(/, Critically Acclaimed/g, "").replace(/Critically Acclaimed,?\s*/g, "").trim() }
            : m
          ));
        }

        // Custom entries have no TMDB id — fetching them would 404 on every load
        const needsRating = list.filter(m => m.rating == null
          && !(typeof m.id === "string" && m.id.indexOf("custom_") === 0));
        console.log("[Backfill]", type, "needs rating:", needsRating.length, "of", list.length);

        // Fetch ratings for movies that don't have them yet
        if (needsRating.length === 0) return;
        const endpoint = type === "tv" ? "tv" : "movie";
        const fetches = needsRating.map(async m => {
          try {
            const resp = await fetch(`https://api.themoviedb.org/3/${endpoint}/${m.id}?api_key=${TMDB_API_KEY}`);
            if (!resp.ok) return { id: m.id, rating: null };
            const data = await resp.json();
            return { id: m.id, rating: data.vote_average || null };
          } catch(e) { return { id: m.id, rating: null }; }
        });
        const results = await Promise.all(fetches);
        const ratingMap = {};
        results.forEach(r => { ratingMap[r.id] = r.rating; });
        setList(prev => prev.map(m => {
          if (m.rating != null) return m;
          const r = ratingMap[m.id];
          return { ...m, rating: r };
        }));
      }

      // 404.html forwards title URLs as /?movie=<id>; put the real path back
      useEffect(() => {
        if (titleRoute) window.history.replaceState({}, "", titlePath(titleRoute.id, titleRoute.isTV));
      }, []);

      // Shows the profile or the diary this address names, if it names one. `state` is
      // what was kept with it in the browser's history.
      function readProfileAddress(state) {
        const uid = (state && state.profile) || new URLSearchParams(window.location.search).get("u");
        const name = uid ? null : readUserRoute();
        setViewingUid(FIREBASE_READY && uid ? uid : null);
        setFinding(null);
        setDiaryOpen(FIREBASE_READY && isDiaryRoute());
        const compare = FIREBASE_READY && !uid && !name ? readCompareRoute() : null;
        setComparing(compare && { name: compare, isTV: new URLSearchParams(window.location.search).get("type") === "tv" });
        if (FIREBASE_READY && name) findProfile(name);
      }
      const findingRef = useRef(null);
      function findProfile(name) {
        const mine = findingRef.current = {};
        setFinding({ name, failed: false });
        social.uidFor(name).then(uid => {
          if (findingRef.current !== mine || readUserRoute() !== name) return;
          setFinding(null);
          if (uid) return setViewingUid(uid);
          showToast(`There’s no @${name} on Movirank.`, 4000);
          handleGoHome();
        }, e => {
          console.error("Username couldn't be looked up:", e);
          if (findingRef.current === mine) setFinding({ name, failed: true });
        });
      }
      useEffect(() => {
        readProfileAddress(window.history.state);
        if (new URLSearchParams(window.location.search).get("type") === "tv") setMode("tv");
      }, []);

      // Back and Forward: to a profile, a title's page, or the lists, as they were.
      const scrollTo = useRef(null);
      const here = useRef(null); // this page's own place in the browser's history
      const keepPlace = () => { here.current = { state: window.history.state, url: window.location.href }; };
      useEffect(keepPlace);
      const moved = useRef(null);
      moved.current = e => {
        const state = e.state || {}, route = readTitleRoute();
        // A title's page stays as it was behind a profile, as when the profile was opened from it.
        const isOver = state.profile || new URLSearchParams(window.location.search).get("u") || readUserRoute() || isDiaryRoute() || readCompareRoute();
        const samePage = !titleRoute || !!isOver || (!!route && titleRoute.id === route.id && titleRoute.isTV === route.isTV);
        if ((details && !mayLeaveReview(".movie-detail-box")) || (!samePage && !mayLeaveReview(".title-page"))) {
          // They'd rather keep writing. The browser has already moved, so put this page back on top.
          window.history.pushState(here.current.state, "", here.current.url);
          return;
        }
        setDetails(null);
        setReviewFor(null);
        setTitleRoute(titleRoute && samePage ? titleRoute : route);
        if (state.mode) setMode(state.mode);
        else if (route) setMode(route.isTV ? "tv" : "movies");
        scrollTo.current = state.scroll || 0;
        readProfileAddress(state);
      };
      useEffect(() => {
        const heard = e => moved.current(e);
        window.addEventListener("popstate", heard);
        return () => window.removeEventListener("popstate", heard);
      }, []);
      const ownProfile = !!user && viewingUid === user.uid;
      const viewing = !!finding || !!viewingUid || diaryOpen || !!comparing;
      // My own pages close when I sign out; the diary has nothing to show without an account.
      const wasMine = useRef(false);
      useEffect(() => {
        if (user) wasMine.current = ownProfile;
        else if (!authLoading && (diaryOpen || wasMine.current)) {
          wasMine.current = false;
          leaveProfile();
        }
      }, [user, authLoading, ownProfile, diaryOpen]);
      React.useLayoutEffect(() => {
        if (viewing) window.scrollTo(0, 0);
        else if (scrollTo.current !== null) { window.scrollTo(0, scrollTo.current); scrollTo.current = null; }
      }, [viewing, viewingUid, diaryOpen, comparing]);
      // The lists behind a profile stay as they were, once they've been shown.
      const listsShown = useRef(false), listsBox = useRef(null);
      if (!viewing) listsShown.current = true;
      // A window of theirs left open would hold this page still without being seen.
      useEffect(() => { if (viewing && listsBox.current) closeWindowsIn(listsBox.current); }, [viewing]);

      // Firebase auth listener
      const backfilledFor = useRef(null);
      syncHandlers.current.status = (state, error) => {
        setSyncStatus(state);
        if (state === "waiting") {
          if (error) {
            console.error("Sync is waiting:", error);
            stopIfDeleted();
          }
          if (syncStatus !== "waiting") showToast("Couldn’t connect. Your changes are safe on this device and will sync when it connects.", 5000);
        }
        if (state === "blocked") showToast("This browser’s storage is full, so syncing is off. Free up some space, then reload the page.", 5000);
        // Once the account's lists have arrived, fill in missing ratings
        const uid = auth.currentUser && auth.currentUser.uid;
        if (state === "synced" && uid && backfilledFor.current !== uid) {
          backfilledFor.current = uid;
          const library = sync.library();
          backfillRatings(library.movies, setRankedList, "movie");
          backfillRatings(library.tvShows, setTvRankedList, "tv");
        }
      };
      useEffect(() => {
        if (!auth) return;
        return auth.onAuthStateChanged(authChanged);
      }, []);

      // Signing in with Apple takes several steps, which aren't to be acted on one by one.
      // An account it has just made waits, unsynced, until they say whether they already
      // have one. That is kept, so closing the page doesn't answer for them.
      const holdRef = useRef((() => { try { return sessionStorage.getItem("movi-apple-redirect") === "1"; } catch { return false; } })());
      const [undecided, setUndecided] = useState(null);
      const lastUid = useRef(undefined);
      const recorded = useRef(false); // whether the browser had room to note who is signed in

      function authChanged(signedIn) {
          if (holdRef.current) return;
          const waits = !!signedIn && signedIn.uid === browserStore.get("movi-undecided-account");
          setUndecided(waits ? signedIn : null);
          const firebaseUser = waits ? null : signedIn;
          setAuthLoading(false);
          const uid = firebaseUser ? firebaseUser.uid : null;
          if (lastUid.current === uid) return;
          lastUid.current = uid;
          setUser(firebaseUser);
          // Whatever was open was about the account before.
          [setShowAccount, setShowInvite, setShowBackups, setShowDelete, setAddApple].forEach(set => set(false));
          setPickUsername(null);
          setExplaining(null);
          setDiaryFor(null);
          if (firebaseUser) {
            setAuthMode(null);
            setAskedToSignIn(null);
            if (missedOwner()) catchUp();
            const held = heldElsewhere(uid), brought = held && broughtIn();
            sync.signIn(uid);
            if (held) joinLists(held, brought);
            recorded.current = storedOwner() === uid;
            finishDeleting(firebaseUser);
          } else {
            sync.signOut();
            setTimeout(settleLists, 3000); // not while another tab may be putting them away
            backfilledFor.current = null;
            // Not signed in — backfill from localStorage
            const library = sync.library();
            backfillRatings(library.movies, setRankedList, "movie");
            backfillRatings(library.tvShows, setTvRankedList, "tv");
          }
      }

      async function holding(steps) {
        holdRef.current = true;
        try { return await steps(); } finally {
          holdRef.current = false;
          authChanged(auth.currentUser);
        }
      }

      // Every edit goes to the sync engine, which saves it a moment later
      React.useLayoutEffect(() => {
        if (sync) sync.update({ movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist, isPrivate });
      }, [rankedList, tvRankedList, watchlist, tvWatchlist, isPrivate]);

      // Save at once when the connection returns or the page is being left
      useEffect(() => {
        if (!sync) return;
        const now = () => { if (document.visibilityState === "hidden" || navigator.onLine) sync.flush(); };
        window.addEventListener("online", now);
        document.addEventListener("visibilitychange", now);
        return () => {
          window.removeEventListener("online", now);
          document.removeEventListener("visibilitychange", now);
        };
      }, []);

      // Handle redirect result
      useEffect(() => {
        if (!auth) return;
        auth.getRedirectResult().then(result => {
          if (result && result.user) {
            if (holdRef.current) noteNewcomer(result);
            else showToast(SIGNED_IN);
          }
        }).catch(e => { console.error("Redirect sign-in error:", e); if (holdRef.current) showToast(signInProblem(e, "Apple"), 8000); }).finally(() => {
          if (!holdRef.current) return;
          sessionStorage.removeItem("movi-apple-redirect");
          holdRef.current = false;
          authChanged(auth.currentUser);
        });
      }, []);

      // ─── Several tabs, one browser ──────────────────────────────
      // Signed out, the browser's copy of the lists is the only one, so tabs pass each
      // other's changes on through it, and none writes over what it hasn't read. Signed
      // in, each tab follows the account instead.
      const listsNow = useRef(null);
      listsNow.current = { movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist };
      const looseTexts = useRef({}); // lists saved without looking, while signed in
      const saveWarned = useRef(false);

      // Shows a list as another tab's change leaves it.
      function takeList(name, mine, next) {
        const kept = new Set(next.map(m => String(m.id)));
        const gone = mine.filter(m => !kept.has(String(m.id))).map(m => m.id);
        if (gone.length) recordRemoved(name, gone);
        listsNow.current = { ...listsNow.current, [name]: next }; // more news can come before this is drawn
        if (sync) sync.quietly(); // the tab it was done in says so
        setList[name](prev => prev === mine ? next : joinTabs(mine, prev, next));
      }

      // The last list this tab has in common with the one stored now, or null when
      // whoever stored it may not have read it. See markOf.
      const markKey = key => key + "-mark";
      function sharedList(name, stored) {
        const before = storedTexts.current[name];
        if (looseTexts.current[name] || browserStore.get(markKey(LIST_KEYS[name])) !== markOf(stored)) return null;
        return before === null ? [] : parseList(before);
      }

      function saveList(name, list) {
        if (overtaken.current && overtaken.current[name] === list) return;
        if (!lastUid.current && missedOwner() && JSON.stringify(list) !== (storedTexts.current[name] ?? "[]")) return catchUp();
        const key = LIST_KEYS[name], before = storedTexts.current[name], stored = browserStore.get(key);
        let text = JSON.stringify(list);
        if (text === (before ?? "[]") && !looseTexts.current[name]) return;
        // This browser's lists are another account's now, or nobody's, and this tab is about to hear of it.
        const owner = storedOwner(), mine = lastUid.current || (looseTexts.current[name] && sync ? sync._state().saved.owner : undefined);
        if (mine !== undefined && owner !== undefined && owner !== mine && recorded.current) return;
        if (lastUid.current) {
          looseTexts.current[name] = true;
        } else {
          const theirs = stored !== before && parseList(stored);
          if (theirs) {
            const joined = joinTabs(sharedList(name, stored), list, theirs);
            const joinedText = JSON.stringify(joined);
            if (joinedText !== text) takeList(name, list, joined);
            text = joinedText;
          }
          looseTexts.current[name] = false;
          browserStore.set(markKey(key), markOf(text)); // first, so it's there when the list is read
        }
        // An account's lists that stayed on the page for want of room to put them away are
        // stored only with a note of whose they are.
        if ((lastUid.current || !sync || sync.noteOwner()) && browserStore.set(key, text)) {
          storedTexts.current[name] = text;
          saveWarned.current = false;
        } else if (!saveWarned.current) {
          saveWarned.current = true;
          showToast("Couldn’t save your latest change. Check that this browser has free space.", 6000);
        }
      }
      // Lists that stay after an account has gone are kept as they are when signed out:
      // read before they are saved, so that tabs can tell what is taken off from here on.
      function settleLists() {
        if (!sync || lastUid.current) return;
        Object.keys(LIST_KEYS).forEach(name => { if (looseTexts.current[name]) saveList(name, listsNow.current[name]); });
      }
      useEffect(() => { saveList("movies", rankedList); }, [rankedList]);
      useEffect(() => { saveList("tvShows", tvRankedList); }, [tvRankedList]);
      useEffect(() => { saveList("watchlist", watchlist); }, [watchlist]);
      useEffect(() => { saveList("tvWatchlist", tvWatchlist); }, [tvWatchlist]);
      useEffect(() => { browserStore.set("movi-private", isPrivate ? "true" : "false"); }, [isPrivate]);

      // This browser's lists are now someone else's, or nobody's. Saved at once, so that
      // no other tab finds the old ones under the new owner. When another tab made the
      // change, what it has saved since stands, and is shown here.
      function changeLists(next, stands, away) {
        const now = {};
        Object.entries(LIST_KEYS).forEach(([name, key]) => {
          // This tab's own save for the account can land just after another tab emptied the
          // storage. Nobody else stored that, so it goes too.
          const late = stands && looseTexts.current[name] && browserStore.get(key) === storedTexts.current[name];
          const gone = new Set((away ? away[name] || [] : []).map(m => String(m.id)));
          const stored = parseList(browserStore.get(key)) || [], left = stored.filter(m => !gone.has(String(m.id)));
          const keeps = stands && !late && left.length === stored.length;
          const list = stands && !late ? left : next[name];
          let text = keeps ? browserStore.get(key) : JSON.stringify(list);
          if (!keeps) browserStore.set(markKey(key), markOf(text));
          if (!keeps && !browserStore.set(key, text)) {
            // No room. None is safer than the lists of whoever was here before.
            browserStore.remove(key);
            text = null;
          }
          storedTexts.current[name] = text;
          looseTexts.current[name] = !stands && !!sync._state().saved.owner; // signing in: saved for that account
          now[name] = keeps ? stored : list;
          setList[name](now[name]);
        });
        listsNow.current = now; // another tab's news can come before this is drawn
        if (stands) sync.quietly(); // the tab it was done in says so
        const elsewhere = stands && storedOwner(); // another account, signed in there already
        if (elsewhere) sync.adopt({ ...now, isPrivate: browserStore.get("movi-private") === "true" });
        // Stored here too: if it is back to what was last drawn, nothing else would store it.
        if (!elsewhere) browserStore.set("movi-private", next.isPrivate ? "true" : "false");
        setIsPrivate(elsewhere ? browserStore.get("movi-private") === "true" : next.isPrivate);
        setSession(null);
        setTvSession(null);
        setDetails(null);
        setRemoving(null);
        setGoingPublic(false);
        setShowImport(false);
        setShareCard(null);
        if (stands && !elsewhere) showToast(wasCleared() ? "This account has been deleted." : "You signed out in another tab.");
      }

      // Whether this tab takes the lists for nobody's while the browser holds an account's:
      // it was asleep, say, when another tab signed in, and that session has ended since.
      const missedOwner = () => !!sync && !sync._state().saved.owner && !!storedOwner();
      const overtaken = useRef(null); // this tab's lists from before it caught up
      // Shows that account's lists, as opening the page would. What was changed here since
      // joins them.
      function catchUp() {
        const mine = listsNow.current, brought = broughtIn(), now = {}, loose = {}, off = {};
        Object.entries(LIST_KEYS).forEach(([name, key]) => {
          const stored = browserStore.get(key), theirs = parseList(stored) || [];
          // What was here before went into an account, so only changes made since then count:
          // a title nobody has taken in, one ranked here again, or one taken off here.
          const known = new Set((brought[name] || []).map(String));
          const before = (parseList(storedTexts.current[name]) || []).filter(m => known.has(String(m.id)));
          now[name] = joinTabs(before, mine[name], theirs);
          off[name] = idsNotIn(before, mine[name]);
          loose[name] = false;
          storedTexts.current[name] = stored;
        });
        const secret = browserStore.get("movi-private") === "true";
        overtaken.current = mine;
        listsNow.current = now;
        looseTexts.current = loose;
        sync.adopt({ ...now, isPrivate: secret });
        Object.entries(off).forEach(([name, ids]) => { if (ids.length) recordRemoved(name, ids); });
        sync.quietly();
        Object.entries(now).forEach(([name, list]) => setList[name](list));
        setIsPrivate(secret);
      }

      // This account's lists as another tab has them, if it signed in first. It may have
      // closed since, with changes the account hasn't had.
      function heldElsewhere(uid) {
        if (storedOwner() !== uid || sync._state().saved.owner === uid) return null;
        return Object.fromEntries(Object.entries(LIST_KEYS).map(([name, key]) => [name, parseList(browserStore.get(key)) || []]));
      }
      // `brought` is every title that tab knew of when it signed in. Such a title that is
      // missing there now has been taken off. Any other is new to it, and kept.
      function joinLists(held, brought) {
        sync.quietly(); // the tab they were made in says so
        Object.entries(held).forEach(([name, theirs]) => {
          const known = new Set((brought[name] || []).map(String));
          setList[name](mine => joinTabs(known.size ? mine.filter(m => known.has(String(m.id))) : null, mine, theirs));
        });
      }

      const otherTab = useRef(null);
      otherTab.current = e => {
        if (e.key === IMPORT_KEY) return setLastImport(readImport());
        if (e.key === "movi-sync" && sync) {
          const owner = storedOwner(), signedIn = auth.currentUser;
          // Signed out there, and maybe in to another account since. Firebase can take a
          // while to say so here, and until it did, a save under way would put the old
          // account's name back on this browser's lists.
          if (owner !== undefined && owner !== lastUid.current && lastUid.current && recorded.current) return authChanged(null);
          // And in again, before Firebase had noticed that anyone left.
          if (owner && !lastUid.current && signedIn && signedIn.uid === owner) return authChanged(signedIn);
          if (!lastUid.current) sync.signOut();
          return;
        }
        if (lastUid.current) return; // the account brings it
        const name = Object.keys(LIST_KEYS).find(n => LIST_KEYS[n] === e.key);
        if (!name) return;
        // What is stored now, not what the news says: a tab that was asleep or busy hears
        // it late, one change after another, and some of those lists are long gone.
        const stored = browserStore.get(e.key);
        if (stored === storedTexts.current[name]) return;
        const theirs = parseList(stored);
        if (!theirs || (storedOwner() ?? null) !== (sync ? sync._state().saved.owner : null)) return;
        const mine = listsNow.current[name];
        const next = joinTabs(sharedList(name, stored), mine, theirs);
        storedTexts.current[name] = stored;
        looseTexts.current[name] = false;
        const text = JSON.stringify(next);
        if (text !== JSON.stringify(mine)) takeList(name, mine, next);
        else if (text !== stored) saveList(name, mine); // saved over by a tab that hadn't read it
      };
      useEffect(() => {
        const heard = e => otherTab.current(e);
        // A tab that was asleep isn't told what it missed.
        const woken = () => {
          if (document.visibilityState !== "visible" || lastUid.current === undefined) return;
          heard({ key: "movi-sync" });
          Object.values(LIST_KEYS).forEach(key => heard({ key }));
        };
        window.addEventListener("storage", heard);
        window.addEventListener("pageshow", woken);
        document.addEventListener("visibilitychange", woken);
        return () => {
          window.removeEventListener("storage", heard);
          window.removeEventListener("pageshow", woken);
          document.removeEventListener("visibilitychange", woken);
        };
      }, []);

      // ─── Letterboxd import, and taking it back ──────────────────
      const hasImported = lastImport && new Set(lastImport.imported.map(String));
      const importToUndo = lastImport && user && lastImport.uid === user.uid && Date.now() - lastImport.at < 86400000
        && (lastImport.before || rankedList.some(m => hasImported.has(String(m.id)))) ? lastImport : null;

      // For as long as the page is open even if the browser has no room for it.
      function keepImport(record) {
        setLastImport(record);
        browserStore.remove("movi-import-backup-time"); // from before the record held its own
        if (!record || !browserStore.set(IMPORT_KEY, JSON.stringify(record))) browserStore.remove(IMPORT_KEY);
      }

      function undoLastImport() {
        if (!importToUndo) return;
        const next = undoImport(rankedList, importToUndo);
        recordRemoved("movies", idsNotIn(rankedList, next));
        if (sync) sync.quietly();
        setRankedList(next);
        const there = new Set([...next, ...watchlist].map(m => String(m.id)));
        const back = (importToUndo.watch || []).filter(m => !there.has(String(m.id)));
        if (back.length) setWatchlist(prev => putBack(prev, back, importToUndo.watchOrder));
        keepImport(null);
        showToast("Import undone.");
      }

      // matches: [{ movie, lbRating }], as found on TMDB.
      function handleLetterboxdImport(matches, mode) {
        const replace = mode === "replace";
        const { list: next, added } = replace ? { list: orderMatches(matches).map(m => m.movie), added: null } : mergeImported(rankedList, matches);
        const put = added || next;
        setShowImport(false);
        if (!user) return; // signed out in another tab meanwhile
        if (!put.length) return showToast("All of them are already in your ranking.");
        // Ranking a title takes it off the watchlist.
        const ranked = new Set(next.map(m => String(m.id)));
        const watch = watchlist.filter(m => ranked.has(String(m.id)));
        keepImport({ uid: user.uid, at: Date.now(), imported: put.map(m => m.id), watch, ...(watch.length ? { watchOrder: watchlist.map(m => m.id) } : {}), ...(replace ? { before: rankedList } : {}) });
        if (replace) recordRemoved("movies", idsNotIn(rankedList, next));
        setRankedList(next);
        if (watch.length) {
          recordRemoved("watchlist", watch.map(m => m.id));
          setWatchlist(prev => prev.filter(m => !ranked.has(String(m.id))));
        }
        showToast(replace ? `Your ranking is now the ${movieCount(next.length)} from Letterboxd.` : `Added ${movieCount(put.length)} to your ranking.`);
      }

      // Brings back what a backup had that is missing now. Nothing ranked since
      // is removed.
      function handleRestore(data) {
        const merge = (set, name) => set(prev => mergeLists(null, prev, data[name] || []));
        const missing = (now, then) => idsNotIn(then || [], now).length;
        const back = missing(rankedList, data.movies) + missing(tvRankedList, data.tvShows);
        sync.quietly();
        merge(setRankedList, "movies");
        merge(setTvRankedList, "tvShows");
        setShowBackups(false);
        showToast(back ? `Brought back ${back} ${back === 1 ? "title" : "titles"}.` : "Order restored. No titles were missing.", 4000);
      }

      // Not while this device doesn't know what the account has, or can't tell it.
      const canTogglePrivate = !user || syncStatus === "synced" || syncStatus === "saving";
      function handleTogglePrivate() {
        if (!canTogglePrivate) return showToast("Couldn’t reach your account. Check your connection and try again.");
        if (isPrivate) setGoingPublic(true);
        else setPrivacy(true);
      }
      function setPrivacy(next) {
        setIsPrivate(next);
        const followers = user ? account.connections.followers.size : 0;
        showToast(next ? nowPrivate(followers) : "Your account is public.", next && followers ? 6000 : undefined);
      }

      // The share offer lives and dies with its toast: any later toast clears
      // it, so an unrelated message can never resurrect a stale "Share" pill.
      function showToast(msg, ms, share) {
        setToast(msg);
        offered.current = share || null;
        setJustRanked(share || null);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(closeToast, ms || 4000);
      }

      function closeToast() {
        setToast("");
        offered.current = null;
        setJustRanked(null);
      }

      // `list` must be the post-splice array and `index` the insert index —
      // scores are positional, so they only settle once the item is in place.
      function rankPayload(movie, list, index, useTV) {
        const total = list.length;
        return {
          movie, rank: index + 1, total, score: getScore(index, total), isTV: useTV,
          above: index > 0 ? list[index - 1] : null,
          below: index < total - 1 ? list[index + 1] : null,
        };
      }

      // From the toast after ranking: the title's details, ready for a review.
      function reviewJustRanked(ranked) {
        if (!ranked || needUsername()) return;
        closeToast();
        handleActivityMovieClick(ranked.movie, !!ranked.isTV);
        setReviewFor(ranked.movie.id);
      }

      function handleActivityMovieClick(evMovie, evIsTV) {
        var list = evIsTV ? tvRankedList : rankedList;
        var mine = list.find(function(m) { return m.id === evMovie.id; });
        if (evIsTV !== isTV) setMode(evIsTV ? "tv" : "movies");
        setDetails({ movie: mine || evMovie, isTV: !!evIsTV });
      }

      // Builds the same payload for a title that was ranked earlier.
      function openShareCardFor(movie, useTV) {
        const list = useTV ? tvRankedList : rankedList;
        const idx = list.findIndex(m => m.id === movie.id);
        if (idx === -1) { showToast("Rank it first to make a share card."); return; }
        const total = list.length;
        setShareCard({
          movie: list[idx], rank: idx + 1, total, score: getScore(idx, total), isTV: useTV,
          above: idx > 0 ? list[idx - 1] : null,
          below: idx < total - 1 ? list[idx + 1] : null,
        });
      }

      const CLOSED_WINDOW = ["auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-cancelled"];

      // Why signing in with Google or Apple didn't work.
      const signInProblem = (e, method) => e.code === "auth/account-exists-with-different-credential"
        ? `You already have a Movirank account with that email. Sign in the way you did before, then add ${method} under Account.`
        : ["auth/network-request-failed", "auth/user-disabled"].includes(e.code) ? getAuthErrorMessage(e.code)
        : `Couldn’t sign in with ${method}. Please try again.`;

      // From a button that needs an account: says why, beside the ways to sign in.
      function askToSignIn(text) {
        setAuthMode(null);
        setAskedToSignIn({ text });
      }
      const authBox = useRef(null);
      useEffect(() => {
        if (!askedToSignIn || !authBox.current) return;
        authBox.current.scrollIntoView({ block: "center" });
        const first = authBox.current.querySelector("button");
        if (first) first.focus({ preventScroll: true });
      }, [askedToSignIn]);

      async function handleSignIn() {
        if (!auth) return;
        try {
          const provider = new firebase.auth.GoogleAuthProvider();
          provider.setCustomParameters({ prompt: "select_account" });
          // Try popup first, fall back to redirect for browsers that block popups
          try {
            await auth.signInWithPopup(provider);
            showToast(SIGNED_IN);
          } catch (popupErr) {
            if (popupErr.code !== "auth/popup-blocked") throw popupErr;
            await auth.signInWithRedirect(provider);
          }
        } catch (e) {
          if (CLOSED_WINDOW.includes(e.code)) return;
          console.error("Sign-in error:", e);
          showToast(signInProblem(e, "Google"), 8000);
        }
      }

      // ─── Sign in with Apple ─────────────────────────────────────
      function appleProvider() {
        const provider = new firebase.auth.OAuthProvider("apple.com");
        provider.addScope("email");
        provider.addScope("name");
        return provider;
      }

      function noteNewcomer(result) {
        if (result.additionalUserInfo && result.additionalUserInfo.isNewUser) localStorage.setItem("movi-undecided-account", result.user.uid);
      }

      async function handleAppleSignIn() {
        if (!auth) return;
        let redirecting = false;
        try {
          await holding(async () => {
            try {
              noteNewcomer(await auth.signInWithPopup(appleProvider()));
            } catch (e) {
              if (e.code !== "auth/popup-blocked") throw e;
              sessionStorage.setItem("movi-apple-redirect", "1");
              redirecting = true;
              await auth.signInWithRedirect(appleProvider());
            }
          });
        } catch (e) {
          if (redirecting) sessionStorage.removeItem("movi-apple-redirect");
          if (CLOSED_WINDOW.includes(e.code)) return;
          console.error("Apple sign-in error:", e);
          showToast(signInProblem(e, "Apple"), 8000);
        }
      }

      function handleStartNew() {
        localStorage.removeItem("movi-undecided-account");
        authChanged(auth.currentUser);
      }

      // Throws an Error whose message is shown. True once they're in their own account,
      // with Apple free to be added to it.
      async function handleJoin(email, password) {
        const fresh = auth.currentUser;
        let outcome;
        try {
          await holding(async () => {
            outcome = await joinExisting({
              isEmpty: async () => !(await db.collection("profiles").doc(fresh.uid).get({ source: "server" })).exists,
              signIn: async () => {
                const result = email ? await auth.signInWithEmailAndPassword(email, password) : await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
                return !(result.additionalUserInfo && result.additionalUserInfo.isNewUser);
              },
              undo: async () => {
                await auth.currentUser.delete().catch(() => {});
                await auth.updateCurrentUser(fresh).catch(() => {});
              },
              // Deleting any user signs out, so go back to theirs.
              removeEmpty: async () => {
                const theirs = auth.currentUser;
                try { await fresh.delete(); } finally { await auth.updateCurrentUser(theirs); }
              },
            });
            if (outcome !== "not-found") localStorage.removeItem("movi-undecided-account");
          });
        } catch (e) {
          if (CLOSED_WINDOW.includes(e.code)) throw new Error("");
          throw new Error(e.code === "auth/popup-blocked" ? "Your browser blocked the Google window. Allow popups for this site and try again." : getAuthErrorMessage(e.code));
        }
        if (outcome === "not-found") throw new Error("That account isn’t on Movirank yet. Choose another, or start new.");
        if (outcome === "in-use") showToast("This Apple Account has been used on Movirank since, so you’re signed in with it.", 8000);
        return outcome === "joined";
      }

      // Throws an Error whose message is shown. False if they closed the window.
      async function handleAddMethod(kind) {
        try {
          await auth.currentUser.linkWithPopup(kind === "apple" ? appleProvider() : new firebase.auth.GoogleAuthProvider());
          showToast(`You can now sign in with ${kind === "apple" ? "Apple" : "Google"}.`);
          return true;
        } catch (e) {
          if (CLOSED_WINDOW.includes(e.code)) return false;
          console.error("Couldn't add a way to sign in:", e);
          throw new Error(["auth/credential-already-in-use", "auth/email-already-in-use"].includes(e.code)
            ? "That already belongs to another Movirank account, so it can’t be added to this one."
            : e.code === "auth/popup-blocked" ? "Your browser blocked the window. Allow popups for this site and try again." : "Couldn’t add it. Please try again.");
        }
      }

      async function handleSignOut() {
        if (!auth) return;
        // Give unsaved changes a moment; what doesn't make it waits here for
        // this account's next sign-in.
        if (sync) await Promise.race([sync.flush(), new Promise(r => setTimeout(r, 3000))]);
        await auth.signOut();
        authChanged(null); // before the page is emptied, if Firebase hasn't said so yet
        // Another account's lists, kept to undo an import.
        [IMPORT_KEY, "movi-import-backup-time"].forEach(browserStore.remove);
        // The lists wait here, put away, for this account's next sign-in.
        if (sync && !sync.putAway()) return showToast("Signed out. Your lists stay on this page: the browser had no room to put them away.");
        showToast("Signed out.");
      }

      // ─── Deleting an account ────────────────────────────────────
      async function revokeApple(target, token) {
        const response = await fetch(`https://identitytoolkit.googleapis.com/v2/accounts:revokeToken?key=${FIREBASE_CONFIG.apiKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ providerId: "apple.com", tokenType: "ACCESS_TOKEN", token, idToken: await target.getIdToken() }),
        });
        if (!response.ok) throw new Error("Revoking answered " + response.status);
      }

      // `here` is set when the account is being deleted on this device just now, and
      // holds Apple's token for one that signs in with Apple.
      function deletionSteps(target, reauthenticate, here) {
        const uid = target.uid, eraser = createEraser({ db, firebase, uid });
        return {
          ...eraser,
          reauthenticate,
          pause: () => sync.signOut(),
          resume: () => { if (auth.currentUser && auth.currentUser.uid === uid) sync.signIn(uid); },
          removeLogin: async () => {
            // Ends Apple's side. If Apple can't be reached the account still goes, and Movirank
            // can still be taken off the list in Apple Account settings.
            if (here && here.appleToken) await revokeApple(target, here.appleToken).catch(e => console.error("Couldn't end Apple's side:", e));
            await target.delete().catch(e => {
              // Another device finished it first.
              if (!here || !["auth/user-not-found", "auth/user-token-expired", "auth/invalid-user-token"].includes(e.code)) throw e;
            });
          },
          forget: () => {
            // Only this account's: lists of anyone else who uses this browser stay.
            sync.forget(uid);
            const kept = readImport();
            if (!kept || kept.uid === uid) keepImport(null);
            ["movi-seen-follows-", "movi-dismissed-follows-", "movi-hidden-suggestions-", "movi-activity-seen-",
              "movi-diary-fill-", "movi-diary-ranked-", "movi-diary-left-"].forEach(k => browserStore.remove(k + uid));
          },
        };
      }

      const deletingRef = useRef(false);
      async function afterDeletion(outcome, here) {
        setShowDelete(false);
        if (outcome === "deleted") return showToast(here ? "Your account has been deleted." : "This account has been deleted. Any rankings still on this device are yours to keep or clear.", 8000);
        await auth.signOut().catch(() => {});
        showToast(here ? "Your account’s rankings have been deleted. Sign in once more to finish."
          : "This account has been deleted. The rankings on this device are still here. If you were deleting it, sign in once more to finish.", 12000);
      }

      // Throws an Error whose message is shown, when the account is still there.
      async function handleDeleteAccount(password) {
        const target = auth.currentUser;
        const proof = accountProof(target.providerData.map(p => p.providerId)), provider = proof === "apple" ? "Apple" : "Google", here = {};
        deletingRef.current = true;
        const reauthenticate = async () => {
          try {
            if (proof === "apple") here.appleToken = ((await target.reauthenticateWithPopup(appleProvider())).credential || {}).accessToken;
            else if (password) await target.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(target.email, password));
            else await target.reauthenticateWithPopup(new firebase.auth.GoogleAuthProvider());
          } catch (e) {
            const why = {
              "auth/wrong-password": "That password isn’t right.", "auth/invalid-credential": "That password isn’t right.", "auth/invalid-login-credentials": "That password isn’t right.",
              "auth/user-mismatch": `That’s a different ${provider} account. Choose the one you use here.`,
              "auth/popup-closed-by-user": `Sign in with ${provider} to continue. Nothing was deleted.`, "auth/cancelled-popup-request": `Sign in with ${provider} to continue. Nothing was deleted.`, "auth/user-cancelled": `Sign in with ${provider} to continue. Nothing was deleted.`,
              "auth/popup-blocked": `Your browser blocked the ${provider} window. Allow popups for this site and try again.`,
              "auth/too-many-requests": "Too many attempts. Please try again later.",
            }[e.code];
            throw new Error(why || "Couldn’t confirm it’s you. Check your connection and try again. Nothing was deleted.");
          }
        };
        let checked = false;
        const steps = deletionSteps(target, async () => { await reauthenticate(); checked = true; }, here);
        try {
          await afterDeletion(await deleteAccount(steps), true);
        } catch (e) {
          if (!checked) throw e;
          console.error("Deleting stopped:", e);
          throw new Error("Couldn’t finish. Your rankings are still here. Check your connection and try again.");
        } finally {
          deletingRef.current = false;
        }
      }

      // A deletion that lost its connection is finished on the next sign-in. Nothing
      // is touched for an ordinary account, or when there's no telling.
      async function finishDeleting(target) {
        let outcome;
        try { outcome = await finishDeletion(deletionSteps(target)); } catch { return; }
        if (outcome === "active") return;
        sync.disown(target.uid); // the lists here stay, and are nobody's
        afterDeletion(outcome, false);
      }

      // A device that can't save may hold an account deleted on another. It is signed
      // out and told; its lists stay.
      async function stopIfDeleted() {
        const target = auth.currentUser;
        if (!target || deletingRef.current) return;
        try { if (!await createEraser({ db, firebase, uid: target.uid }).isErased()) return; } catch { return; }
        if (deletingRef.current || auth.currentUser !== target) return;
        sync.signOut();
        sync.disown(target.uid); // the lists here stay, and are nobody's
        afterDeletion("unfinished", false);
      }

      function handleSaveCopy() {
        const copy = rankingsCopy({ movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist });
        const url = URL.createObjectURL(new Blob([copy], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "Movirank rankings.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }

      async function handleForgotPassword() {
        setAuthError("");
        if (!authEmail.trim()) return setAuthError("Enter your email first.");
        try {
          await auth.sendPasswordResetEmail(authEmail.trim());
        } catch (e) {
          // Never says whether an account exists.
          if (e.code !== "auth/user-not-found") return setAuthError(getAuthErrorMessage(e.code));
        }
        showToast("If that email has an account, a link to reset the password is on its way.", 6000);
      }

      function getAuthErrorMessage(code) {
        const msgs = {
          "auth/email-already-in-use": "An account with this email already exists.",
          "auth/weak-password": "Password must be at least 6 characters.",
          "auth/invalid-email": "Please enter a valid email address.",
          "auth/user-not-found": "Incorrect email or password.",
          "auth/wrong-password": "Incorrect email or password.",
          "auth/invalid-credential": "Incorrect email or password.",
          "auth/invalid-login-credentials": "Incorrect email or password.",
          "auth/network-request-failed": "Couldn’t connect. Check your connection and try again.",
          "auth/too-many-requests": "Too many attempts. Please try again later.",
          "auth/user-disabled": "This account has been removed. If you think that’s a mistake, see movirank.com/support.",
        };
        return msgs[code] || "Something went wrong. Please try again.";
      }

      async function handleEmailSignIn() {
        if (!auth) return;
        setAuthError("");
        if (!authEmail || !authPassword) {
          setAuthError("Enter your email and password.");
          return;
        }
        try {
          // Check if this email is only associated with Google
          const methods = await auth.fetchSignInMethodsForEmail(authEmail);
          if (methods.length > 0 && !methods.includes("password") && methods.includes("google.com")) {
            setAuthError("This email signs in with Google. Go back and choose Sign in with Google.");
            return;
          }
          await auth.signInWithEmailAndPassword(authEmail, authPassword);
          setAuthMode(null);
          setAuthEmail(""); setAuthPassword("");
          showToast(SIGNED_IN);
        } catch (e) {
          setAuthError(getAuthErrorMessage(e.code));
        }
      }

      async function handleEmailSignUp() {
        if (!auth) return;
        setAuthError("");
        if (!authDisplayName.trim()) {
          setAuthError("Enter your name.");
          return;
        }
        if (!authEmail || !authPassword) {
          setAuthError("Enter your email and password.");
          return;
        }
        try {
          // Check if this email is already used (e.g. via Google sign-in)
          const methods = await auth.fetchSignInMethodsForEmail(authEmail);
          if (methods.length > 0) {
            if (methods.includes("google.com")) {
              setAuthError("An account with this email already exists. Go back and choose Sign in with Google.");
            } else {
              setAuthError("An account with this email already exists. Sign in instead.");
            }
            return;
          }
          // Held, so the account isn't acted on until it has its name.
          await holding(async () => {
            const made = (await auth.createUserWithEmailAndPassword(authEmail, authPassword)).user;
            await made.updateProfile({ displayName: authDisplayName.trim() }).catch(e => console.error("The name wasn't saved:", e));
          });
          setAuthMode(null);
          setAuthEmail(""); setAuthPassword(""); setAuthDisplayName("");
          showToast("Account created. Your rankings will be saved to it.");
        } catch (e) {
          setAuthError(getAuthErrorMessage(e.code));
        }
      }

      function handleShare() {
        if (!user) {
          showToast("Sign in to share your ranking.");
          return;
        }
        // Followers can open a private list, so this link always leads to it.
        const url = rankingsLink({ username: account.card && account.card.username, uid: user.uid, isTV });
        const failed = () => showToast("Your link: " + url, 8000);
        if (!navigator.clipboard) { failed(); return; }
        navigator.clipboard.writeText(url).then(() => showToast("Link copied"), failed);
      }

      // For friends, with an account or not. Private accounts have none: visitors couldn't use it.
      function copyCompareLink() {
        copyLink(compareLink(account.card.username, isTV), showToast, `Link copied. Friends rank five of your ${isTV ? "shows" : "movies"} and see how well you match.`);
      }

      // What someone ranked while comparing becomes the start of their own list, and never
      // touches one that is there or still on its way.
      const canKeep = useTV => !isLoading && !isUnreached && !(useTV ? tvRankedList : rankedList).length;
      function keepCompared(list, useTV) {
        if (!canKeep(useTV)) return;
        (useTV ? setTvRankedList : setRankedList)(list);
        list.forEach(m => removeFromWatchlistById(m.id, useTV));
        setMode(useTV ? "tv" : "movies");
        handleGoHome();
        showToast(`Your ranking has its first ${list.length} ${useTV ? "shows" : "movies"}.`);
      }

      function handleAddToWatchlistFromComparison() {
        // Add the movie being compared to watchlist instead of ranking
        const s = activeSession;
        if (!s) return;
        handleCancelSession();
        handleAddToWatchlist(s.newMovie, s._isTV ? "tv" : "movies");
      }

      function handleAddToWatchlist(movie, forceType) {
        const useTV = forceType ? forceType === "tv" : isTV;
        const targetWl = useTV ? tvWatchlist : watchlist;
        const targetSetWl = useTV ? setTvWatchlist : setWatchlist;
        const targetWlIds = useTV ? tvWatchlistIds : watchlistIds;
        const targetRankedIds = useTV ? tvRankedIds : rankedIds;

        if (targetWlIds.has(movie.id)) {
          showToast(`${movie.title} is already on your watchlist.`);
          return;
        }
        if (targetRankedIds.has(movie.id)) {
          showToast(`${movie.title} is already in your ranking.`);
          return;
        }
        if (forceType && forceType !== mode) {
          setMode(forceType);
        }
        targetSetWl(prev => [...prev, movie]);
        showToast(`${movie.title} added to your watchlist.`);
      }

      function handleRemoveFromWatchlist(movie) {
        recordRemoved(isTV ? "tvWatchlist" : "watchlist", [movie.id]);
        setActiveWatchlist(prev => prev.filter(m => m.id !== movie.id));
        showToast(`${movie.title} removed from your watchlist.`);
      }

      // A movie that just got ranked should no longer sit on the watchlist
      function removeFromWatchlistById(id, useTV) {
        const setWl = useTV ? setTvWatchlist : setWatchlist;
        if ((useTV ? tvWatchlistIds : watchlistIds).has(id)) recordRemoved(useTV ? "tvWatchlist" : "watchlist", [id]);
        setWl(prev => prev.filter(m => m.id !== id));
      }

      function handleSelectMovie(movie, forceType) {
        // If forceType is specified (from friend profile), use that list instead of current mode
        const useTV = forceType ? forceType === "tv" : isTV;
        const targetList = useTV ? tvRankedList : rankedList;
        const targetSetList = useTV ? setTvRankedList : setRankedList;
        const targetIds = useTV ? tvRankedIds : rankedIds;
        const targetSetSession = useTV ? setTvSession : setSession;

        if (targetIds.has(movie.id)) {
          // Already ranked — make sure it isn't lingering on the watchlist too
          removeFromWatchlistById(movie.id, useTV);
          showToast(`${movie.title} is already in your ranking.`);
          return;
        }

        // Switch mode to match the type being added
        if (forceType && forceType !== mode) {
          setMode(forceType);
        }

        const s = createSession(movie, targetList, { quick });
        // Store type in session so handleChoice uses the correct list
        s._isTV = useTV;
        if (s.done) finishRanking(s); else targetSetSession(s);
      }

      // Puts a title where its matchups say, in the list as it is now: another device or
      // tab may have changed it, or ranked the same title, since they began.
      function finishRanking(s) {
        const useTV = s._isTV, title = s.newMovie;
        const now = useTV ? tvRankedList : rankedList;
        const had = now.find(m => String(m.id) === String(title.id));
        const index = positionIn(s, now);
        const next = now.filter(m => String(m.id) !== String(title.id));
        next.splice(index, 0, had || title);
        (useTV ? setTvRankedList : setRankedList)(next);
        removeFromWatchlistById(title.id, useTV);
        noteRough(useTV, title.id, !!s.rough);
        const said = `${title.title} ${had ? "re-ranked" : "ranked"} ${s.rough ? "about " : ""}#${index + 1} (${getScore(index, next.length).toFixed(1)}).`;
        // An answer changed a moment later is still the same ranking, as far as the diary goes.
        const first = !s._diary, diary = s._diary || newDiaryNote(had || title, useTV, !had, now.length);
        if (diary) diary.said = said;
        const ranked = { ...rankPayload(had || title, next, index, useTV), lastMatchup: s.previous || null, diary };
        showRanked(said, ranked);
        if (diary && first && diary.step === "explain") explainDiary(ranked);
        if (diary && first && diary.step === "add") addToDiary(ranked);
      }

      // ─── The diary, filled in by ranking ───
      // Kept in this browser for each account: whether new movies go in by themselves, how
      // many were ranked today, and the ones from the past week not to offer again.
      const diaryKey = name => `movi-diary-${name}-${account.uid}`;
      const readKept = name => { try { return JSON.parse(browserStore.get(diaryKey(name))); } catch { return null; } };
      const keep = (name, value) => browserStore.set(diaryKey(name), JSON.stringify(value));
      const [, setDiaryChoices] = useState(0); // drawn again when one changes
      const fillsDiary = account.uid ? readKept("fill") : null; // "on", "off", or null before it was explained
      function setFillsDiary(choice) {
        keep("fill", choice);
        setDiaryChoices(n => n + 1);
      }

      // What a ranking does to the diary, for as long as its message is there. `entry` is
      // the watch, once it's in. Null without an account.
      function newDiaryNote(movie, useTV, isNew, before) {
        if (!account.uid || !social) return null;
        const day = dayOf(new Date()), today = rankedOn(readKept("ranked"), day);
        if (isNew && !useTV) keep("ranked", { day, count: today + 1 });
        return { movie, isTV: useTV, entry: null, step: afterRanking({ isNew, isTV: useTV, before, today, choice: fillsDiary, isLogged: false }) };
      }

      function showRanked(said, ranked) {
        const diary = ranked.diary;
        showToast(diary && diary.entry && diary.entry.added ? `${said} Added to your diary for today.` : said, 6000, ranked);
      }

      // Puts it in for today, unless the diary has it already. The message says how that
      // went, if it's still about this title.
      async function addToDiary({ diary }) {
        const { movie, isTV: useTV } = diary, day = dayOf(new Date());
        let problem = "";
        diary.saving = true;
        try {
          const watches = await social.watchesOfTitle(account.uid, movie.id, useTV);
          if (!watches.length) {
            const id = await social.logWatch(account.uid, { movie, isTV: useTV, day, rewatch: false });
            diary.entry = { _id: id, day, rewatch: false, added: true };
          }
        } catch (e) {
          console.error(e);
          problem = " Couldn’t update your diary. Check your connection and try again.";
        }
        diary.saving = false;
        const now = offered.current;
        if (now && now.diary === diary) { if (problem) showToast(diary.said + problem, 8000, { ...now }); else showRanked(diary.said, { ...now }); }
        else if (problem) showToast(`${movie.title} isn’t in your diary.${problem}`, 8000);
      }

      // Not about one that's in the diary already, which isn't added. Explained next time if
      // that can't be seen, or something else has been done meanwhile.
      async function explainDiary(ranked) {
        try {
          const watches = await social.watchesOfTitle(account.uid, ranked.diary.movie.id, ranked.diary.isTV);
          if (!watches.length && offered.current && offered.current.diary === ranked.diary) setExplaining(ranked);
        } catch (e) { console.error("Diary couldn't load:", e); }
      }

      function answerDiary(choice) {
        const ranked = explaining;
        setExplaining(null);
        if (choice) setFillsDiary(choice);
        showRanked(ranked.diary.said, ranked);
        if (choice === "on") addToDiary(ranked);
      }

      // From the message: the watch just added, to change or take out, or a new one.
      function openDiaryNote({ diary }) {
        closeToast();
        setDiaryFor(diary);
      }

      // A movie the past week's list won't offer again.
      function leaveOut(id) {
        keep("left", [...(readKept("left") || []), String(id)].slice(-300));
        setDiaryChoices(n => n + 1);
      }

      // For the diary page: what it fills in, and the past week's rankings from the daily copies.
      const diaryHelp = account.uid && social ? {
        fills: fillsDiary !== "off",
        setFills: on => setFillsDiary(on ? "on" : "off"),
        ranked: rankedList,
        leftOut: readKept("left") || [],
        leaveOut,
        copies: async () => (await cloud.backupsSince(account.uid, daysBefore(new Date().toISOString().slice(0, 10), LATELY + 1))).map(({ label, data }) => ({
          day: dayOf(backupDate(label, data.savedAt && data.savedAt.toDate ? data.savedAt.toDate() : null)),
          ids: (data.movies || []).map(m => m.id),
        })),
      } : null;

      // The last answer places the title at once, so taking it back is offered with the
      // message. The title stays where it is until the matchup is answered again.
      function reopenMatchup({ lastMatchup, diary }) {
        (lastMatchup._isTV ? setTvSession : setSession)({ ...lastMatchup, _diary: diary });
        closeToast();
      }

      function handleRerank(movie, useTV = isTV) {
        // Build the session against the list minus this title, but deliberately
        // do NOT commit that removal to state. A transient shorter list gets
        // picked up by the debounced profile save, and the later re-insert then
        // looks like a brand new ranking to the activity feed —
        // which spammed the activity feed even when the user cancelled.
        const others = (useTV ? tvRankedList : rankedList).filter(m => m.id !== movie.id);
        if (others.length === 0) {
          showToast(`That’s your only ranked ${useTV ? "TV show" : "movie"}.`);
          return;
        }
        // Placed quickly before: this time it's for the exact spot.
        const s = createSession(movie, others, { quick: quick && !rough[useTV ? "tvShows" : "movies"].includes(String(movie.id)) });
        s._isTV = useTV;
        if (s.done) finishRanking(s); else (useTV ? setTvSession : setSession)(s);
      }

      function handleCancelSession() {
        // Nothing was ever removed, so cancelling a re-rank needs no restore.
        setJustRanked(null);
        setSession(null);
        setTvSession(null);
      }

      // The same title again, from the first matchup, and what to do next time too.
      function handleQuick(next) {
        setQuick(next);
        browserStore.set("movi-quick", String(next));
        const s = createSession(activeSession.newMovie, activeSession.list, { quick: next });
        s._isTV = activeSession._isTV;
        s._diary = activeSession._diary;
        (s._isTV ? setTvSession : setSession)(s);
      }

      function handleBackInMatchup() {
        (activeSession._isTV ? setTvSession : setSession)({ ...activeSession.previous, _diary: activeSession._diary });
      }

      function handleChoice(preferNew) {
        if (!activeSession) return;
        // Use the session's stored type to ensure correct list is used
        const sessionIsTV = activeSession._isTV !== undefined ? activeSession._isTV : isTV;
        const choiceSetSession = sessionIsTV ? setTvSession : setSession;
        const next = recordChoice(activeSession, preferNew);
        next._isTV = sessionIsTV; // preserve type through comparisons
        if (next.done) {
          finishRanking(next);
          choiceSetSession(null);
        } else {
          choiceSetSession(next);
        }
      }

      function handleRemove(id, useTV = isTV) {
        const title = (useTV ? tvRankedList : rankedList).find(m => m.id === id);
        // Only a ranked title can have a review, so one being written goes with it.
        if (title && mayLeaveReview(".movie-detail-box")) setRemoving({ title, isTV: useTV });
      }
      function removeRanked({ title, isTV: fromTV }) {
        setRemoving(null);
        recordRemoved(fromTV ? "tvShows" : "movies", [title.id]);
        noteRough(fromTV, title.id, false);
        (fromTV ? setTvRankedList : setRankedList)(prev => prev.filter(m => m.id !== title.id));
        setDetails(null);
        setReviewFor(null);
      }
      function handleClear() {
        recordRemoved(isTV ? "tvShows" : "movies", activeList.map(m => m.id));
        setRough(prev => ({ ...prev, [isTV ? "tvShows" : "movies"]: [] }));
        setActiveList([]);
      }
      function handleMove(draggedId, beforeId) {
        setActiveList(function(prev) {
          var next = prev.slice();
          var fromIdx = -1;
          for (var fi = 0; fi < next.length; fi++) {
            if (next[fi].id === draggedId) { fromIdx = fi; break; }
          }
          if (fromIdx === -1) return prev;
          var item = next.splice(fromIdx, 1)[0];
          if (beforeId === null) {
            next.push(item);
            return next;
          }
          var toIdx = -1;
          for (var ti = 0; ti < next.length; ti++) {
            if (next[ti].id === beforeId) { toIdx = ti; break; }
          }
          if (toIdx === -1) {
            next.push(item);
            return next;
          }
          next.splice(toIdx, 0, item);
          return next;
        });
      }

      function closeDetail() {
        if (!mayLeaveReview(".movie-detail-box")) return false;
        setDetails(null);
        setReviewFor(null);
        return true;
      }

      function handleViewProfile(uid) {
        if (details && !mayLeaveReview(".movie-detail-box")) return;
        setDetails(null);
        setReviewFor(null);
        setShowAccount(false);
        if (uid === viewingUid) return;
        openOver({ profile: uid, pushed: true }, "/?u=" + encodeURIComponent(uid));
        setDiaryOpen(false);
        setComparing(null);
        setViewingUid(uid);
      }

      function openCompare(name, useTV) {
        openOver({ pushed: true }, "/compare/" + name + (useTV ? "?type=tv" : ""));
        setViewingUid(null);
        setDiaryOpen(false);
        setComparing({ name, isTV: useTV });
      }

      function openDiary() {
        openOver({ pushed: true }, "/?diary");
        setViewingUid(null);
        setComparing(null);
        setDiaryOpen(true);
      }

      // Goes to a page that opens over the lists, noting where to come back to.
      function openOver(state, address) {
        window.history.replaceState({ ...window.history.state, scroll: window.scrollY, mode }, "");
        window.history.pushState(state, "", address);
        scrollTo.current = null;
        setFinding(null);
      }

      // Once a profile or the diary has loaded: a profile's own address, which changes with
      // my username, and as far down as it was.
      function profileReady(card) {
        const named = readUserRoute();
        if (card && card.username && (new URLSearchParams(window.location.search).get("u") === card.uid || (ownProfile && named && named !== card.username))) {
          window.history.replaceState(window.history.state, "", "/u/" + card.username);
          keepPlace();
        }
        if (scrollTo.current) window.scrollTo(0, scrollTo.current);
        scrollTo.current = null;
      }

      function handleBackFromProfile() {
        if (window.history.state && window.history.state.pushed) window.history.back();
        else leaveProfile();
      }

      function leaveProfile() {
        scrollTo.current = 0;
        setViewingUid(null);
        setDiaryOpen(false);
        setComparing(null);
        setFinding(null);
        const url = new URL(window.location);
        // The page it was opened from is still there behind it.
        if (titleRoute) url.pathname = titlePath(titleRoute.id, titleRoute.isTV);
        else if (/^\/(u|compare)\//.test(url.pathname)) url.pathname = "/";
        ["u", "user", "type", "diary", "compare"].forEach(k => url.searchParams.delete(k));
        window.history.replaceState({}, "", url);
      }

      function handleGoHome() {
        if (titleRoute && !mayLeaveReview(".title-page")) return;
        // Home shows the kind of title that was being looked at.
        if (titleRoute) setMode(isTV ? "tv" : "movies");
        setTitleRoute(null);
        setTab("rank");
        leaveProfile();
        const url = new URL(window.location);
        url.pathname = "/";
        window.history.replaceState({}, "", url);
      }

      // New followers stay listed for this visit; the count clears once seen.
      function openFeed() {
        setTab("community");
        if (!seenKey) return;
        setCountedAt(Date.now());
        try { localStorage.setItem(seenKey, String(Date.now())); } catch { /* private window */ }
      }

      const newcomerModal = undecided && <NewcomerModal onStartNew={handleStartNew} onJoin={handleJoin} onCancel={() => auth.signOut()} onJoined={() => setAddApple(true)} />;
      const socialModals = user && <>
        {pickUsername !== null && account.card === null && (
          <UsernameModal ctx={ctx} user={user} library={{ movies: rankedList, tvShows: tvRankedList }} isPrivate={isPrivate} reason={pickUsername}
            onDone={(card, choice, created) => {
              setPickUsername(null);
              myCard = card;
              if (created) writeActivity(user, { created, library: { isPrivate: card.isPrivate } });
              if (choice !== null) setIsPrivate(choice);
              account.setCard(card);
              showToast(`You’re @${card.username}`);
            }}
            onLater={() => {
              try { sessionStorage.setItem("movi-username-later", user.uid); } catch { /* private window */ }
              setPickUsername(null);
            }} />
        )}
        {showAccount && account.card && (
          <AccountModal ctx={ctx} user={user} card={account.card} isPrivate={isPrivate} canTogglePrivate={canTogglePrivate} onTogglePrivate={handleTogglePrivate}
            onInvite={() => { setShowAccount(false); setShowInvite(true); }}
            onBackups={() => { setShowAccount(false); setShowBackups(true); }}
            onDelete={() => { setShowAccount(false); setShowDelete(true); }}
            onAddMethod={handleAddMethod} onCard={account.reloadCard} onToast={showToast} onClose={() => setShowAccount(false)} />
        )}
        {addApple && user && <AddAppleModal onAdd={() => handleAddMethod("apple")} onClose={() => setAddApple(false)} />}
        {showDelete && (
          <DeleteAccountModal username={account.card ? account.card.username : null} providers={user.providerData.map(p => p.providerId)}
            counts={{ ranked: rankedList.length + tvRankedList.length }}
            onSaveCopy={handleSaveCopy} onConfirm={handleDeleteAccount} onClose={() => setShowDelete(false)} />
        )}
        {showInvite && account.card && <InviteModal card={account.card} onToast={showToast} onClose={() => setShowInvite(false)} />}
        {showBackups && (
          <Backups uid={user.uid} busy={syncStatus === "loading"} onRestore={handleRestore} onClose={() => setShowBackups(false)}
            // With a username, this is in Account instead.
            onDelete={account.card === null ? () => { setShowBackups(false); setShowDelete(true); } : null} />
        )}
      </>;
      // The account's lists, not here yet or out of reach.
      const isLoading = !!user && syncStatus === "loading", isUnreached = !!user && syncStatus === "waiting" && !sync._state().ready;
      const waitingRequests = connections.requests.size;
      const questions = <>
        {removing && (
          <ConfirmBox title={`Remove ${removing.title.title}?`} yes="Remove" onYes={() => removeRanked(removing)} onNo={() => setRemoving(null)}>
            It leaves your ranking. You can rank it again later.
          </ConfirmBox>
        )}
        {explaining && (
          <ConfirmBox title="New movies go in your diary" yes="OK" no="Don’t add them"
            onYes={() => answerDiary("on")} onRefuse={() => answerDiary("off")} onNo={() => answerDiary(null)}>
            A new movie you rank is added for that day. You can change the day, take it out, or turn this off in your diary. Anyone who can see your lists can see your diary.
          </ConfirmBox>
        )}
        {diaryFor && account.uid && <DiaryWindow ctx={ctx} note={diaryFor} onClose={() => setDiaryFor(null)} />}
        {goingPublic && user && (
          <ConfirmBox title="Make your account public?" yes="Make public" onYes={() => { setGoingPublic(false); setPrivacy(false); }} onNo={() => setGoingPublic(false)}>
            Anyone will be able to see your lists and activity{waitingRequests === 0 ? "." : waitingRequests === 1 ? ", and the request waiting will be approved." : `, and the ${waitingRequests} requests waiting will be approved.`}
          </ConfirmBox>
        )}
      </>;
      const sessionId = activeSession && activeSession.newMovie.id;
      const isTaken = !!activeSession && (activeSession._isTV ? [tvRankedIds, tvWatchlistIds] : [rankedIds, watchlistIds]).some(ids => ids.has(sessionId));
      const detailsTV = !!details && details.isTV;
      const matchup = <ComparisonView session={activeSession} onChoice={handleChoice} onCancel={handleCancelSession} onQuick={handleQuick}
        onBack={activeSession && activeSession.previous ? handleBackInMatchup : null}
        onWatchlist={activeSession && !isTaken ? handleAddToWatchlistFromComparison : null} />;

      return (
        <div className={`app-theme ${isTV ? "tv-mode" : ""} ${nightMode ? "night-mode" : ""}`}>
          <ThemeToggle nightMode={nightMode} onToggle={toggleNightMode} />
          {/* A title's page and a profile have their own heading. */}
          <SiteHeader isTV={isTV} onHome={handleGoHome} isHeading={!titleRoute && !viewing}>Every {isTV ? "TV show" : "movie"} ranked, one matchup at a time.</SiteHeader>

          {!titleRoute && !viewing && (
            <div className="mode-toggle">
              <button className={`mode-btn ${!isTV ? "active" : ""}`} aria-pressed={!isTV} onClick={() => setMode("movies")}>
                Movies
              </button>
              <button className={`mode-btn ${isTV ? "active" : ""}`} aria-pressed={isTV} onClick={() => setMode("tv")}>
                TV Shows
              </button>
            </div>
          )}

          <div ref={authBox}>
          <AuthBar user={user} card={account.card} onAccount={() => setShowAccount(true)} onProfile={() => handleViewProfile(user.uid)} onDiary={diaryOpen ? null : openDiary} syncStatus={syncStatus} onRestore={() => setShowBackups(true)} onSignIn={handleSignIn} onSignOut={handleSignOut} authLoading={authLoading}
                authMode={authMode} setAuthMode={setAuthMode}
                authEmail={authEmail} setAuthEmail={setAuthEmail}
                authPassword={authPassword} setAuthPassword={setAuthPassword}
                authDisplayName={authDisplayName} setAuthDisplayName={setAuthDisplayName}
                authError={authError} onEmailSignIn={handleEmailSignIn} onEmailSignUp={handleEmailSignUp} onAppleSignIn={handleAppleSignIn} onForgotPassword={handleForgotPassword}
                hint={askedToSignIn ? askedToSignIn.text : activeList.length > 0 ? "Sign in to save your rankings to your account and share them with friends." : null} />
          </div>

          {viewing && (finding ? (
            <div style={{ textAlign: "center", padding: 60 }} role="status">
              {finding.failed ? <>
                <p style={{ color: "var(--text-muted)" }}>Couldn’t load this profile. Check your connection and try again.</p>
                <button className="profile-back" onClick={() => findProfile(finding.name)}>Try again</button>{" "}
                <button className="profile-back" onClick={handleBackFromProfile}>&#x2190; Back</button>
              </> : <div className="spinner"></div>}
            </div>
          ) : comparing ? (
            <Guard key={"compare" + comparing.name} onBack={handleBackFromProfile}>
              <CompareView name={comparing.name} startTV={comparing.isTV} ctx={ctx} onBack={handleBackFromProfile} onProfile={handleViewProfile}
                canKeep={canKeep} onKeep={keepCompared} onToast={showToast} />
            </Guard>
          ) : diaryOpen ? (
            <MyDiary ctx={ctx} help={diaryHelp} onBack={handleBackFromProfile} onMovieClick={handleActivityMovieClick} onReady={() => profileReady(null)} />
          ) : (
            <Guard key={viewingUid + (ownProfile ? " mine" : "")} onBack={handleBackFromProfile}><ProfileView uid={viewingUid} onBack={handleBackFromProfile} onReady={profileReady} onAddMovie={handleSelectMovie}
              onBookmark={handleAddToWatchlist}
              rankedIds={rankedIds} tvRankedIds={tvRankedIds}
              watchlistIds={watchlistIds} tvWatchlistIds={tvWatchlistIds}
              defaultTab={isTV ? "tv" : "movies"}
              isAdmin={!!user && user.uid === ADMIN_UID && !ownProfile}
              mine={ownProfile ? { card: account.card, name: shownAs(user), photoURL: user.photoURL, movies: rankedList, tvShows: tvRankedList, loading: isLoading, unreached: isUnreached } : null}
              onTabChange={(tab) => setMode(tab === "tv" ? "tv" : "movies")} onCompare={openCompare}
              onMovieClick={openDetails}
              ctx={ctx} myMovies={rankedList} myTv={tvRankedList} onToast={showToast} /></Guard>
          ))}

          {/* Kept while a profile is open, so Back finds everything as it was. */}
          {listsShown.current && <div ref={listsBox} style={{ display: viewing ? "none" : undefined }}>
          {titleRoute && (
            // With the lists of its own kind: behind a profile, the kind on show can be the other one.
            <TitlePage id={titleRoute.id} isTV={titleRoute.isTV} rankedList={titleRoute.isTV ? tvRankedList : rankedList}
              watchlistIds={titleRoute.isTV ? tvWatchlistIds : watchlistIds}
              onRank={handleSelectMovie} onWatchlist={handleAddToWatchlist}
              onRerank={handleRerank} onShareCard={openShareCardFor}
              onToast={showToast} onHome={handleGoHome} ctx={ctx} />
          )}

          {!titleRoute && <>
          <div className="nav-tabs">
            <button className={`nav-tab ${tab === "rank" ? "active" : ""}`} aria-current={tab === "rank" ? "page" : undefined} onClick={() => setTab("rank")}>
              My Ranking
            </button>
            <button className={`nav-tab ${tab === "watchlist" ? "active" : ""}`} aria-current={tab === "watchlist" ? "page" : undefined} onClick={() => setTab("watchlist")}>
              Watchlist {activeWatchlist.length > 0 ? `(${activeWatchlist.length})` : ""}
            </button>
            {FIREBASE_READY && (
              <button className={`nav-tab ${tab === "community" ? "active" : ""}`} aria-current={tab === "community" ? "page" : undefined} onClick={openFeed}>
                Feed{feedCount > 0 && <span className="nav-count" aria-label={`${feedCount} new`}>{feedCount}</span>}
              </button>
            )}
          </div>

          {tab === "rank" && (
            <>
              <SearchBar key={"search" + isTV} isTV={isTV} onSelect={handleSelectMovie} onBookmark={handleAddToWatchlist}
                onRerank={handleRerank} rankedIds={activeIds} watchlistIds={activeWatchlistIds} />
              <Recommendations key={"lists" + isTV} isTV={isTV} onSelect={handleSelectMovie} onOpen={openDetails}
                rankedIds={activeIds} watchlistIds={activeWatchlistIds} rankedList={activeList} />
              {!isLoading && !isUnreached && (
                <PlaceCheck key={"check" + isTV} list={activeList} isTV={isTV} rough={rough[isTV ? "tvShows" : "movies"]} onPlace={title => handleRerank(title)}
                  onSwap={(id, before) => { if (sync) sync.quietly(); handleMove(id, before); }} />
              )}
              <RankedList list={activeList} onRemove={handleRemove} onClear={handleClear}
                onMove={(id, before) => { noteRough(isTV, id, false); handleMove(id, before); }} rough={rough[isTV ? "tvShows" : "movies"]} onShare={handleShare} user={user}
                onCompareLink={account.card && !isPrivate ? copyCompareLink : null}
                onShareCard={(m) => openShareCardFor(m, isTV)}
                onMovieClick={openDetails}
                isPrivate={isPrivate} onTogglePrivate={handleTogglePrivate} canTogglePrivate={canTogglePrivate}
                loading={isLoading} unreached={isUnreached} onDiary={user ? openDiary : null}
                onImport={!isTV ? () => setShowImport(true) : undefined}
                importToUndo={!isTV ? importToUndo : null} onUndoImport={undoLastImport}
                itemLabel={isTV ? "TV show" : "movie"} />
              {activeList.length > 0 && (
                <div className={`stats-accordion ${statsOpen ? "open" : ""}`}>
                  <h3>
                    <button type="button" className="stats-accordion-header" aria-expanded={statsOpen} aria-controls="stats" onClick={() => setStatsOpen(o => !o)}>
                      Stats
                      <span className="stats-chevron" aria-hidden="true">▼</span>
                    </button>
                  </h3>
                  <div className="stats-body" id="stats">
                    <StatsView rankedList={activeList} watchlist={activeWatchlist} isTV={isTV} />
                  </div>
                </div>
              )}
            </>
          )}

          {tab === "watchlist" && (
            <div className="watchlist-section">
              <SearchBar key={"add" + isTV} isTV={isTV} forWatchlist onSelect={handleAddToWatchlist}
                rankedIds={activeIds} watchlistIds={activeWatchlistIds} />
              {activeWatchlist.length === 0 && (isLoading || isUnreached) ? (
                <div className="watchlist-empty" role="status">
                  <p>{isLoading ? "Loading your watchlist…" : "Couldn’t load your watchlist. Check your connection. It will show here as soon as it arrives."}</p>
                </div>
              ) : activeWatchlist.length === 0 ? (
                <div className="watchlist-empty">
                  <p aria-hidden="true">&#x1F4D6;</p>
                  <p>Nothing on your watchlist</p>
                  <p style={{fontSize:"0.85rem",marginTop:8}}>Search above for a {isTV ? "TV show" : "movie"} you want to see.</p>
                </div>
              ) : (
                <>
                  <div className="ranked-header"><h2 tabIndex={-1} data-focus-home>Watchlist ({activeWatchlist.length})</h2></div>
                  <p className="watchlist-intro">{isTV ? "TV shows" : "Movies"} you want to see. Once you’ve seen one, rank it.</p>
                  <div className="watchlist-list">
                    {/* Newest first, so a title just added is in view. Stored oldest first, as in the app. */}
                    {[...activeWatchlist].reverse().map(movie => (
                      <div key={movie.id} className="watchlist-item">
                        <button type="button" className="watchlist-open" onPointerDown={() => readyPoster(movie)} onClick={() => openDetails(movie)}>
                          <Poster small poster={movie.poster} title={movie.title}
                            className={movie.poster ? "ranked-poster" : "ranked-poster-ph poster-placeholder"} />
                          <span className="ranked-item-info">
                            <span className="ranked-item-title">{movie.title}</span>
                            <span className="ranked-item-year">
                              {[movie.year, movie.genre].filter(Boolean).join(" · ")}
                              <NytTag id={movie.id} isTV={isTV} />
                            </span>
                          </span>
                        </button>
                        {/* It stays here until ranking is finished, so cancelling doesn't lose it. */}
                        <button className="watchlist-rank-btn" aria-label={`Rank ${movie.title}`} onClick={() => handleSelectMovie(movie)}>Rank it</button>
                        <button className="watchlist-remove-btn" onClick={() => handleRemoveFromWatchlist(movie)}
                          title="Remove from watchlist" aria-label={`Remove ${movie.title} from your watchlist`}>&#x2715;</button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "community" && (
            <Guard key={account.uid || "out"}><FeedTab ctx={ctx} user={user} account={account} activity={activity} library={{ movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist }}
              tools={{ TrophyShelf, computeTrophies, computePersonalBadges, computeCompatibility, timeAgo }}
              onMovieClick={handleActivityMovieClick} onInvite={() => setShowInvite(true)}
              onSignIn={askToSignIn} onPickUsername={() => setPickUsername("")} seenAt={seenAt}
              dismissed={dismissedFollowers} onDismissFollower={dismissFollower} onSeeFollowers={seeAllFollowers}
              adminPanel={user && user.uid === ADMIN_UID ? <AdminPanel db={db} ctx={ctx} timeAgo={timeAgo} loadProfiles={loadAllProfiles} removePerson={removePerson} /> : null} /></Guard>
          )}
          </>}
          </div>}

          {matchup}
          <MovieDetail movie={details && details.movie} isTV={detailsTV} onClose={closeDetail}
            onRank={movie => handleSelectMovie(movie, detailsTV ? "tv" : "movies")} onWatchlist={movie => handleAddToWatchlist(movie, detailsTV ? "tv" : "movies")}
            onRerank={movie => handleRerank(movie, detailsTV)} onRemove={id => handleRemove(id, detailsTV)}
            rankedList={detailsTV ? tvRankedList : rankedList} watchlistIds={detailsTV ? tvWatchlistIds : watchlistIds}
            onShareCard={openShareCardFor} onToast={showToast}
            ctx={ctx} writeReview={!!details && reviewFor === details.movie.id} />
          <ShareCard item={shareCard} user={user} card={account.card} isPrivate={isPrivate}
            onClose={() => setShareCard(null)} onToast={showToast}
            onMakePublic={isPrivate ? handleTogglePrivate : null} />
          {newcomerModal}{socialModals}{questions}
          {showImport && (
            <LetterboxdImport
              onImport={handleLetterboxdImport}
              onClose={() => setShowImport(false)}
              ranked={rankedList} />
          )}
          <Toast message={toast}
            actionLabel={justRanked ? "Share" : null}
            onAction={() => { setShareCard(justRanked); closeToast(); }}
            diaryLabel={justRanked && justRanked.diary && !justRanked.diary.saving ? (justRanked.diary.entry ? "Edit diary" : "Add to diary") : null}
            onDiary={() => openDiaryNote(justRanked)}
            secondLabel={justRanked && account.uid ? "Review" : null}
            onSecond={() => reviewJustRanked(justRanked)}
            thirdLabel={justRanked && justRanked.lastMatchup ? "Change answer" : null}
            onThird={() => reopenMatchup(justRanked)} />
          <AppStoreLink />
          <Footer />
        </div>
      );
    }

    ReactDOM.createRoot(document.getElementById("root")).render(<Guard><App /></Guard>);
