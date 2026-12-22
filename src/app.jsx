    // Pure logic shared with the iPhone app's tests (see shared/fixtures).
    import { getScore, scoreClass } from "./core/score.mjs";
    import { globalIndexOf, createSession, recordChoice } from "./core/ranking.mjs";
    import { computeCompatibility } from "./core/compatibility.mjs";
    import { computeStats } from "./core/stats.mjs";
    import { mergeImported, parseLetterboxdRatings, ratingsFileName } from "./core/letterboxd.mjs";
    import { mergeLists } from "./core/merge.mjs";
    import { watchOptions, watchRegion } from "./core/watch.mjs";
    import { countGenres, parseGenres, titleGenres, wholeListMove } from "./core/genres.mjs";
    import { createSync, rebaseList } from "./core/sync.mjs";
    import { createCloud } from "./cloud.mjs";
    import { createSocial } from "./social.mjs";
    import { TROPHY_DESCRIPTIONS, computePersonalBadges, computeTrophies } from "./core/awards.mjs";
    import { createEraser, rankingsCopy } from "./account.mjs";
    import { deleteAccount, finishDeletion } from "./core/deletion.mjs";
    import { accountProof, joinExisting } from "./core/joining.mjs";
    import { joinPutAway } from "./tabs.mjs";
    import { AddAppleModal, Avatar, NewcomerModal, AccountModal, AdminPanel, DeleteAccountModal, DiaryList, FeedTab, InviteModal, ProfileHeader, TitleDiary, TitleReviews, UsernameModal, mayLeaveReview, profileLink, useActivity, useSocial } from "./social-ui.jsx";

    const { useState, useEffect, useRef, useMemo, useCallback } = React;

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
    // Rolling cutoff for "New Releases" — anything from the previous calendar year onward.
    const NEW_RELEASE_YEAR = new Date().getFullYear() - 1;

    const GENRE_MAP = {28:"Action",12:"Adventure",16:"Animation",35:"Comedy",80:"Crime",99:"Documentary",18:"Drama",10751:"Family",14:"Fantasy",36:"History",27:"Horror",10402:"Music",9648:"Mystery",10749:"Romance",878:"Sci-Fi",10770:"TV Movie",53:"Thriller",10752:"War",37:"Western"};
    const TV_GENRE_MAP = {10759:"Action & Adventure",16:"Animation",35:"Comedy",80:"Crime",99:"Documentary",18:"Drama",10751:"Family",10762:"Kids",9648:"Mystery",10763:"News",10764:"Reality",10765:"Sci-Fi & Fantasy",10766:"Soap",10767:"Talk",10768:"War & Politics",37:"Western"};

    const seen = new Set();
    const MOVIE_DB = MOVIE_DATA
      .map(([id, title, year, genre, poster]) => ({ id, title, year: String(year), genre, poster }))
      .filter(m => { if (seen.has(m.id)) return false; seen.add(m.id); return true; });
    const MOVIE_DB_IDS = new Set(MOVIE_DB.map(m => m.id));

    const tvSeen = new Set();
    const TV_DB = (typeof TV_DATA !== "undefined" ? TV_DATA : [])
      .map(([id, title, year, genre, poster]) => ({ id, title, year: String(year), genre, poster }))
      .filter(m => { if (tvSeen.has(m.id)) return false; tvSeen.add(m.id); return true; });
    const TV_DB_IDS = new Set(TV_DB.map(m => m.id));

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

    const TMDB_TV_SEARCH_URL = "https://api.themoviedb.org/3/search/tv";

    async function searchTMDBTV(query) {
      try {
        const resp = await fetch(`${TMDB_TV_SEARCH_URL}?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(query)}&include_adult=false&language=en-US&page=1`);
        if (!resp.ok) return [];
        const data = await resp.json();
        return (data.results || []).map(s => {
          const baseGenre = s.genre_ids && s.genre_ids.length ? (TV_GENRE_MAP[s.genre_ids[0]] || "Drama") : "Drama";
          const rating = s.vote_average || null;
          return { id: s.id, title: s.name, year: s.first_air_date ? s.first_air_date.slice(0, 4) : "", genre: baseGenre, poster: s.poster_path || null, rating };
        });
      } catch (e) {
        console.error("TMDB TV search error:", e);
        return [];
      }
    }

    async function searchTMDB(query) {
      try {
        const resp = await fetch(`${TMDB_SEARCH_URL}?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(query)}&include_adult=false&language=en-US&page=1`);
        if (!resp.ok) return [];
        const data = await resp.json();
        return (data.results || []).map(m => {
          const baseGenre = m.genre_ids && m.genre_ids.length ? (GENRE_MAP[m.genre_ids[0]] || "Drama") : "Drama";
          const rating = m.vote_average || null;
          return { id: m.id, title: m.title, year: m.release_date ? m.release_date.slice(0, 4) : "", genre: baseGenre, poster: m.poster_path || null, rating };
        });
      } catch (e) {
        console.error("TMDB search error:", e);
        return [];
      }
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
        onToast("Link copied to clipboard!");
      }).catch(function() {
        onToast("Link: " + url);
      });
    }

    // ─── Poster Component ───────────────────────────────────────
    function Poster({ poster, title, className, style, size }) {
      const [failed, setFailed] = React.useState(false);
      // A new poster path deserves a fresh attempt
      React.useEffect(() => { setFailed(false); }, [poster]);
      const base = size === "xl" ? TMDB_IMG_XL : size === "lg" ? TMDB_IMG_LG : TMDB_IMG;
      if (poster && !failed) {
        return <img src={`${base}${poster}`} alt={title} className={className} style={style} loading="lazy" onError={() => setFailed(true)} />;
      }
      return (
        <div className={`poster-placeholder ${className || ""}`} style={style}>
          {title ? title.slice(0, 20) : "?"}
        </div>
      );
    }

    // ─── Share Card Canvas ──────────────────────────────────────
    // Draws a shareable social image entirely with Canvas 2D. Deliberately
    // reads from literal constants rather than CSS variables so the export is
    // identical regardless of light/night theme / viewport / device pixel ratio.
    const SHARE_SITE_URL = "https://movirank.com";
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
          document.fonts.load('italic 500 28px "Fraunces"', glyphs + SHARE_TAGLINE + SHARE_TAGLINE_TV + "My first ranked show movie TV 's ranking · ranked" + digits),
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

      // Blurred hero poster behind everything (ctx.filter is unsupported in
      // Safari < 17, which gets plain paper). A paper veil, heaviest at the top
      // and bottom, keeps the header, byline and footer legible over it.
      var canBlur = false;
      try { ctx.filter = "blur(2px)"; canBlur = ctx.filter !== "none"; ctx.filter = "none"; } catch (e) {}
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
      var who = (opts.displayName || "").trim();
      var first = who ? who.split(/\s+/)[0] : "";
      var byline;
      if (opts.total <= 1) byline = "My first ranked " + (opts.isTV ? "show" : "movie");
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

    // A private profile link dead-ends on the lock screen, which is the worst
    // possible landing for a follower, so fall back to the homepage.
    function shareProfileLink(item, user, isPrivate) {
      if (user && !isPrivate) {
        return SHARE_SITE_URL + "/?u=" + user.uid + (item.isTV ? "&type=tv" : "");
      }
      return SHARE_SITE_URL;
    }

    function buildShareCaption(item, user, isPrivate) {
      var kind = item.isTV ? "show" : "movie";
      var name = user && user.displayName ? user.displayName.trim().split(/\s+/)[0] : "";
      var who = name ? name + "'s" : "my";
      var link = shareProfileLink(item, user, isPrivate);
      var tags = item.isTV ? "#movirank #tvshows #ranking" : "#movirank #letterboxd #filmtwitter";
      var year = item.movie.year ? " (" + item.movie.year + ")" : "";
      var head = item.movie.title + year + " just landed at #" + item.rank + " of " + item.total +
        " in " + who + " " + kind + " ranking — " + item.score.toFixed(1) + "/10.";
      var body = head + "\n\nRank yours: " + link;
      // X bills every URL at 23 chars regardless of length.
      var billed = body.length - link.length + 23 + tags.length + 2;
      return billed <= 280 ? body + "\n\n" + tags : body;
    }

    // ─── Letterboxd Import ──────────────────────────────────────
    // The rated films in a Letterboxd export (the ZIP, or ratings.csv), best first.
    async function extractLetterboxdRatings(file) {
      let csvText;
      if (file.name.endsWith(".zip")) {
        const zip = await JSZip.loadAsync(file);
        const csvFile = ratingsFileName(Object.keys(zip.files));
        if (!csvFile) throw new Error("No ratings.csv found in ZIP");
        csvText = await zip.files[csvFile].async("string");
      } else {
        csvText = await file.text();
      }
      return parseLetterboxdRatings(csvText);
    }

    async function lookupTMDB(title, year) {
      try {
        let url = `${TMDB_SEARCH_URL}?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(title)}&include_adult=false&language=en-US&page=1`;
        if (year) url += `&year=${year}`;
        const resp = await fetch(url);
        if (!resp.ok) return null;
        const data = await resp.json();
        if (!data.results || data.results.length === 0) {
          // Fallback: try without year
          if (year) return lookupTMDB(title, "");
          return null;
        }
        const m = data.results[0];
        const baseGenre = m.genre_ids && m.genre_ids.length ? (GENRE_MAP[m.genre_ids[0]] || "Drama") : "Drama";
        return { id: m.id, title: m.title, year: m.release_date ? m.release_date.slice(0, 4) : "", genre: baseGenre, poster: m.poster_path || null, rating: m.vote_average || null };
      } catch (e) {
        return null;
      }
    }

    // ─── Firestore Helpers ──────────────────────────────────────
    const MILESTONES = [10, 25, 50, 100, 200, 500];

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
      identity: () => ({
        displayName: (myCard && myCard.displayName) || (auth.currentUser && auth.currentUser.displayName) || "Anonymous",
        photoURL: (auth.currentUser && auth.currentUser.photoURL) || null,
      }),
    });

    // Announces what the user just did on this device (see edits in sync.mjs).
    function writeActivity(user, { edits, library, created }) {
      if (!user) return;
      // Throttle activity writes: max once per 30s (client-side tracking)
      if (Date.now() - _lastActivityWrite < 30000) return;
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
      const total = library.movies.length, before = total - edits.added.movies.length;
      const milestone = MILESTONES.filter(m => before < m && total >= m).pop();
      if (milestone) { event({ type: "milestone", count: milestone }); return; }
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

    const deleteProfile = uid => db.runTransaction(async tx => { tx.delete(db.collection("profiles").doc(uid)); });

    // Admin only: the rules let nobody else list every profile.
    async function loadAllProfiles() {
      const snap = await db.collection("profiles").orderBy("updatedAt", "desc").limit(200).get({ source: "server" });
      return snap.docs.map(d => ({ uid: d.id, ...d.data() }));
    }

    // ─── Recommendations ────────────────────────────────────────
    function shuffle(arr) {
      const a = [...arr];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    }

    const POPULAR_MOVIE_IDS = [278,155,13,550,27205,603,680,329,597,98,862,8587,12,105,76341,157336,872585,361743,545611,496243,475557,346698,693134,533535,402431,299534,299536,24428,1726,118340,284054,293660,263115,324857,634649,414906,109445,277834,354912,301528,10681,585,38,37799,106646,562,949,807,274,769,500,115,578,694,348,679,62,85,10193,14160,9806,2062,244786,1124,77,6977,24,73,7345,210577,335984,78,37165,68718,16869,424,424694,332562,419430,530915,374720,313369];
    const POPULAR_TV_IDS = [1396,1399,66732,1418,60735,456,1402,1668,63174,71446,82856,76479,1100,95557,84958,2316,94997,93405,60574,62560,87108,85552,100088,114472,71712,44217,1405,63926,31917,67744,69478,32726,4614,1434,2190,1622,246,84773,1395,1104,2382,72879,61889,96677,2734,61175,4607,68507,75006,71789];

    // TMDB genre IDs for discover endpoint
    const TMDB_GENRE_IDS = { Horror: 27, Animation: 16, Comedy: 35, Romance: 10749, Drama: 18, Action: 28, "Sci-Fi": 878, Thriller: 53 };
    const TMDB_TV_GENRE_IDS = { Drama: 18, Comedy: 35, "Sci-Fi & Fantasy": 10765, "Action & Adventure": 10759, Animation: 16, Crime: 80 };

    // Fetch fresh unranked movies/shows from TMDB for a category
    function parseTMDBResults(results, genreMap, isTV) {
      return (results || []).map(function(m) {
        return {
          id: m.id,
          title: isTV ? m.name : m.title,
          year: ((isTV ? m.first_air_date : m.release_date) || "").slice(0, 4),
          genre: m.genre_ids && m.genre_ids.length ? (genreMap[m.genre_ids[0]] || "Drama") : "Drama",
          poster: m.poster_path || null,
          rating: m.vote_average || null,
        };
      }).filter(function(m) { return m.poster && m.title; });
    }

    async function fetchTMDBCategory(endpoint, rankedIds, genreMap, isTV, limit) {
      try {
        // Fetch 2 pages for initial variety
        const [r1, r2] = await Promise.all([
          fetch(endpoint + "&page=1").then(r => r.json()),
          fetch(endpoint + "&page=2").then(r => r.json()),
        ]);
        var totalPages = r1.total_pages || 1;
        const all = parseTMDBResults([].concat(r1.results || [], r2.results || []), genreMap, isTV);
        // Dedupe
        const seen = new Set();
        const unique = all.filter(m => { if (seen.has(m.id)) return false; seen.add(m.id); return true; });
        // Unranked first, then ranked
        const unranked = unique.filter(m => !rankedIds.has(m.id));
        const ranked = unique.filter(m => rankedIds.has(m.id));
        return { movies: [...unranked, ...ranked].slice(0, limit || 20), totalPages: totalPages, nextPage: 3 };
      } catch (e) { return { movies: [], totalPages: 0, nextPage: 3 }; }
    }

    async function fetchTMDBPage(endpoint, page, genreMap, isTV, existingIds) {
      try {
        var r = await fetch(endpoint + "&page=" + page).then(function(r) { return r.json(); });
        var items = parseTMDBResults(r.results, genreMap, isTV);
        // Dedupe against existing
        var fresh = items.filter(function(m) { return !existingIds.has(m.id); });
        return { movies: fresh, totalPages: r.total_pages || 1 };
      } catch (e) { return { movies: [], totalPages: 0 }; }
    }

    // " · NYT #12" after a row's year/genre line when the title is on the list
    function NytTag({ id, isTV }) {
      var rank = nytRankFor(id, isTV);
      if (!rank) return null;
      return (
        <>
          {" \u00b7 "}
          <span className="nyt-tag" title={"#" + rank + " on NYT's " + NYT_LIST_INFO[isTV ? "tv" : "movie"].name}>NYT #{rank}</span>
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
            <span><strong>{seen}</strong> of {list.length} ranked{want > 0 ? " \u00b7 " + want + " on watchlist" : ""}</span>
            <a className="nyt-source" href={info.url} target="_blank" rel="noopener noreferrer">NYT list &#x2197;</a>
          </div>
          <div className="nyt-progress-bar" role="progressbar" aria-label={"Ranked from NYT's " + info.name}
            aria-valuemin="0" aria-valuemax={list.length} aria-valuenow={seen}>
            <div className="nyt-progress-fill" style={{ width: (list.length ? seen / list.length * 100 : 0) + "%" }} />
          </div>
        </div>
      );
    }

    function Recommendations({ onSelect, onBookmark, rankedIds, watchlistIds, rankedList, localDb, mode }) {
      const isTV = mode === "tv";
      const [tmdbCats, setTmdbCats] = useState({});
      const [expandedCat, setExpandedCat] = useState(null);
      const rankedCountRef = useRef(0);
      const endpointsRef = useRef({});

      // Fetch fresh TMDB data for all categories
      useEffect(() => {
        if (!TMDB_API_KEY) return;
        const base = "https://api.themoviedb.org/3";
        const type = isTV ? "tv" : "movie";
        const gMap = isTV ? TV_GENRE_MAP : GENRE_MAP;
        const gIds = isTV ? TMDB_TV_GENRE_IDS : TMDB_GENRE_IDS;

        const genre1 = isTV ? "Drama" : "Horror";
        const genre2 = isTV ? "Comedy" : "Animation";

        const endpoints = {
          popular: `${base}/${type}/popular?api_key=${TMDB_API_KEY}&language=en-US`,
          acclaimed: `${base}/${type}/top_rated?api_key=${TMDB_API_KEY}&language=en-US`,
          newReleases: `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=popularity.desc&${isTV ? "first_air_date.gte" : "primary_release_date.gte"}=${NEW_RELEASE_YEAR}-01-01`,
          genre1: `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=popularity.desc&with_genres=${gIds[genre1] || 18}`,
          genre2: `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=popularity.desc&with_genres=${gIds[genre2] || 16}`,
          genre3: isTV
            ? `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=popularity.desc&with_genres=${gIds["Sci-Fi & Fantasy"] || 10765}`
            : `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=popularity.desc&with_genres=35`,
          genre4: isTV
            ? null
            : `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=popularity.desc&with_genres=10749`,
          classics: `${base}/discover/${type}?api_key=${TMDB_API_KEY}&language=en-US&sort_by=vote_count.desc&${isTV ? "first_air_date.lte" : "primary_release_date.lte"}=${isTV ? "2005" : "1990"}-12-31`,
        };

        // Fetch "For You" using TMDB's similar movies/shows for your top picks
        var forYouEndpoint = null;
        let forYouPromise = Promise.resolve({ movies: [], totalPages: 0, nextPage: 3 });
        if (rankedList && rankedList.length >= 3) {
          // Pick up to 5 top-ranked movies with real TMDB IDs
          var topPicks = rankedList.slice(0, 10).filter(function(m) {
            return typeof m.id === "number" || (typeof m.id === "string" && m.id.indexOf("custom_") !== 0);
          }).slice(0, 5);

          if (topPicks.length > 0) {
            // Fetch similar movies for each top pick in parallel
            var similarPromises = topPicks.map(function(m) {
              var url = base + "/" + type + "/" + m.id + "/similar?api_key=" + TMDB_API_KEY + "&language=en-US&page=1";
              return fetch(url).then(function(r) { return r.json(); }).then(function(data) {
                return parseTMDBResults(data.results || [], gMap, isTV);
              }).catch(function() { return []; });
            });

            forYouPromise = Promise.all(similarPromises).then(function(results) {
              // Merge all similar results, dedupe, prioritize unranked
              var seen = new Set();
              var all = [];
              results.forEach(function(movies) {
                movies.forEach(function(m) {
                  if (!seen.has(m.id) && m.poster) {
                    seen.add(m.id);
                    all.push(m);
                  }
                });
              });
              var unranked = all.filter(function(m) { return !rankedIds.has(m.id); });
              var ranked = all.filter(function(m) { return rankedIds.has(m.id); });
              var movies = unranked.concat(ranked).slice(0, 40);
              return { movies: movies, totalPages: 1, nextPage: 2 };
            });
          } else {
            // Fallback to genre-based discover if no valid TMDB IDs
            var topHalf = rankedList.slice(0, Math.ceil(rankedList.length / 2));
            var genreCounts = {};
            topHalf.forEach(function(m) { if (m.genre) genreCounts[m.genre] = (genreCounts[m.genre] || 0) + 1; });
            var topGenre = Object.entries(genreCounts).sort(function(a, b) { return b[1] - a[1]; })[0];
            if (topGenre) {
              var topGenreId = gIds[topGenre[0]];
              if (topGenreId) {
                forYouEndpoint = base + "/discover/" + type + "?api_key=" + TMDB_API_KEY + "&language=en-US&sort_by=vote_average.desc&vote_count.gte=100&with_genres=" + topGenreId;
                forYouPromise = fetchTMDBCategory(forYouEndpoint, rankedIds, gMap, isTV, 20);
              }
            }
          }
        }

        // Store endpoints for pagination
        endpointsRef.current = Object.assign({}, endpoints, { forYou: forYouEndpoint, _gMap: gMap, _isTV: isTV });

        var emptyResult = { movies: [], totalPages: 0, nextPage: 3 };
        Promise.all([
          forYouPromise,
          fetchTMDBCategory(endpoints.popular, rankedIds, gMap, isTV, 20),
          fetchTMDBCategory(endpoints.acclaimed, rankedIds, gMap, isTV, 20),
          fetchTMDBCategory(endpoints.newReleases, rankedIds, gMap, isTV, 20),
          fetchTMDBCategory(endpoints.genre1, rankedIds, gMap, isTV, 15),
          fetchTMDBCategory(endpoints.genre2, rankedIds, gMap, isTV, 15),
          fetchTMDBCategory(endpoints.genre3, rankedIds, gMap, isTV, 15),
          endpoints.genre4 ? fetchTMDBCategory(endpoints.genre4, rankedIds, gMap, isTV, 15) : Promise.resolve(emptyResult),
          fetchTMDBCategory(endpoints.classics, rankedIds, gMap, isTV, 15),
        ]).then(function(results) {
          var keys = ["forYou", "popular", "acclaimed", "newReleases", "g1", "g2", "g3", "g4", "classics"];
          var epKeys = ["forYou", "popular", "acclaimed", "newReleases", "genre1", "genre2", "genre3", "genre4", "classics"];
          var state = {};
          keys.forEach(function(k, i) {
            var r = results[i];
            state[k] = { movies: r.movies, totalPages: r.totalPages, nextPage: r.nextPage, loading: false, endpoint: endpointsRef.current[epKeys[i]] || null };
          });
          setTmdbCats(state);
        });

        rankedCountRef.current = rankedIds.size;
      }, [isTV, rankedIds.size]);

      // Close expanded view on Escape
      useEffect(function() {
        function handleKey(e) { if (e.key === "Escape") setExpandedCat(null); }
        document.addEventListener("keydown", handleKey);
        return function() { document.removeEventListener("keydown", handleKey); };
      }, []);

      // Load more movies for a category (with throttle)
      var loadThrottleRef = useRef({});
      function loadMoreMovies(catKey) {
        var now = Date.now();
        if (loadThrottleRef.current[catKey] && now - loadThrottleRef.current[catKey] < 800) return;
        loadThrottleRef.current[catKey] = now;

        var catData = tmdbCats[catKey];
        if (!catData || !catData.endpoint || catData.loading) return;
        if (catData.nextPage > catData.totalPages) return;
        var ep = endpointsRef.current;
        var gMap = ep._gMap;
        var tvMode = ep._isTV;

        // Capture what we need before async work
        var endpoint = catData.endpoint;
        var pageToFetch = catData.nextPage;

        // Set loading
        setTmdbCats(function(prev) {
          var updated = Object.assign({}, prev);
          updated[catKey] = Object.assign({}, updated[catKey], { loading: true });
          return updated;
        });

        // Build existingIds from fresh state inside the updater callback
        var existingIds = new Set((catData.movies || []).map(function(m) { return m.id; }));
        fetchTMDBPage(endpoint, pageToFetch, gMap, tvMode, existingIds).then(function(result) {
          setTmdbCats(function(prev) {
            var old = prev[catKey];
            if (!old) return prev;
            // Dedupe against current state (not stale closure)
            var currentIds = new Set(old.movies.map(function(m) { return m.id; }));
            var fresh = result.movies.filter(function(m) { return !currentIds.has(m.id); });
            var updated = Object.assign({}, prev);
            updated[catKey] = Object.assign({}, old, {
              movies: old.movies.concat(fresh),
              nextPage: old.nextPage + 1,
              totalPages: result.totalPages || old.totalPages,
              loading: false,
            });
            return updated;
          });
        });
      }

      // Helper to get movies array from tmdbCats (handles new structure)
      function getTmdbMovies(key) {
        var d = tmdbCats[key];
        if (!d) return [];
        return d.movies || d;
      }

      const categories = useMemo(() => {
        const db = localDb;
        const genre1 = isTV ? "Drama" : "Horror";
        const genre2 = isTV ? "Comedy" : "Animation";
        const genre3Label = isTV ? "Sci-Fi & Fantasy" : "Comedy";
        const genre4Label = isTV ? null : "Romance";
        const forYouTitle = isTV ? "Shows You May Like" : "Movies You May Like";

        // Helper: merge local DB results with TMDB results, preferring unranked
        // localLimit caps how many local DB items to include (prevents dumping thousands)
        function mergeResults(localItems, tmdbItems, localLimit) {
          var maxLocal = localLimit || 10;
          var localUnranked = localItems.filter(m => !rankedIds.has(m.id)).slice(0, maxLocal);
          const merged = new Map();
          localUnranked.forEach(m => merged.set(m.id, m));
          (tmdbItems || []).filter(m => !rankedIds.has(m.id)).forEach(m => { if (!merged.has(m.id)) merged.set(m.id, m); });
          // Fill with ranked only if very few results
          if (merged.size < 5) {
            localItems.filter(m => rankedIds.has(m.id)).slice(0, 5).forEach(m => { if (!merged.has(m.id)) merged.set(m.id, m); });
            (tmdbItems || []).filter(m => rankedIds.has(m.id)).forEach(m => { if (!merged.has(m.id)) merged.set(m.id, m); });
          }
          return [...merged.values()];
        }

        const popularIds = isTV ? POPULAR_TV_IDS : POPULAR_MOVIE_IDS;
        const popularIdSet = new Set(popularIds);

        const cats = [];

        // NYT 100 Best, in list order
        const nytList = isTV ? NYT_TV : NYT_MOVIES;
        if (nytList.length > 0) {
          cats.push({ title: isTV ? "NYT\u2019s 100 Best TV Shows" : "NYT\u2019s 100 Best Movies", catKey: "nyt", movies: nytList, nyt: true });
        }

        // For You
        const localForYou = rankedList && rankedList.length >= 3 ? (() => {
          const topHalf = rankedList.slice(0, Math.ceil(rankedList.length / 2));
          const genreCounts = {};
          const decadeCounts = {};
          topHalf.forEach(m => {
            if (m.genre) genreCounts[m.genre] = (genreCounts[m.genre] || 0) + 1;
            const decade = Math.floor(parseInt(m.year) / 10) * 10;
            if (decade) decadeCounts[decade] = (decadeCounts[decade] || 0) + 1;
          });
          const topGenres = Object.entries(genreCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(e => e[0]);
          const topDecades = Object.entries(decadeCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(e => Number(e[0]));
          return db.filter(m => !rankedIds.has(m.id) && (topGenres.includes(m.genre) || topDecades.includes(Math.floor(parseInt(m.year) / 10) * 10)));
        })() : [];
        const forYou = mergeResults(localForYou, getTmdbMovies("forYou"));
        if (forYou.length > 0) cats.push({ title: forYouTitle, catKey: "forYou", movies: forYou });

        // Popular
        cats.push({ title: "Popular", catKey: "popular", movies: mergeResults(db.filter(m => popularIdSet.has(m.id)), getTmdbMovies("popular")) });

        // Critically Acclaimed
        const localAcclaimed = db.filter(m => m.rating && m.rating >= 8.0);
        const acclaimedMerged = mergeResults(localAcclaimed, getTmdbMovies("acclaimed"));
        if (acclaimedMerged.length > 0) cats.push({ title: "Critically Acclaimed", catKey: "acclaimed", movies: acclaimedMerged });

        // New Releases
        cats.push({ title: "New Releases", catKey: "newReleases", movies: mergeResults(db.filter(m => parseInt(m.year) >= NEW_RELEASE_YEAR), getTmdbMovies("newReleases")) });

        // Genre rows
        cats.push({ title: genre1, catKey: "g1", movies: mergeResults(db.filter(m => m.genre === genre1), getTmdbMovies("g1")) });
        cats.push({ title: genre2, catKey: "g2", movies: mergeResults(db.filter(m => m.genre === genre2), getTmdbMovies("g2")) });
        cats.push({ title: genre3Label, catKey: "g3", movies: mergeResults(
          isTV ? db.filter(m => m.genre === "Sci-Fi & Fantasy") : db.filter(m => m.genre === "Comedy"),
          getTmdbMovies("g3")
        ) });
        if (genre4Label) {
          cats.push({ title: genre4Label, catKey: "g4", movies: mergeResults(db.filter(m => m.genre === "Romance"), getTmdbMovies("g4")) });
        }

        // Classics
        const classicYear = isTV ? 2005 : 1990;
        cats.push({ title: "Classics", catKey: "classics", movies: mergeResults(db.filter(m => parseInt(m.year) <= classicYear), getTmdbMovies("classics")) });

        return cats;
      }, [localDb, isTV, tmdbCats, rankedIds.size, rankedList && rankedList.length >= 3 ? rankedList.slice(0, Math.ceil(rankedList.length / 2)).map(m => m.id).join(",") : ""]);

      // Render a single movie card (shared between row and expanded grid)
      function renderCard(m, cat) {
        var isRanked = rankedIds.has(m.id);
        var isWatchlisted = watchlistIds && watchlistIds.has(m.id);
        var nytRank = cat && cat.nyt ? nytRankFor(m.id, isTV) : null;
        return (
          <div key={m.id} className={"rec-card" + (isRanked ? " ranked" : "")}
            onClick={function() { if (!isRanked && !isWatchlisted) { setExpandedCat(null); onSelect(m); } }}>
            {nytRank && <div className="rec-card-nyt-rank">{nytRank}</div>}
            {isRanked && <div className="rec-card-badge">Ranked</div>}
            {isWatchlisted && <div className="rec-card-badge" style={{background:"rgba(245,197,24,0.9)"}}>&#x2605;</div>}
            <Poster poster={m.poster} title={m.title}
              style={{ width: "100%", height: "auto", aspectRatio: "2/3", borderRadius: 8 }} />
            <div className="rec-card-title">{m.title}</div>
            <div className="rec-card-year">{m.year}</div>
          </div>
        );
      }

      // Track how many cards each row shows (start small, grow on scroll)
      var ROW_INITIAL = 20;
      var ROW_STEP = 20;
      var [rowLimits, setRowLimits] = useState({});

      function getRowLimit(catKey) {
        return rowLimits[catKey] || ROW_INITIAL;
      }

      function expandRowLimit(catKey) {
        setRowLimits(function(prev) {
          var cur = prev[catKey] || ROW_INITIAL;
          var updated = Object.assign({}, prev);
          updated[catKey] = cur + ROW_STEP;
          return updated;
        });
      }

      // Handle horizontal scroll to load more
      function handleRowScroll(e, catKey) {
        var el = e.target;
        if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 300) {
          // First expand the rendered window
          var limit = getRowLimit(catKey);
          var catData = tmdbCats[catKey];
          var totalAvailable = 0;
          for (var ci = 0; ci < categories.length; ci++) {
            if (categories[ci].catKey === catKey) { totalAvailable = categories[ci].movies.length; break; }
          }
          if (limit < totalAvailable) {
            expandRowLimit(catKey);
          } else {
            // Already showing all available, fetch more from TMDB
            loadMoreMovies(catKey);
          }
        }
      }

      // Handle expanded grid scroll to load more
      function handleGridScroll(e, catKey) {
        var el = e.target;
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 300) {
          loadMoreMovies(catKey);
        }
      }

      // Get fresh category from categories array (avoids stale expandedCat reference)
      var freshExpandedCat = expandedCat ? categories.find(function(c) { return c.catKey === expandedCat.catKey; }) || expandedCat : null;

      // Get all movies for expanded view (merged fresh category + all TMDB pages)
      function getExpandedMovies() {
        if (!freshExpandedCat) return [];
        var tmdbData = tmdbCats[freshExpandedCat.catKey];
        var tmdbMovies = tmdbData ? (tmdbData.movies || []) : [];
        var seen = new Set(freshExpandedCat.movies.map(function(m) { return m.id; }));
        var extra = tmdbMovies.filter(function(m) { return !seen.has(m.id); });
        return freshExpandedCat.movies.concat(extra);
      }

      var expandedTmdbData = freshExpandedCat ? tmdbCats[freshExpandedCat.catKey] : null;
      var isLoadingExpanded = expandedTmdbData && expandedTmdbData.loading;
      var hasMoreExpanded = expandedTmdbData && expandedTmdbData.nextPage <= expandedTmdbData.totalPages;

      return (
        <div className="recs-section">
          {categories.map(function(cat) {
            var catLoading = tmdbCats[cat.catKey] && tmdbCats[cat.catKey].loading;
            var limit = getRowLimit(cat.catKey);
            var visibleMovies = cat.movies.slice(0, limit);
            return (
              <div key={cat.title} className="recs-category">
                <div className="recs-category-title" onClick={function() { setExpandedCat(cat); loadMoreMovies(cat.catKey); }}>
                  {cat.title} <span className="expand-hint">See all &rsaquo;</span>
                </div>
                {cat.nyt && <NytProgress list={cat.movies} rankedIds={rankedIds} watchlistIds={watchlistIds} isTV={isTV} />}
                <div className="recs-row" onScroll={function(e) { handleRowScroll(e, cat.catKey); }}>
                  {visibleMovies.map(function(m) { return renderCard(m, cat); })}
                  {catLoading && <div className="recs-row-loader"><div className="recs-spinner"></div></div>}
                </div>
              </div>
            );
          })}

          {freshExpandedCat && (
            <div className="expanded-cat-overlay" onClick={function() { setExpandedCat(null); }}>
              <div className="expanded-cat-modal" onClick={function(e) { e.stopPropagation(); }}>
                <div className="expanded-cat-header">
                  <h2>{freshExpandedCat.title}</h2>
                  <button className="expanded-cat-close" onClick={function() { setExpandedCat(null); }}>&times;</button>
                </div>
                {freshExpandedCat.nyt && (
                  <div className="expanded-cat-sub">
                    <NytProgress list={freshExpandedCat.movies} rankedIds={rankedIds} watchlistIds={watchlistIds} isTV={isTV} />
                  </div>
                )}
                <div className="expanded-cat-grid" onScroll={function(e) { handleGridScroll(e, freshExpandedCat.catKey); }}>
                  {getExpandedMovies().map(function(m) { return renderCard(m, freshExpandedCat); })}
                  {isLoadingExpanded && <div className="expanded-cat-loader"><div className="recs-spinner"></div></div>}
                  {!isLoadingExpanded && !hasMoreExpanded && <div className="expanded-cat-end">That's all!</div>}
                </div>
              </div>
            </div>
          )}
        </div>
      );
    }

    // ─── Search Bar ─────────────────────────────────────────────
    function SearchBar({ onSelect, onBookmark, onRerank, rankedIds, watchlistIds, localDb, searchFn, placeholder, customLabel, dupeLabel }) {
      const [query, setQuery] = useState("");
      const [open, setOpen] = useState(false);
      const [tmdbResults, setTmdbResults] = useState([]);
      const [searching, setSearching] = useState(false);
      const containerRef = useRef(null);
      const debounceRef = useRef(null);

      // Local results (instant)
      const localResults = useMemo(() => {
        if (!query.trim()) return [];
        const q = query.toLowerCase();
        return (localDb || MOVIE_DB).filter(m =>
          m.title.toLowerCase().includes(q) || m.year.includes(q) || m.genre.toLowerCase().includes(q)
        ).slice(0, 10);
      }, [query, localDb]);

      // TMDB live search (debounced)
      const activeFn = searchFn || searchTMDB;
      useEffect(() => {
        if (!TMDB_API_KEY || !query.trim() || query.trim().length < 2) {
          setTmdbResults([]); setSearching(false); return;
        }
        setSearching(true);
        clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(async () => {
          const results = await activeFn(query.trim());
          setTmdbResults(results);
          setSearching(false);
        }, 350);
        return () => clearTimeout(debounceRef.current);
      }, [query, activeFn]);

      // Merge: local first, then TMDB results not already in local
      const results = useMemo(() => {
        const localIds = new Set(localResults.map(m => m.id));
        const extra = tmdbResults.filter(m => !localIds.has(m.id));
        return [...localResults, ...extra].slice(0, 15);
      }, [localResults, tmdbResults]);

      useEffect(() => { setOpen(results.length > 0 || query.trim().length > 0); }, [results, query]);

      useEffect(() => {
        function handleClick(e) {
          if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false);
        }
        document.addEventListener("mousedown", handleClick);
        return () => document.removeEventListener("mousedown", handleClick);
      }, []);

      function handleSelect(movie) {
        if (rankedIds.has(movie.id)) {
          if (onRerank) { setQuery(""); setOpen(false); onRerank(movie); }
          return;
        }
        setQuery(""); setOpen(false); onSelect(movie);
      }

      function handleAddCustom() {
        const title = query.trim();
        if (!title) return;
        setQuery(""); setOpen(false);
        onSelect({ id: "custom_" + Date.now(), title, year: "", genre: "", poster: null });
      }

      return (
        <div className="search-section" ref={containerRef}>
          <input className="search-input" type="text" placeholder={placeholder || "Search for a movie to rank..."}
            value={query} onChange={e => setQuery(e.target.value)}
            onFocus={() => query.trim() && setOpen(true)} />
          {open && (
            <div className="search-results">
              {results.map(m => {
                const isDupe = rankedIds.has(m.id);
                return (
                  <div key={m.id} className="search-item" style={isDupe && !onRerank ? { opacity: 0.5 } : {}}
                    onClick={() => handleSelect(m)}>
                    <Poster poster={m.poster} title={m.title} className="search-item-poster" />
                    <div className="search-item-info">
                      <div className="search-item-title">{m.title}</div>
                      <div className="search-item-year">{m.year} &middot; {m.genre}</div>
                    </div>
                    {isDupe && onRerank && <span className="search-item-dupe" style={{color:"var(--accent)", cursor:"pointer"}}>Re-rank ↻</span>}
                    {isDupe && !onRerank && <span className="search-item-dupe">{dupeLabel || "Already ranked"}</span>}
                    {onBookmark && !isDupe && (
                      <button className={`bookmark-btn ${watchlistIds && watchlistIds.has(m.id) ? "bookmarked" : ""}`}
                        disabled={watchlistIds && watchlistIds.has(m.id)}
                        onClick={(e) => { e.stopPropagation(); onBookmark(m); }}
                        title={watchlistIds && watchlistIds.has(m.id) ? "On watchlist" : "Add to watchlist"}>
                        {watchlistIds && watchlistIds.has(m.id) ? "\u2605" : "\u2606"}
                      </button>
                    )}
                  </div>
                );
              })}
              {searching && <div style={{textAlign:"center",padding:"10px",color:"var(--text-muted)",fontSize:"0.85rem"}}>Searching TMDB...</div>}
              {query.trim() && (
                <div className="search-add-custom" onClick={handleAddCustom}>
                  <div className="search-add-icon">+</div>
                  <div>Add "{query.trim()}" as custom {customLabel || "movie"}</div>
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    // ─── Comparison View ────────────────────────────────────────
    function ComparisonView({ session, onChoice, onCancel, onWatchlist, onSkip, itemLabel }) {
      const [picked, setPicked] = useState(null);
      useEffect(() => { setPicked(null); }, [session && session.step, session && session.newMovie && session.newMovie.id]);
      useEffect(() => {
        if (!session || session.done) return;
        function handleKey(e) { if (e.key === "Escape") onCancel(); }
        document.addEventListener("keydown", handleKey);
        return () => document.removeEventListener("keydown", handleKey);
      }, [session]);
      if (!session || session.done) return null;
      const { newMovie, compareMovie, step, maxSteps } = session;

      var compareScore;
      if (session.phase === 1) {
        const globalMid = globalIndexOf(session.list, session.genreList[session.mid]);
        compareScore = globalMid >= 0 ? getScore(globalMid, session.list.length) : undefined;
      } else {
        compareScore = getScore(session.mid, session.list.length);
      }

      function handleChoice(isNew) {
        if (picked) return;
        setPicked(isNew ? "new" : "compare");
        setTimeout(() => onChoice(isNew), 200);
      }

      function Card({ movie, onClick, score, pickedState }) {
        var klass = "comparison-card";
        if (pickedState === "winner") klass += " is-winning";
        else if (pickedState === "loser") klass += " is-losing";
        return (
          <div className={klass} onClick={onClick}>
            <Poster poster={movie.poster} title={movie.title} size="lg" />
            <div className="comparison-card-info">
              <div className="comparison-card-title">{movie.title}</div>
              <div className="comparison-card-year">
                {movie.year}{movie.genre ? ` \u00b7 ${movie.genre}` : ""}
                {score !== undefined && (
                  <span className={`score-badge ${scoreClass(score)}`} style={{marginLeft: 8, fontSize: "0.7rem", padding: "2px 6px"}}>
                    {score.toFixed(1)}
                  </span>
                )}
              </div>
              <div className="comparison-label">I prefer this</div>
            </div>
          </div>
        );
      }

      const totalCells = Math.max(maxSteps, 1);
      const currentCell = Math.min(step, totalCells - 1);
      const stripCells = [];
      for (var sc = 0; sc < totalCells; sc++) {
        var cellClass = "comparison-strip-cell";
        if (sc < step) cellClass += " filled";
        if (sc === currentCell) cellClass += " current";
        stripCells.push(<span key={sc} className={cellClass} />);
      }

      return (
        <div className="comparison-overlay">
          <div className="comparison-box">
            <div className="comparison-title">Which {itemLabel || "movie"} do you <em>prefer?</em></div>
            <div className="comparison-strip" role="progressbar"
              aria-valuenow={step + 1} aria-valuemin={1} aria-valuemax={totalCells}
              aria-label={`Comparison ${step + 1} of ~${totalCells}`}>
              {stripCells}
            </div>
            <div className="comparison-strip-text">Comparison {step + 1} / ~{totalCells}</div>
            {session.phase === 1 && (
              <div style={{fontSize:"0.72rem", color:"var(--text-muted)", marginTop:2}}>
                Finding rank among {newMovie.genre} movies\u2026
              </div>
            )}
            {session.phase === 2 && (
              <div style={{fontSize:"0.72rem", color:"var(--text-muted)", marginTop:2}}>
                Pinpointing exact position\u2026
              </div>
            )}
            <div className="comparison-cards">
              <Card movie={newMovie} onClick={() => handleChoice(true)}
                pickedState={picked === "new" ? "winner" : picked === "compare" ? "loser" : null} />
              <Card movie={compareMovie} onClick={() => handleChoice(false)} score={compareScore}
                pickedState={picked === "compare" ? "winner" : picked === "new" ? "loser" : null} />
            </div>
            <div style={{display:"flex",gap:"8px",justifyContent:"center",marginTop:"16px",flexWrap:"wrap"}}>
              {onWatchlist && (
                <button className="comparison-cancel" onClick={onWatchlist}
                  style={{borderColor:"var(--gold)",color:"var(--gold)",marginTop:0}}>
                  &#x2606; Add to Watchlist
                </button>
              )}
              {onSkip && (
                <button className="comparison-cancel" onClick={onSkip}
                  style={{borderColor:"var(--accent)",color:"var(--accent)",marginTop:0}}>
                  &#x1F3B2; Can't Decide
                </button>
              )}
              <button className="comparison-cancel" onClick={onCancel} style={{marginTop:0}}>Cancel</button>
            </div>
          </div>
        </div>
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
    function genreKey(id, isTV) { return (isTV ? "tv:" : "movie:") + id; }

    // A list's looked-up genres, and how many have arrived (to redraw when more do).
    // Until a title's arrive, or if they can't, the genre it keeps stands in.
    function useGenreBook(list, isTV) {
      const [found, setFound] = useState(0);
      const [retry, setRetry] = useState(0);
      const ids = list.map(m => m.id).join(",");
      useEffect(function() {
        var missing = list.map(m => m.id).filter(id => /^\d+$/.test(String(id)))
          .filter(id => !genreBook[genreKey(id, isTV)] && !genreAsking.has(genreKey(id, isTV)));
        if (!missing.length) return;
        missing.forEach(id => genreAsking.add(genreKey(id, isTV)));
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
          if (got) {
            try { localStorage.setItem(GENRE_BOOK_KEY, JSON.stringify(genreBook)); } catch (e) {}
            setFound(n => n + got);
          }
          // Stopped for a newer list: whatever was left goes round again.
          if (stopped && queue.length) setRetry(n => n + 1);
        });
        return function() { stopped = true; };
      }, [ids, isTV, retry]);
      const known = useCallback(id => genreBook[genreKey(id, isTV)], [isTV]);
      return [known, found];
    }

    // ─── Ranked List (with optional read-only mode) ─────────────
    function RankedList({ list, onRemove, onClear, onShare, onShareCard, onMove, readOnly, user, onAddMovie, onBookmark, rankedIds, watchlistIds, itemLabel, onMovieClick, isPrivate, canTogglePrivate, onTogglePrivate, onImport, onUndoImport }) {
      const [confirmClear, setConfirmClear] = useState(false);
      const [confirmUndo, setConfirmUndo] = useState(false);
      const [genreFilter, setGenreFilter] = useState(null);
      const [dragIndex, setDragIndex] = useState(null);
      const [overIndex, setOverIndex] = useState(null);
      const [rankShowAll, setRankShowAll] = useState(false);
      const RANK_INITIAL_LIMIT = 50;
      const listRef = useRef(null);
      const isDraggingRef = useRef(false);
      const startPosRef = useRef({ x: 0, y: 0, index: null });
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

      function computeOverIndex(clientY) {
        if (!listRef.current) return null;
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
          }
        }, 16);
      }

      function stopAutoScroll() {
        if (scrollIntervalRef.current) { clearInterval(scrollIntervalRef.current); scrollIntervalRef.current = null; }
      }

      function removeClone() {
        if (cloneRef.current) { cloneRef.current.remove(); cloneRef.current = null; }
      }

      function handleDragStart(e, index) {
        if (e.target.closest && e.target.closest("button")) return;
        startPosRef.current = { x: e.clientX, y: e.clientY, index: index };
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

          // Cache item rects relative to list container
          if (listRef.current) {
            var items = listRef.current.querySelectorAll(".ranked-item");
            var listTop = listRef.current.getBoundingClientRect().top;
            itemRectsRef.current = Array.from(items).map(function(el) {
              var r = el.getBoundingClientRect();
              return { top: r.top - listTop + listRef.current.scrollTop, height: r.height };
            });
          }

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
            document.body.appendChild(clone);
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
        if (isDraggingRef.current && startPosRef.current.index !== null && onMove) {
          var fromDisplay = startPosRef.current.index;
          var toDisplay = overIndex;
          if (toDisplay !== null) {
            // Within a genre, or above "Show all", a title lands just above the one it's
            // dropped in front of, or just below the last one shown, not at the very end.
            var shown = filteredList.map(m => indexMap.get(m.id));
            var move = wholeListMove([fromDisplay], toDisplay, shown);
            if (move) onMove(list[move.source[0]].id, move.destination < list.length ? list[move.destination].id : null);
          }
        }
        removeClone();
        stopAutoScroll();
        setDragIndex(null);
        setOverIndex(null);
        isDraggingRef.current = false;
        startPosRef.current = { x: 0, y: 0, index: null };
      }

      function handleDragCancel(e) {
        removeClone();
        stopAutoScroll();
        setDragIndex(null);
        setOverIndex(null);
        isDraggingRef.current = false;
        startPosRef.current = { x: 0, y: 0, index: null };
      }

      if (total === 0 && !readOnly) {
        return (
          <div className="ranked-section">
            <h2 style={{ marginBottom: 16 }}>Your Rankings</h2>
            <div className="ranked-empty">
              <p>{itemLabel === "TV show" ? "\uD83D\uDCFA" : "\uD83C\uDFAC"}</p>
              <p>Search or pick a {itemLabel || "movie"} above to start ranking!</p>
            </div>
          </div>
        );
      }

      if (total === 0 && readOnly) {
        return (
          <div className="ranked-section">
            <div className="ranked-empty">
              <p>{itemLabel === "TV show" ? "\uD83D\uDCFA" : "\uD83C\uDFAC"}</p>
              <p>No {itemLabel || "movie"}s ranked yet.</p>
            </div>
          </div>
        );
      }

      return (
        <div className="ranked-section">
          <div className="ranked-header">
            <h2>{readOnly ? "Rankings" : "Your Rankings"} ({genreFilter ? `${filteredList.length} of ${total} \u00b7 ${genreFilter}` : total})</h2>
            {!readOnly && (
              <div className="ranked-header-btns">
                {user && onTogglePrivate && (
                  <button className={`private-toggle ${isPrivate ? "active" : ""}`} disabled={!canTogglePrivate} onClick={onTogglePrivate}
                    aria-label={isPrivate ? "Private account. Make it public" : "Public account. Make it private"}
                    title={isPrivate ? "Private account" : "Public account"}>
                    {isPrivate ? "\uD83D\uDD12" : "\uD83D\uDD13"}
                  </button>
                )}
                {user && onImport && (
                  <button className="share-btn" onClick={onImport}>
                    <span>&#x1F4E5;</span> Import
                  </button>
                )}
                {user && onUndoImport && localStorage.getItem("movi-import-backup") && (Date.now() - parseInt(localStorage.getItem("movi-import-backup-time") || "0")) < 86400000 && (
                  <button className="share-btn" onClick={() => setConfirmUndo(true)} style={{background: "var(--surface2)"}}>
                    <span>&#x21A9;</span> Undo Import
                  </button>
                )}
                {user && onShare && (
                  <button className="share-btn" onClick={onShare}>
                    <span>&#x1F517;</span> Share
                  </button>
                )}
                {onShareCard && list.length > 0 && (
                  <button className="share-btn" onClick={() => onShareCard(list[0])}>
                    <span>&#x1F4E3;</span> Card
                  </button>
                )}
                <button className="clear-btn" onClick={() => setConfirmClear(true)}>Clear All</button>
              </div>
            )}
          </div>
          {genres.length > 1 && (
            <div className="genre-pills">
              <button className={"genre-pill" + (!genreFilter ? " active" : "")} onClick={() => setGenreFilter(null)}>All</button>
              {genres.map(({ name: g }) => (
                <button key={g} className={"genre-pill" + (genreFilter === g ? " active" : "")} onClick={() => setGenreFilter(genreFilter === g ? null : g)}>{g}</button>
              ))}
            </div>
          )}
          <div className={"ranked-list" + (dragIndex !== null ? " is-dragging" : "")} ref={listRef}>
            {displayList.map((movie, displayIdx) => {
              var i = indexMap.has(movie.id) ? indexMap.get(movie.id) : list.indexOf(movie);
              const score = getScore(i, total);
              var itemClass = "ranked-item";
              if (dragIndex === displayIdx) itemClass += " dragging-source";
              if (overIndex === displayIdx && overIndex !== dragIndex && overIndex !== dragIndex + 1) itemClass += " drop-before";
              return (
                <div key={movie.id} className={itemClass} style={{"--score-scale": Math.max(0.04, Math.min(1, score / 10))}}>
                  <div className="ranked-item-tap" onClick={() => onMovieClick && onMovieClick(movie)}>
                    <div className="rank-number">{i + 1}</div>
                    <Poster poster={movie.poster} title={movie.title}
                      className={movie.poster ? "ranked-poster" : "ranked-poster-ph poster-placeholder"} />
                    <div className="ranked-item-info">
                      <div className="ranked-item-title">{movie.title}</div>
                      <div className="ranked-item-year">
                        {movie.year}{movie.genre ? ` \u00b7 ${movie.genre}` : ""}
                        <NytTag id={movie.id} isTV={itemLabel === "TV show"} />
                      </div>
                    </div>
                    <div className={`score-badge ${scoreClass(score)}`}>{score.toFixed(1)}</div>
                  </div>
                  {!readOnly && onMove && (
                    <div className="drag-handle"
                      onPointerDown={(e) => handleDragStart(e, displayIdx)}
                      onPointerMove={handleDragMove}
                      onPointerUp={handleDragEnd}
                      onPointerCancel={handleDragCancel}
                      title="Drag to reorder">&#x2807;</div>
                  )}
                  {!readOnly && <button className="remove-btn" onClick={(e) => { e.stopPropagation(); onRemove(movie.id); }} title="Remove">&#x2715;</button>}
                  {onBookmark && (
                    <button className={`bookmark-btn ${watchlistIds && watchlistIds.has(movie.id) ? "bookmarked" : ""}`}
                      disabled={watchlistIds && watchlistIds.has(movie.id) || (rankedIds && rankedIds.has(movie.id))}
                      onClick={(e) => { e.stopPropagation(); onBookmark(movie); }}
                      title={watchlistIds && watchlistIds.has(movie.id) ? "On watchlist" : "Add to watchlist"}>
                      {watchlistIds && watchlistIds.has(movie.id) ? "\u2605" : "\u2606"}
                    </button>
                  )}
                  {onAddMovie && (
                    <button className="profile-add-btn"
                      disabled={rankedIds && rankedIds.has(movie.id)}
                      onClick={(e) => { e.stopPropagation(); onAddMovie(movie); }}
                      title="Add to your rankings">
                      {rankedIds && rankedIds.has(movie.id) ? "Ranked" : "+ Add"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {hasMoreRanked && (
            <button className="show-more-ranked" onClick={() => setRankShowAll(true)}>
              Show all {filteredList.length} rankings &#x25BC;
            </button>
          )}
          {rankShowAll && filteredList.length > RANK_INITIAL_LIMIT && (
            <button className="show-more-ranked" onClick={() => setRankShowAll(false)}>
              Show less &#x25B2;
            </button>
          )}
          {confirmClear && (
            <div className="confirm-overlay">
              <div className="confirm-box">
                <p>Remove all {total} {itemLabel || "movie"}s from your rankings?</p>
                <div className="confirm-btns">
                  <button className="confirm-yes" onClick={() => { onClear(); setConfirmClear(false); }}>Yes, Clear All</button>
                  <button className="confirm-no" onClick={() => setConfirmClear(false)}>Cancel</button>
                </div>
              </div>
            </div>
          )}
          {confirmUndo && (
            <div className="confirm-overlay">
              <div className="confirm-box">
                <p>Restore your rankings to before the last import?</p>
                <div className="confirm-btns">
                  <button className="confirm-yes" onClick={() => { onUndoImport(); setConfirmUndo(false); }}>Yes, Undo Import</button>
                  <button className="confirm-no" onClick={() => setConfirmUndo(false)}>Cancel</button>
                </div>
              </div>
            </div>
          )}
        </div>
      );
    }

    // ─── Letterboxd Import Modal ─────────────────────────────────
    function LetterboxdImport({ onImport, onClose, existingCount }) {
      const [step, setStep] = useState("upload");
      const [progress, setProgress] = useState({ current: 0, total: 0 });
      const [matched, setMatched] = useState([]);
      const [failed, setFailed] = useState([]);
      const [showFailed, setShowFailed] = useState(false);

      function handleFile(e) {
        var file = e.target.files[0];
        if (!file) return;
        extractLetterboxdRatings(file).then(function(entries) {
          if (entries.length === 0) { alert("No rated movies found in file."); return; }
          setStep("matching");
          setProgress({ current: 0, total: entries.length });
          var matchedMovies = [];
          var failedMovies = [];
          function processNext(i) {
            if (i >= entries.length) {
              matchedMovies.sort(function(a, b) {
                if (b._lbRating !== a._lbRating) return b._lbRating - a._lbRating;
                return (b.rating || 0) - (a.rating || 0);
              });
              setMatched(matchedMovies.slice());
              setStep("results");
              return;
            }
            var entry = entries[i];
            lookupTMDB(entry.title, entry.year).then(function(movie) {
              if (movie) {
                movie._lbRating = entry.lbRating;
                matchedMovies.push(movie);
              } else {
                failedMovies.push(entry.title + (entry.year ? " (" + entry.year + ")" : ""));
              }
              setProgress({ current: i + 1, total: entries.length });
              setMatched(matchedMovies.slice());
              setFailed(failedMovies.slice());
              setTimeout(function() { processNext(i + 1); }, 100);
            });
          }
          processNext(0);
        }).catch(function(err) {
          alert("Error reading file: " + err.message);
        });
      }

      function handleImport(mode) {
        var cleanMovies = matched.map(function(m) {
          return { id: m.id, title: m.title, year: m.year, genre: m.genre, poster: m.poster, rating: m.rating };
        });
        var withRatings = matched.map(function(m) {
          return { id: m.id, title: m.title, year: m.year, genre: m.genre, poster: m.poster, rating: m.rating, _lbRating: m._lbRating };
        });
        onImport(cleanMovies, mode, withRatings);
      }

      if (step === "upload") {
        return (
          <div className="import-overlay" onClick={onClose}>
            <div className="import-modal" onClick={function(e) { e.stopPropagation(); }}>
              <h3>Import from Letterboxd</h3>
              <p>Export your Letterboxd data at <strong>letterboxd.com/settings/data</strong>, then upload the ZIP file below.</p>
              <label className="import-file-input">
                {"📁"} Choose ZIP or CSV file
                <input type="file" accept=".zip,.csv" onChange={handleFile}
                  style={{ display: "none" }} />
              </label>
              <div className="import-btns">
                <button className="import-btn import-btn-cancel" onClick={onClose}>Cancel</button>
              </div>
            </div>
          </div>
        );
      }

      if (step === "matching") {
        var pct = progress.total > 0 ? (progress.current / progress.total) * 100 : 0;
        return (
          <div className="import-overlay">
            <div className="import-modal" onClick={function(e) { e.stopPropagation(); }}>
              <h3>Matching movies...</h3>
              <div className="import-progress-bar">
                <div className="import-progress-fill" style={{ width: pct + "%" }}></div>
              </div>
              <div className="import-status">{progress.current} / {progress.total} movies processed</div>
              {failed.length > 0 && (
                <div className="import-status">{matched.length} matched, {failed.length} not found</div>
              )}
            </div>
          </div>
        );
      }

      return (
        <div className="import-overlay" onClick={onClose}>
          <div className="import-modal" onClick={function(e) { e.stopPropagation(); }}>
            <h3>Import Complete</h3>
            <div className="import-results">
              <div className="import-success">Matched {matched.length} of {matched.length + failed.length} movies</div>
              {failed.length > 0 && (
                <div>
                  <button className="import-failed-toggle" onClick={function() { setShowFailed(!showFailed); }}>
                    {showFailed ? "Hide" : "Show"} {failed.length} unmatched {failed.length === 1 ? "movie" : "movies"}
                  </button>
                  {showFailed && (
                    <div className="import-failed-list">
                      {failed.map(function(f, i) { return <div key={i}>{f}</div>; })}
                    </div>
                  )}
                </div>
              )}
            </div>
            {existingCount > 0 ? (
              <div>
                <div className="import-warning">You have {existingCount} existing rankings.</div>
                <div className="import-btns">
                  <button className="import-btn import-btn-primary" onClick={function() { handleImport("replace"); }}>Replace All</button>
                  <button className="import-btn import-btn-secondary" onClick={function() { handleImport("merge"); }}>Merge</button>
                  <button className="import-btn import-btn-cancel" onClick={onClose}>Cancel</button>
                </div>
              </div>
            ) : (
              <div className="import-btns">
                <button className="import-btn import-btn-primary" onClick={function() { handleImport("replace"); }}>Import {matched.length} Movies</button>
                <button className="import-btn import-btn-cancel" onClick={onClose}>Cancel</button>
              </div>
            )}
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

    // ─── Profile View (viewing someone else's rankings) ─────────
    function ProfileView({ uid, onBack, onAddMovie, onBookmark, rankedIds, tvRankedIds, watchlistIds, tvWatchlistIds, defaultTab, isAdmin, onTabChange, onMovieClick, ctx, myMovies, myTv, onToast, onReady }) {
      const [profile, setProfile] = useState(null);
      const [card, setCard] = useState(null);
      const [loading, setLoading] = useState(true);
      const [failed, setFailed] = useState(false);
      const [attempt, setAttempt] = useState(0);
      const [profileTab, setProfileTab] = useState(defaultTab || "movies");
      const [editedMovies, setEditedMovies] = useState(null);
      const [editedTv, setEditedTv] = useState(null);
      const [saving, setSaving] = useState(false);

      // A private account's lists open up the moment a request is approved, and
      // close again on unfollowing.
      const connected = ctx.connections.following.has(uid);
      useEffect(() => {
        let on = true;
        setFailed(false);
        Promise.all([
          // An admin's changes are saved from these, so they get the titles as stored.
          social.visibleProfiles([uid], { raw: isAdmin }).then(list => list[0] && { ...list[0], raw: isAdmin }),
          social.getCards([uid], { fresh: true }).then(m => m.get(uid) || null),
        ]).then(([p, c]) => {
          if (!on) return;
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
        <h1 className="profile-name">{name || "Someone"}</h1>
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
            {isAdmin && <div style={{color:"var(--gold)",fontSize:"0.75rem",fontWeight:600,marginBottom:4}}>ADMIN MODE{profile.isPrivate ? " \uD83D\uDD12 Private" : ""}</div>}
            {counts.length > 0 && <div className="profile-count">{counts.join(" · ")} ranked</div>}
            <div className="profile-subtabs" role="tablist">
              {[["movies", `Movies (${movieList.length})`], ["tv", `TV Shows (${tvList.length})`], ["diary", "Diary"]].map(([id, label]) => (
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
            <DiaryList ctx={ctx} uid={uid} onMovieClick={(movie, tv) => { onTabChange(tv ? "tv" : "movies"); onMovieClick(movie); }} />
          ) : editable ? (
            <RankedList list={activeList} readOnly={false}
              onRemove={handleAdminRemove} onMove={handleAdminMove}
              onClear={() => profileTab === "movies" ? setEditedMovies([]) : setEditedTv([])}
              onAddMovie={(movie) => onAddMovie(movie, profileTab === "tv" ? "tv" : "movies")}
              onBookmark={(movie) => onBookmark(movie, profileTab === "tv" ? "tv" : "movies")}
              rankedIds={activeIds} watchlistIds={activeWlIds}
              onMovieClick={onMovieClick}
              itemLabel={profileTab === "tv" ? "TV show" : "movie"} />
          ) : (
            <RankedList list={activeList} readOnly={true}
              onAddMovie={(movie) => onAddMovie(movie, profileTab === "tv" ? "tv" : "movies")}
              onBookmark={(movie) => onBookmark(movie, profileTab === "tv" ? "tv" : "movies")}
              rankedIds={activeIds} watchlistIds={activeWlIds}
              onMovieClick={onMovieClick}
              itemLabel={profileTab === "tv" ? "TV show" : "movie"} />
          )}
        </div>
      );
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

    function AuthBar({ user, onAppleSignIn, card, syncStatus, onAccount, onRestore, onSignIn, onSignOut, authLoading, authMode, setAuthMode,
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

      // Someone who gave no name. Apple's stand-in addresses mean nothing to anyone.
      const shownAs = user.displayName || (user.email && !user.email.endsWith("@privaterelay.appleid.com") ? user.email : "Signed in with Apple");
      return (
        <div className="auth-bar">
          <div className="auth-sync">
            <span className={"auth-sync-dot" + (syncStatus === "synced" ? "" : " pending")}></span>{" "}
            {{ synced: "Synced", saving: "Saving\u2026", loading: "Syncing\u2026", blocked: "Sync off" }[syncStatus] || "Waiting to sync"}
          </div>
          <div className="auth-user">
            <Avatar person={{ displayName: card ? card.displayName : shownAs, photoURL: user.photoURL }} size={null} className="auth-avatar" letterClass="auth-avatar-placeholder" />
            <span className="auth-name">{card ? card.displayName : shownAs}{card && <small className="person-username"> @{card.username}</small>}</span>
          </div>
          {card !== undefined && <button className="auth-btn auth-btn-signout" onClick={card ? onAccount : onRestore}>{card ? "Account" : "Backups"}</button>}
          <button className="auth-btn auth-btn-signout" onClick={onSignOut}>Sign out</button>
        </div>
      );
    }

    // ─── Backups ───────────────────────────────────────────────
    function Backups({ uid, onRestore, onDelete, onClose }) {
      const [items, setItems] = useState(null);
      const [failed, setFailed] = useState(false);
      useEffect(() => {
        cloud.listBackups(uid).then(setItems, e => { console.error("Failed to load backups:", e); setFailed(true); });
      }, [uid]);
      return (
        <div className="import-overlay" onClick={onClose}>
          <div className="import-modal" onClick={e => e.stopPropagation()}>
            <h3>Backups</h3>
            <p>A copy of your rankings is kept each day you use Movirank, and before a big removal such as Clear All. Restoring brings back missing titles and that copy's order. Anything you've ranked since stays.</p>
            {failed && <p>Backups couldn't be loaded.</p>}
            {!failed && !items && <div className="spinner"></div>}
            {items && items.length === 0 && <p>No backups yet.</p>}
            {items && items.map(({ label, data }) => (
              <div key={label} className="backup-row">
                <span>{new Date(label.slice(0, 10) + "T12:00:00").toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}
                  {label.length > 10 ? ", before a big removal" : ""}
                  <small>{(data.movies || []).length} movies, {(data.tvShows || []).length} shows</small></span>
                <button className="import-btn import-btn-secondary" onClick={() => onRestore(data)}>Restore</button>
              </div>
            ))}
            <button className="import-btn import-btn-secondary" onClick={onClose}>Close</button>
            {onDelete && <div className="social-links"><button className="social-danger" onClick={onDelete}>Delete account</button></div>}
          </div>
        </div>
      );
    }

    // ─── Stats & Insights ──────────────────────────────────────
    function StatsView({ rankedList, watchlist, isTV }) {
      const itemLabel = isTV ? "shows" : "movies";
      const total = rankedList.length;

      if (total === 0) {
        return <div className="stats-empty">Rank some {itemLabel} to see your stats!</div>;
      }

      const nytSeen = rankedList.filter(m => nytRankFor(m.id, isTV)).length;
      const { watchlist: wlCount, topGenre, genres: genreSorted, decades: decadeSorted, insights } =
        computeStats(rankedList, { isTV, watchlist: (watchlist || []).length, nytSeen });
      const maxGenre = genreSorted[0] ? genreSorted[0][1] : 1;
      const maxDecade = decadeSorted.length ? Math.max(...decadeSorted.map(d => d[1])) : 1;

      // Bar colors for genres
      const barColors = [
        "#e94560", "#00b4d8", "#ffd166", "#06d6a0", "#ef476f",
        "#118ab2", "#fca311", "#8338ec", "#ff6b6b", "#48bfe3"
      ];

      return (
        <div className="stats-content">
          <div className="stats-cards">
            <div className="stats-card">
              <div className="stats-card-number">{total}</div>
              <div className="stats-card-label">{itemLabel} ranked</div>
            </div>
            <div className="stats-card">
              <div className="stats-card-number">{wlCount}</div>
              <div className="stats-card-label">on watchlist</div>
            </div>
            <div className="stats-card">
              <div className="stats-card-number">{topGenre}</div>
              <div className="stats-card-label">top genre</div>
            </div>
            <div className="stats-card">
              <div className="stats-card-number">{genreSorted.length}</div>
              <div className="stats-card-label">genres</div>
            </div>
          </div>

          <h4 className="stats-section-title">Genre Breakdown</h4>
          <div className="stats-bar-chart">
            {genreSorted.slice(0, 10).map(([genre, count], i) => (
              <div className="stats-bar-row" key={genre}>
                <div className="stats-bar-label">{genre}</div>
                <div className="stats-bar-track">
                  <div className="stats-bar-fill" style={{
                    width: Math.round((count / maxGenre) * 100) + "%",
                    background: barColors[i % barColors.length],
                    opacity: 0.85
                  }} />
                </div>
                <div className="stats-bar-count">{count}</div>
              </div>
            ))}
          </div>

          <h4 className="stats-section-title">By Decade</h4>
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
                    <span className="stats-insight-icon">{ins.icon}</span>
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
    function Toast({ message, actionLabel, onAction, secondLabel, onSecond }) {
      if (!message) return null;
      return (
        <div className="toast">
          <span>{message}</span>
          {actionLabel && onAction && (
            <button className="toast-action" onClick={onAction}>{actionLabel}</button>
          )}
          {secondLabel && onSecond && (
            <button className="toast-action" onClick={onSecond}>{secondLabel}</button>
          )}
        </div>
      );
    }

    // ─── Share Card ─────────────────────────────────────────────
    // Renders the canvas card off-screen, then hands the resulting blob to the
    // share sheet / clipboard / download. Pre-rendering on open is required,
    // not an optimisation: navigator.share on iOS must be reached from the
    // click handler without an intervening await.
    function ShareCard({ item, user, isPrivate, onClose, onToast, onMakePublic }) {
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

      useEffect(function() {
        function onKey(e) { if (e.key === "Escape") onClose(); }
        if (item) document.addEventListener("keydown", onKey);
        return function() { document.removeEventListener("keydown", onKey); };
      }, [item, onClose]);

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
          displayName: user ? user.displayName : null, format: format,
        }).then(function(canvas) {
          if (cancelled) return;
          canvasRef.current = canvas;
          // A tainted canvas throws here, which the catch below turns into a
          // visible message rather than a modal stuck on "Building...".
          return new Promise(function(res) { canvas.toBlob(res, "image/jpeg", 0.92); });
        }).then(function(blob) {
          if (cancelled) return;
          if (!blob) { setError("Couldn't build the card. Check your connection and try again."); setBusy(false); return; }
          blobRef.current = blob;
          url = URL.createObjectURL(blob);
          setPreviewUrl(url);
          setBusy(false);
        }).catch(function(e) {
          if (cancelled) return;
          console.error("Share card render failed:", e);
          setError("Couldn't build the card. Check your connection and try again.");
          setBusy(false);
        });
        return function() {
          cancelled = true;
          if (url) URL.revokeObjectURL(url);
        };
      }, [item, format, user]);

      if (!item) return null;

      var caption = buildShareCaption(item, user, isPrivate);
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
          .then(function() { onToast("Caption copied!"); })
          .catch(function() { onToast("Couldn't copy the caption."); });
      }

      function copyCaptionSilently() {
        if (navigator.clipboard) navigator.clipboard.writeText(caption).catch(function() {});
      }

      function handleInstagram() {
        if (shareFile()) return;
        downloadImage();
        copyCaptionSilently();
        onToast("Image saved & caption copied — post it from Instagram on your phone.", 5000);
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
        onToast("Image saved — attach it in the X composer.", 5000);
      }

      function handleCopyImage() {
        if (!canvasRef.current) return;
        // The promise must be handed to ClipboardItem synchronously or Safari
        // treats the write as detached from the user gesture.
        var png = new Promise(function(res) { canvasRef.current.toBlob(res, "image/png"); });
        navigator.clipboard.write([new ClipboardItem({ "image/png": png })])
          .then(function() { onToast("Image copied to clipboard!"); })
          .catch(function() { onToast("Couldn't copy the image — try Download."); });
      }

      return (
        <div className="sharecard-overlay" onClick={onClose}>
          <div className="sharecard-modal" onClick={function(e) { e.stopPropagation(); }}>
            <button className="sharecard-close" onClick={onClose} aria-label="Close">&times;</button>
            <h3 className="sharecard-title">Share your ranking</h3>

            <div className="sharecard-formats">
              <button className={"sharecard-pill" + (format === "feed" ? " active" : "")}
                onClick={function() { setFormat("feed"); }}>Feed 4:5</button>
              <button className={"sharecard-pill" + (format === "story" ? " active" : "")}
                onClick={function() { setFormat("story"); }}>Story 9:16</button>
            </div>

            <div className={"sharecard-preview" + (format === "story" ? " story" : "")}>
              {error ? (
                <div className="sharecard-status">{error}</div>
              ) : previewUrl ? (
                <img src={previewUrl} alt={item.movie.title + " ranked #" + item.rank} />
              ) : (
                <div className="sharecard-status">Building your card&hellip;</div>
              )}
            </div>

            {user && isPrivate && (
              <div className="sharecard-note">
                Your rankings are private, so the caption links to the homepage instead of your list.
                {onMakePublic && (
                  <button className="sharecard-note-btn" onClick={onMakePublic}>Make public</button>
                )}
              </div>
            )}
            {!user && (
              <div className="sharecard-note">
                Sign in to link followers straight to your own ranked list.
              </div>
            )}

            <div className="sharecard-actions">
              {canShareFiles && (
                <button className="sharecard-btn primary" disabled={busy || !previewUrl}
                  onClick={function() { if (!shareFile()) handleInstagram(); }}>
                  <span>&#x2934;</span> Share
                </button>
              )}
              <button className="sharecard-btn ig" disabled={busy || !previewUrl} onClick={handleInstagram}>
                <span>&#x1F4F7;</span> {canShareFiles ? "Instagram" : "Save for Instagram"}
              </button>
              <button className="sharecard-btn" disabled={busy || !previewUrl} onClick={handleX}>
                <span>&#x1D54F;</span> Post on X
              </button>
              <button className="sharecard-btn" disabled={busy || !previewUrl} onClick={downloadImage}>
                <span>&#x2B07;</span> Download
              </button>
              {canCopyImage && (
                <button className="sharecard-btn" disabled={busy || !previewUrl} onClick={handleCopyImage}>
                  <span>&#x1F5BC;</span> Copy image
                </button>
              )}
              <button className="sharecard-btn" onClick={copyCaption}>
                <span>&#x1F4CB;</span> Copy caption
              </button>
            </div>

            <div className="sharecard-caption">{caption}</div>
          </div>
        </div>
      );
    }

    // Loads a title's TMDB record: credits and overview, plus the basics a title
    // page needs when the title isn't in the local catalog.
    function useTmdbDetail(id, isTV) {
      var [detail, setDetail] = useState(null);
      var [loading, setLoading] = useState(id != null);
      var [failed, setFailed] = useState(false);

      useEffect(function() {
        setDetail(null);
        setFailed(false);
        // Only fetch for real TMDB IDs (not custom entries)
        if (id == null || !TMDB_API_KEY || isCustomTitle(id)) { setLoading(false); return; }

        var cancelled = false;
        setLoading(true);
        var type = isTV ? "tv" : "movie";
        var detailUrl = "https://api.themoviedb.org/3/" + type + "/" + id + "?api_key=" + TMDB_API_KEY + "&language=en-US&append_to_response=credits,watch/providers";

        fetch(detailUrl).then(function(r) {
          if (!r.ok) throw new Error("TMDB " + r.status);
          return r.json();
        }).then(function(data) {
          if (cancelled) return; // a newer title was opened; drop this stale response
          var director = "";
          var cast = [];
          if (data.credits) {
            // For movies, director is in crew. For TV, use "created_by" or first crew with "Director"
            var crew = data.credits.crew || [];
            var dirEntry = crew.find(function(c) { return c.job === "Director"; });
            if (dirEntry) {
              director = dirEntry.name;
            } else if (data.created_by && data.created_by.length > 0) {
              director = data.created_by.map(function(c) { return c.name; }).join(", ");
            }
            cast = (data.credits.cast || []).slice(0, 5).map(function(c) { return c.name; });
          }
          var firstGenre = data.genres && data.genres[0];
          setDetail({
            title: (isTV ? data.name : data.title) || "",
            year: ((isTV ? data.first_air_date : data.release_date) || "").slice(0, 4),
            genre: firstGenre ? ((isTV ? TV_GENRE_MAP : GENRE_MAP)[firstGenre.id] || firstGenre.name) : "",
            poster: data.poster_path || null,
            overview: data.overview || "",
            director: director,
            cast: cast,
            tmdbRating: data.vote_average || null,
            runtime: data.runtime || (data.episode_run_time && data.episode_run_time[0]) || null,
            seasons: data.number_of_seasons || null,
            watch: watchOptions(data["watch/providers"] && data["watch/providers"].results, watchRegion(navigator.language)),
          });
          setLoading(false);
        }).catch(function() {
          if (cancelled) return;
          setFailed(true);
          setLoading(false);
        });
        return function() { cancelled = true; };
      }, [id, isTV]);

      return { detail: detail, loading: loading, failed: failed };
    }

    // Which services have a title in this country. TMDB gets the list from
    // JustWatch, whose terms ask for the credit underneath.
    function WhereToWatch({ options }) {
      if (!options) return null;
      var rows = [["Stream", options.stream], ["Free", options.free], ["Rent or buy", options.buy]];
      return (
        <section className="watch" aria-label="Where to watch">
          <div className="watch-heading">Where to watch</div>
          {rows.map(function(r) {
            if (!r[1].length) return null;
            return (
              <div className="watch-row" key={r[0]}>
                <span className="movie-detail-meta-label">{r[0]}</span>
                <div className="watch-logos">
                  {r[1].slice(0, 12).map(function(p) {
                    return p.logo
                      ? <img key={p.id} className="watch-logo" src={"https://image.tmdb.org/t/p/w92" + p.logo} alt={p.name} title={p.name} loading="lazy" />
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
      if (!movie && detail && detail.title) {
        movie = { id: id, title: detail.title, year: detail.year, genre: detail.genre, poster: detail.poster, rating: detail.tmdbRating };
      }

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
            <div className="title-page-status">
              {tmdb.loading ? "Loading…" : "We couldn’t find that title."}
            </div>
          </main>
        );
      }

      var score = isRanked ? getScore(rankIndex, rankedList.length) : null;
      var nytRank = nytRankFor(id, isTV);
      var onWatchlistAlready = watchlistIds.has(id);
      return (
        <main className="title-page">
          <button className="title-page-back" onClick={onHome}>&larr; Back to Movirank</button>
          <article className="title-page-card">
            <Poster poster={movie.poster} title={movie.title} size="xl" className="title-page-poster" />
            <div className="title-page-info">
              <h1 className="title-page-title">{movie.title}</h1>
              <div className="title-page-facts">
                {[
                  movie.year,
                  movie.genre,
                  detail && detail.runtime ? `${detail.runtime}m` : null,
                  detail && detail.seasons ? `${detail.seasons} season${detail.seasons > 1 ? "s" : ""}` : null,
                ].filter(Boolean).join(" · ")}
              </div>
              {detail && detail.tmdbRating && (
                <div className="movie-detail-rating">
                  <span className="tmdb-star">&#x2605;</span> {detail.tmdbRating.toFixed(1)}/10
                </div>
              )}
              {isRanked && (
                <div className="movie-detail-rank">
                  Ranked <strong>#{rankIndex + 1}</strong> of {rankedList.length}
                  {" · "}
                  <span className={scoreClass(score)}><strong>{score.toFixed(1)}</strong></span>
                </div>
              )}
              {nytRank && (
                <div className="movie-detail-nyt">
                  #{nytRank} on NYT&rsquo;s {NYT_LIST_INFO[isTV ? "tv" : "movie"].name}
                </div>
              )}
              {tmdb.loading && <div className="movie-detail-loading">Loading details...</div>}
              {detail && detail.overview && <p className="title-page-overview">{detail.overview}</p>}
              {detail && (detail.director || detail.cast.length > 0) && (
                <div className="movie-detail-meta">
                  {detail.director && (
                    <div className="movie-detail-meta-row">
                      <span className="movie-detail-meta-label">{isTV ? "Created by" : "Director"}</span>
                      {detail.director}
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
              {detail && <WhereToWatch options={detail.watch} />}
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
          {ctx && <TitleDiary ctx={ctx} movie={movie} isTV={isTV} />}
          {ctx && <TitleReviews ctx={ctx} movie={movie} isTV={isTV} myRank={isRanked ? rankIndex + 1 : null} timeAgo={timeAgo} />}
        </main>
      );
    }

    function MovieDetail({ movie, onClose, onRerank, onRemove, rankedList, isTV, onShareCard, onToast, ctx, writeReview }) {
      var tmdb = useTmdbDetail(movie ? movie.id : null, isTV);
      var tmdbDetail = tmdb.detail;
      var detailLoading = tmdb.loading;

      // Close on Escape
      useEffect(function() {
        if (!movie) return;
        function handleKey(e) { if (e.key === "Escape") onClose(); }
        document.addEventListener("keydown", handleKey);
        return function() { document.removeEventListener("keydown", handleKey); };
      }, [movie && movie.id]);

      if (!movie) return null;
      var rankIndex = rankedList ? rankedList.findIndex(function(m) { return m.id === movie.id; }) : -1;
      var isRanked = rankIndex >= 0;
      var score = isRanked ? getScore(rankIndex, rankedList.length) : null;
      return (
        <div className="movie-detail-overlay" onClick={onClose}>
          <div className="movie-detail-box" onClick={e => e.stopPropagation()}>
            <button className="movie-detail-close" onClick={onClose}>&#x2715;</button>
            <Poster poster={movie.poster} title={movie.title}
              className={movie.poster ? "" : "poster-placeholder"}
              style={{width:"100%",aspectRatio:"2/3",objectFit:"cover",display:"block",borderRadius:0}} />
            <div className="movie-detail-info">
              <div className="movie-detail-title">{movie.title}</div>
              <div className="movie-detail-year">
                {[
                  movie.year,
                  movie.genre,
                  tmdbDetail && tmdbDetail.runtime ? `${tmdbDetail.runtime}m` : null,
                  tmdbDetail && tmdbDetail.seasons ? `${tmdbDetail.seasons} season${tmdbDetail.seasons > 1 ? "s" : ""}` : null,
                ].filter(Boolean).join(" \u00b7 ")}
              </div>
              {tmdbDetail && tmdbDetail.tmdbRating && (
                <div className="movie-detail-rating">
                  <span className="tmdb-star">&#x2605;</span> {tmdbDetail.tmdbRating.toFixed(1)}/10
                </div>
              )}
              {isRanked && (
                <div className="movie-detail-rank">
                  Ranked <strong>#{rankIndex + 1}</strong> of {rankedList.length}
                  {" \u00b7 "}
                  <span className={scoreClass(score)}><strong>{score.toFixed(1)}</strong></span>
                </div>
              )}
              {nytRankFor(movie.id, isTV) && (
                <div className="movie-detail-nyt">
                  #{nytRankFor(movie.id, isTV)} on NYT&rsquo;s {NYT_LIST_INFO[isTV ? "tv" : "movie"].name}
                </div>
              )}
              {detailLoading && <div className="movie-detail-loading">Loading details...</div>}
              {tmdbDetail && tmdbDetail.overview && (
                <div className="movie-detail-overview">{tmdbDetail.overview}</div>
              )}
              {tmdbDetail && (tmdbDetail.director || tmdbDetail.cast.length > 0) && (
                <div className="movie-detail-meta">
                  {tmdbDetail.director && (
                    <div className="movie-detail-meta-row">
                      <span className="movie-detail-meta-label">{isTV ? "Created by" : "Director"}</span>
                      {tmdbDetail.director}
                    </div>
                  )}
                  {tmdbDetail.cast.length > 0 && (
                    <div className="movie-detail-meta-row">
                      <span className="movie-detail-meta-label">Cast</span>
                      {tmdbDetail.cast.join(", ")}
                    </div>
                  )}
                </div>
              )}
              {tmdbDetail && <WhereToWatch options={tmdbDetail.watch} />}
            </div>
            {!isCustomTitle(movie.id) && (
              <div className="movie-detail-links">
                <a href={titlePath(movie.id, isTV)}>Open page</a>
                <button onClick={function() { copyTitleLink(movie.id, isTV, onToast); }}>Copy link</button>
              </div>
            )}
            {isRanked && onRerank && (
              <div className="movie-detail-actions">
                {onShareCard && (
                  <button className="movie-detail-sharecard" onClick={function() { onShareCard(movie, isTV); onClose(); }}>
                    Share card
                  </button>
                )}
                <button className="movie-detail-rerank" onClick={function() { onRerank(movie); onClose(); }}>
                  Re-rank
                </button>
                <button className="movie-detail-remove" onClick={function() { onRemove(movie.id); onClose(); }}>
                  Remove
                </button>
              </div>
            )}
            {ctx && (
              <div className="movie-detail-reviews">
                <TitleDiary key={"d" + (isTV ? "t" : "m") + movie.id} ctx={ctx} movie={movie} isTV={isTV} />
                <TitleReviews key={(isTV ? "t" : "m") + movie.id} ctx={ctx} movie={movie} isTV={isTV} myRank={isRanked ? rankIndex + 1 : null}
                  startWriting={writeReview} timeAgo={timeAgo} />
              </div>
            )}
          </div>
        </div>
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
      const [nightMode, setNightMode] = useState(() => localStorage.getItem("movi-theme") === "dark");
      const [isPrivate, setIsPrivate] = useState(() => localStorage.getItem("movi-private") === "true");
      const [rankedList, setRankedList] = useState(() => {
        try { return JSON.parse(localStorage.getItem("movi-ranked-list")) || []; } catch { return []; }
      });
      const [tvRankedList, setTvRankedList] = useState(() => {
        try { return JSON.parse(localStorage.getItem("movi-tv-ranked-list")) || []; } catch { return []; }
      });
      const [watchlist, setWatchlist] = useState(() => {
        try { return JSON.parse(localStorage.getItem("movi-watchlist")) || []; } catch { return []; }
      });
      const [tvWatchlist, setTvWatchlist] = useState(() => {
        try { return JSON.parse(localStorage.getItem("movi-tv-watchlist")) || []; } catch { return []; }
      });
      const [session, setSession] = useState(null);
      const [tvSession, setTvSession] = useState(null);
      const [toast, setToast] = useState("");
      // The ranking that just completed, offered via the toast action pill.
      const [justRanked, setJustRanked] = useState(null);
      // Non-null while the share modal is open; same shape as justRanked.
      const [shareCard, setShareCard] = useState(null);
      const [detailMovie, setDetailMovie] = useState(null);
      // The title whose details open straight to writing a review.
      const [reviewFor, setReviewFor] = useState(null);
      const [showImport, setShowImport] = useState(false);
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
        storage: { get: k => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v), remove: k => localStorage.removeItem(k) },
        library: { movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist, isPrivate },
        // `seen` is what the engine last knew. An edit React has queued since
        // then is kept, moved onto the new list. `replace` is a different
        // account's lists, which share nothing with what was here.
        onLibrary: (next, seen, replace) => {
          const apply = (set, name) => set(prev => replace ? next[name] : rebaseList(seen[name], prev, next[name], sync.removedIds()[name]));
          apply(setRankedList, "movies");
          apply(setTvRankedList, "tvShows");
          apply(setWatchlist, "watchlist");
          apply(setTvWatchlist, "tvWatchlist");
          setIsPrivate(prev => replace || prev === seen.isPrivate ? next.isPrivate : prev);
        },
        onSaved: info => writeActivity(auth.currentUser, info),
        onStatus: (state, error) => syncHandlers.current.status(state, error),
      }));
      const toastTimerRef = useRef(null);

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
      const ctx = { social, uid: account.uid, connections, act, needUsername, toast: showToast, onSignIn: askToSignIn, onViewProfile: handleViewProfile,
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

      // Once saved: the card matches the lists, older posts match the privacy
      // setting, and going public lets waiting requests in.
      const settledRef = useRef("");
      useEffect(() => {
        if (!user || account.card === undefined || !connections.ready || syncStatus !== "synced" || sync.pending()) return;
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
        if (!user || !account.card || syncStatus !== "synced" || sync.pending()) return;
        const timer = setTimeout(() => {
          social.moveReviewRanks(user.uid, { movies: rankedList, tvShows: tvRankedList }).catch(e => console.error("Review ranks not updated:", e));
        }, 4000);
        return () => clearTimeout(timer);
      }, [user, account.card, syncStatus, rankedList, tvRankedList]);

      const isTV = mode === "tv";
      const activeList = isTV ? tvRankedList : rankedList;
      const setActiveList = isTV ? setTvRankedList : setRankedList;
      const activeSession = isTV ? tvSession : session;
      const setActiveSession = isTV ? setTvSession : setSession;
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
        localStorage.setItem("movi-theme", next ? "dark" : "light");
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

      // Shows the profile this address names, if it names one. `state` is what was
      // kept with it in the browser's history.
      function readProfileAddress(state) {
        const uid = (state && state.profile) || new URLSearchParams(window.location.search).get("u");
        const name = uid ? null : readUserRoute();
        setViewingUid(FIREBASE_READY && uid ? uid : null);
        setFinding(null);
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
      useEffect(() => {
        const moved = e => {
          const state = e.state || {}, route = readTitleRoute();
          setDetailMovie(null);
          setReviewFor(null);
          setTitleRoute(had => (had && route && had.id === route.id && had.isTV === route.isTV ? had : route));
          if (state.mode) setMode(state.mode);
          else if (route) setMode(route.isTV ? "tv" : "movies");
          scrollTo.current = state.scroll || 0;
          readProfileAddress(state);
        };
        window.addEventListener("popstate", moved);
        return () => window.removeEventListener("popstate", moved);
      }, []);
      const ownProfile = !!user && viewingUid === user.uid;
      const viewing = !!finding || (!!viewingUid && !ownProfile);
      // A link to my own profile is my lists.
      useEffect(() => { if (ownProfile) leaveProfile(); }, [ownProfile]);
      React.useLayoutEffect(() => {
        if (viewing) window.scrollTo(0, 0);
        else if (scrollTo.current !== null) { window.scrollTo(0, scrollTo.current); scrollTo.current = null; }
      }, [viewing, viewingUid]);
      // The lists behind a profile stay as they were, once they've been shown.
      const listsShown = useRef(false);
      if (!viewing) listsShown.current = true;

      // Firebase auth listener
      const backfilledFor = useRef(null);
      syncHandlers.current.status = (state, error) => {
        setSyncStatus(state);
        if (state === "waiting") {
          console.error("Sync is waiting:", error);
          stopIfDeleted();
          if (syncStatus !== "waiting") showToast("Can't reach the cloud. Your changes are safe on this device and will sync when it connects.", 5000);
        }
        if (state === "blocked") showToast("This browser's storage is full, so syncing is off.", 5000);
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

      function authChanged(signedIn) {
          if (holdRef.current) return;
          const waits = !!signedIn && signedIn.uid === localStorage.getItem("movi-undecided-account");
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
          if (firebaseUser) {
            setAuthMode(null);
            setAskedToSignIn(null);
            leaveWithOtherTab(uid);
            sync.signIn(firebaseUser.uid);
            finishDeleting(firebaseUser);
          } else {
            sync.signOut();
            followOtherTab();
            backfilledFor.current = null;
            // Not signed in — backfill from localStorage
            const library = sync.library();
            backfillRatings(library.movies, setRankedList, "movie");
            backfillRatings(library.tvShows, setTvRankedList, "tv");
          }
      }

      // Signing out in another tab puts the account's lists away there. The copy here
      // goes the same way, joined with that one, so that nobody who uses this
      // computer next finds it. Signed out for any other reason, the lists stay.
      // `next` is who is signed in now, if anyone.
      function leaveWithOtherTab(next) {
        const owner = sync && sync._state().saved.owner;
        if (!owner || owner === next) return;
        const read = key => JSON.parse(localStorage.getItem(key));
        try {
          const stored = read("movi-sync"), key = "movi-sync-" + owner, away = read(key);
          if (!stored || stored.owner === undefined || stored.owner === owner || (stored.owner && !next)) return;
          // Titles ranked in that tab since, by nobody in particular. If its lists are
          // still these, it hasn't written them yet.
          const seen = sync.library(), guest = {};
          [["movies", "movi-ranked-list"], ["tvShows", "movi-tv-ranked-list"], ["watchlist", "movi-watchlist"], ["tvWatchlist", "movi-tv-watchlist"]].forEach(([name, k]) => {
            const list = !next && localStorage.getItem(k) !== JSON.stringify(seen[name]) ? read(k) : [];
            guest[name] = Array.isArray(list) ? list : [];
          });
          // Nothing put away means the account was deleted there.
          if (!away) sync.forget(owner);
          else if (sync.putAway()) localStorage.setItem(key, JSON.stringify(joinPutAway(away, read(key))));
          else return;
          if (Object.values(guest).some(list => list.length)) {
            sync.quietly();
            setRankedList(guest.movies);
            setTvRankedList(guest.tvShows);
            setWatchlist(guest.watchlist);
            setTvWatchlist(guest.tvWatchlist);
          }
          if (!next) showToast("You signed out in another tab.");
        } catch (e) { console.error("The lists stay on this page:", e); }
      }
      // A moment later, once that tab has finished.
      function followOtherTab() {
        setTimeout(() => { if (!auth.currentUser) leaveWithOtherTab(null); }, 1000);
      }
      useEffect(() => {
        if (!auth || !sync) return;
        const changed = e => { if (e.key === "movi-sync" && !auth.currentUser) followOtherTab(); };
        window.addEventListener("storage", changed);
        return () => window.removeEventListener("storage", changed);
      }, []);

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

      // Save to localStorage
      useEffect(() => {
        localStorage.setItem("movi-ranked-list", JSON.stringify(rankedList));
      }, [rankedList]);
      useEffect(() => {
        localStorage.setItem("movi-tv-ranked-list", JSON.stringify(tvRankedList));
      }, [tvRankedList]);
      useEffect(() => {
        localStorage.setItem("movi-watchlist", JSON.stringify(watchlist));
      }, [watchlist]);
      useEffect(() => {
        localStorage.setItem("movi-tv-watchlist", JSON.stringify(tvWatchlist));
      }, [tvWatchlist]);

      useEffect(() => {
        localStorage.setItem("movi-private", isPrivate ? "true" : "false");
      }, [isPrivate]);

      function undoLastImport() {
        const backup = localStorage.getItem("movi-import-backup");
        if (!backup) { showToast("No import to undo"); return; }
        let restored;
        try { restored = JSON.parse(backup); } catch { restored = null; }
        if (!Array.isArray(restored)) { showToast("Import backup is corrupted — cannot undo."); return; }
        recordRemoved("movies", idsNotIn(rankedList, restored));
        if (sync) sync.quietly();
        setRankedList(restored);
        localStorage.removeItem("movi-import-backup");
        localStorage.removeItem("movi-import-backup-time");
        showToast("Rankings restored to pre-import state!");
      }

      // Brings back what a backup had that is missing now. Nothing ranked since
      // is removed.
      function handleRestore(data) {
        const merge = (set, name) => set(prev => mergeLists(null, prev, data[name] || []));
        const had = new Set([...rankedList, ...tvRankedList].map(m => m.id));
        const back = [...(data.movies || []), ...(data.tvShows || [])].filter(m => !had.has(m.id)).length;
        sync.quietly();
        merge(setRankedList, "movies");
        merge(setTvRankedList, "tvShows");
        setShowBackups(false);
        showToast(back ? `Brought back ${back} ${back === 1 ? "title" : "titles"}.` : "Order restored. No titles were missing.", 4000);
      }

      function handleLetterboxdImport(movies, mode, moviesWithRatings) {
        // Backup current rankings before any import
        localStorage.setItem("movi-import-backup", JSON.stringify(rankedList));
        localStorage.setItem("movi-import-backup-time", Date.now().toString());
        if (mode === "replace") {
          recordRemoved("movies", idsNotIn(rankedList, movies));
          setRankedList(movies);
          showToast(`Imported ${movies.length} movies from Letterboxd!`);
        } else {
          // Merge: keep existing, interleave new movies by Letterboxd rating
          const { list: merged, added } = mergeImported(rankedList, moviesWithRatings.map(m => ({
            movie: { id: m.id, title: m.title, year: m.year, genre: m.genre, poster: m.poster, rating: m.rating },
            lbRating: m._lbRating,
          })));
          if (added.length === 0) {
            showToast("All movies already in your rankings!");
            setShowImport(false);
            return;
          }
          setRankedList(merged);
          showToast(`Merged ${added.length} new movies from Letterboxd!`);
        }
        setShowImport(false);
      }

      // Not while this device doesn't know what the account has, or can't tell it.
      const canTogglePrivate = !user || syncStatus === "synced" || syncStatus === "saving";
      function handleTogglePrivate() {
        if (!canTogglePrivate) return showToast("Couldn’t reach your account. Check your connection and try again.");
        const next = !isPrivate;
        if (!next) {
          const waiting = connections.requests.size;
          const approved = waiting === 0 ? "" : waiting === 1 ? ", and the request waiting will be approved" : `, and the ${waiting} requests waiting will be approved`;
          if (!window.confirm(`Make your account public? Anyone will be able to see your lists and activity${approved}.`)) return;
        }
        setIsPrivate(next);
        showToast(next ? "Your account is private." : "Your account is public.");
      }

      // The share offer lives and dies with its toast: any later toast clears
      // it, so an unrelated message can never resurrect a stale "Share" pill.
      function showToast(msg, ms, share) {
        setToast(msg);
        setJustRanked(share || null);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => { setToast(""); setJustRanked(null); }, ms || 2500);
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
        setToast(""); setJustRanked(null);
        handleActivityMovieClick(ranked.movie, !!ranked.isTV);
        setReviewFor(ranked.movie.id);
      }

      function handleActivityMovieClick(evMovie, evIsTV) {
        var list = evIsTV ? tvRankedList : rankedList;
        var mine = list.find(function(m) { return m.id === evMovie.id; });
        if (evIsTV !== isTV) setMode(evIsTV ? "tv" : "movies");
        setDetailMovie(mine || evMovie);
      }

      // Builds the same payload for a title that was ranked earlier.
      function openShareCardFor(movie, useTV) {
        const list = useTV ? tvRankedList : rankedList;
        const idx = list.findIndex(m => m.id === movie.id);
        if (idx === -1) { showToast("Rank it first to make a share card!"); return; }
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
        : e.code === "auth/network-request-failed" ? getAuthErrorMessage(e.code)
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
        // Another account's lists, kept to undo an import.
        ["movi-import-backup", "movi-import-backup-time"].forEach(k => localStorage.removeItem(k));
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
            if (sync.forget(uid)) ["movi-import-backup", "movi-import-backup-time"].forEach(k => localStorage.removeItem(k));
            ["movi-seen-follows-", "movi-dismissed-follows-", "movi-hidden-suggestions-", "movi-activity-seen-"].forEach(k => localStorage.removeItem(k + uid));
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
        if (outcome !== "active") afterDeletion(outcome, false);
      }

      // A device that can't save may hold an account deleted on another. It is signed
      // out and told; its lists stay.
      async function stopIfDeleted() {
        const target = auth.currentUser;
        if (!target || deletingRef.current) return;
        try { if (!await createEraser({ db, firebase, uid: target.uid }).isErased()) return; } catch { return; }
        if (deletingRef.current || auth.currentUser !== target) return;
        sync.signOut();
        afterDeletion("unfinished", false);
      }

      function handleSaveCopy() {
        const copy = rankingsCopy({ movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist });
        const url = URL.createObjectURL(new Blob([copy], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "movi-rankings.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }

      async function handleForgotPassword() {
        setAuthError("");
        if (!authEmail.trim()) return setAuthError("Enter your email above first.");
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
          showToast("Sign in to share your rankings!");
          return;
        }
        let url = account.card ? profileLink(account.card) : SHARE_SITE_URL + "/?u=" + user.uid;
        if (isTV) url += (account.card ? "?" : "&") + "type=tv";
        navigator.clipboard.writeText(url).then(() => {
          showToast("Share link copied to clipboard!");
        }).catch(() => {
          showToast("Share URL: " + url);
        });
      }

      function handleAddToWatchlistFromComparison() {
        // Add the movie being compared to watchlist instead of ranking
        const s = activeSession;
        if (!s) return;
        setActiveSession(null);
        handleAddToWatchlist(s.newMovie);
      }

      function handleAddToWatchlist(movie, forceType) {
        const useTV = forceType ? forceType === "tv" : isTV;
        const targetWl = useTV ? tvWatchlist : watchlist;
        const targetSetWl = useTV ? setTvWatchlist : setWatchlist;
        const targetWlIds = useTV ? tvWatchlistIds : watchlistIds;
        const targetRankedIds = useTV ? tvRankedIds : rankedIds;

        if (targetWlIds.has(movie.id)) {
          showToast(`"${movie.title}" is already on your watchlist!`);
          return;
        }
        if (targetRankedIds.has(movie.id)) {
          showToast(`"${movie.title}" is already ranked!`);
          return;
        }
        if (forceType && forceType !== mode) {
          setMode(forceType);
        }
        targetSetWl(prev => [...prev, movie]);
        showToast(`"${movie.title}" added to watchlist!`);
      }

      function handleRemoveFromWatchlist(id) {
        recordRemoved(isTV ? "tvWatchlist" : "watchlist", [id]);
        setActiveWatchlist(prev => prev.filter(m => m.id !== id));
      }

      // A movie that just got ranked should no longer sit on the watchlist
      function removeFromWatchlistById(id, useTV) {
        const setWl = useTV ? setTvWatchlist : setWatchlist;
        if ((useTV ? tvWatchlistIds : watchlistIds).has(id)) recordRemoved(useTV ? "tvWatchlist" : "watchlist", [id]);
        setWl(prev => prev.filter(m => m.id !== id));
      }

      function handleWatchedIt(movie) {
        // Keep it on the watchlist until ranking actually completes,
        // so cancelling the comparison doesn't lose the item.
        handleSelectMovie(movie);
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
          showToast(`"${movie.title}" is already ranked!`);
          return;
        }

        // Switch mode to match the type being added
        if (forceType && forceType !== mode) {
          setMode(forceType);
        }

        if (targetList.length === 0) {
          targetSetList([movie]);
          removeFromWatchlistById(movie.id, useTV);
          const score = getScore(0, 1);
          showToast(`"${movie.title}" added as #1 (${score.toFixed(1)})!`, 5000, rankPayload(movie, [movie], 0, useTV));
          return;
        }
        const s = createSession(movie, targetList);
        // Store type in session so handleChoice uses the correct list
        s._isTV = useTV;
        if (s.done) {
          const newList = [...targetList];
          newList.splice(s.insertIndex, 0, movie);
          targetSetList(newList);
          removeFromWatchlistById(movie.id, useTV);
          const score = getScore(s.insertIndex, newList.length);
          showToast(`"${movie.title}" ranked #${s.insertIndex + 1} (${score.toFixed(1)})!`, 5000, rankPayload(movie, newList, s.insertIndex, useTV));
        } else {
          targetSetSession(s);
        }
      }

      function handleRerank(movie) {
        // Remove from current list, then re-insert via binary search
        const useTV = isTV;
        const targetList = useTV ? tvRankedList : rankedList;
        const targetSetList = useTV ? setTvRankedList : setRankedList;
        const targetSetSession = useTV ? setTvSession : setSession;

        // Remove movie from the list
        // Build the session against the list minus this title, but deliberately
        // do NOT commit that removal to state. A transient shorter list gets
        // picked up by the debounced profile save, and the later re-insert then
        // looks like a brand new ranking to the activity feed —
        // which spammed the activity feed even when the user cancelled.
        const filtered = targetList.filter(function(m) { return m.id !== movie.id; });

        if (filtered.length === 0) {
          showToast("\"" + movie.title + "\" is your only ranked " + (useTV ? "show" : "movie") + ".");
          return;
        }

        // Start fresh binary search on the filtered list
        var s = createSession(movie, filtered);
        s._isTV = useTV;
        // The old copy is still in state, so completion has to drop it before
        // inserting at the new index.
        s._rerankId = movie.id;
        if (s.done) {
          var newList = filtered.slice();
          newList.splice(s.insertIndex, 0, movie);
          targetSetList(newList);
          var score = getScore(s.insertIndex, newList.length);
          showToast("\"" + movie.title + "\" re-ranked #" + (s.insertIndex + 1) + " (" + score.toFixed(1) + ")!", 5000, rankPayload(movie, newList, s.insertIndex, useTV));
        } else {
          targetSetSession(s);
        }
      }

      function handleCancelSession() {
        var s = activeSession;
        // Nothing was ever removed, so cancelling a re-rank needs no restore.
        if (s && s._rerankId != null) {
          showToast("\"" + s.newMovie.title + "\" kept at its original rank.");
        }
        setJustRanked(null);
        setActiveSession(null);
      }

      function handleCantDecide() {
        if (!activeSession) return;
        var preferNew = Math.random() < 0.5;
        var pickedTitle = preferNew ? activeSession.newMovie.title : activeSession.compareMovie.title;
        handleChoice(preferNew);
        showToast("Coin flip! \uD83C\uDFB2 Picked \"" + pickedTitle + "\"");
      }

      function handleChoice(preferNew) {
        // Use the session's stored type to ensure correct list is used
        const sessionIsTV = activeSession._isTV !== undefined ? activeSession._isTV : isTV;
        const choiceList = sessionIsTV ? tvRankedList : rankedList;
        const choiceSetList = sessionIsTV ? setTvRankedList : setRankedList;
        const choiceSetSession = sessionIsTV ? setTvSession : setSession;

        const next = recordChoice(activeSession, preferNew);
        next._isTV = sessionIsTV; // preserve type through comparisons
        if (next.done) {
          // On a re-rank the old copy is still in the list; insertIndex is an
          // index into the list without it.
          const base = next._rerankId != null
            ? choiceList.filter(function(m) { return m.id !== next._rerankId; })
            : choiceList;
          const newList = [...base];
          newList.splice(next.insertIndex, 0, next.newMovie);
          choiceSetList(newList);
          removeFromWatchlistById(next.newMovie.id, sessionIsTV);
          const score = getScore(next.insertIndex, newList.length);
          showToast(`"${next.newMovie.title}" ranked #${next.insertIndex + 1} (${score.toFixed(1)})!`, 5000, rankPayload(next.newMovie, newList, next.insertIndex, sessionIsTV));
          choiceSetSession(null);
        } else {
          choiceSetSession(next);
        }
      }

      function handleRemove(id) {
        recordRemoved(isTV ? "tvShows" : "movies", [id]);
        setActiveList(prev => prev.filter(m => m.id !== id));
      }
      function handleClear() {
        recordRemoved(isTV ? "tvShows" : "movies", activeList.map(m => m.id));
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
        if (!mayLeaveReview(".movie-detail-box")) return;
        setDetailMovie(null);
        setReviewFor(null);
      }

      function handleViewProfile(uid) {
        if (detailMovie && !mayLeaveReview(".movie-detail-box")) return;
        setDetailMovie(null);
        setReviewFor(null);
        setShowAccount(false);
        if (user && uid === user.uid) return handleGoHome();
        if (uid === viewingUid) return;
        // Where to come back to.
        window.history.replaceState({ ...window.history.state, scroll: window.scrollY, mode }, "");
        window.history.pushState({ profile: uid, pushed: true }, "", "/?u=" + encodeURIComponent(uid));
        scrollTo.current = null;
        setFinding(null);
        setViewingUid(uid);
      }

      // Once a profile has loaded: its own address, and as far down as it was.
      function profileReady(card) {
        if (card && card.username && new URLSearchParams(window.location.search).get("u") === card.uid) {
          window.history.replaceState(window.history.state, "", "/u/" + card.username);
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
        setFinding(null);
        const url = new URL(window.location);
        if (url.pathname.startsWith("/u/")) url.pathname = "/";
        ["u", "user", "type"].forEach(k => url.searchParams.delete(k));
        window.history.replaceState({}, "", url);
      }

      function handleGoHome() {
        if (titleRoute && !mayLeaveReview(".title-page")) return;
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
      </>;

      return (
        <div className={`app-theme ${isTV ? "tv-mode" : ""} ${nightMode ? "night-mode" : ""}`}>
          <ThemeToggle nightMode={nightMode} onToggle={toggleNightMode} />
          <div className="header">
            <div className="logo-strip" onClick={handleGoHome}>
                  <div className="logo-frame"><span className="sprocket sprocket-top"></span><span className="frame-num">3</span><span className="sprocket sprocket-bot"></span></div>
                  <div className="logo-frame active"><span className="sprocket sprocket-top"></span><span className="frame-num">1</span><span className="sprocket sprocket-bot"></span></div>
                  <div className="logo-frame"><span className="sprocket sprocket-top"></span><span className="frame-num">2</span><span className="sprocket sprocket-bot"></span></div>
                </div>
                {/* A title's page and a profile have their own heading. */}
                {titleRoute || viewing ? <div className="logo-wordmark">Movirank</div> : <h1 className="logo-wordmark">Movirank</h1>}
                <div className="logo-tv-sub">Television</div>
            <p>Every {isTV ? "TV show" : "movie"} ranked, one matchup at a time.</p>
            <AppStoreBadge />
          </div>

          {!titleRoute && !viewing && (
            <div className="mode-toggle">
              <button className={`mode-btn ${!isTV ? "active" : ""}`} onClick={() => setMode("movies")}>
                Movies
              </button>
              <button className={`mode-btn ${isTV ? "active" : ""}`} onClick={() => setMode("tv")}>
                TV Shows
              </button>
            </div>
          )}

          <div ref={authBox}>
          <AuthBar user={user} card={account.card} onAccount={() => setShowAccount(true)} syncStatus={syncStatus} onRestore={() => setShowBackups(true)} onSignIn={handleSignIn} onSignOut={handleSignOut} authLoading={authLoading}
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
          ) : (
            <ProfileView key={viewingUid} uid={viewingUid} onBack={handleBackFromProfile} onReady={profileReady} onAddMovie={handleSelectMovie}
              onBookmark={handleAddToWatchlist}
              rankedIds={rankedIds} tvRankedIds={tvRankedIds}
              watchlistIds={watchlistIds} tvWatchlistIds={tvWatchlistIds}
              defaultTab={isTV ? "tv" : "movies"}
              isAdmin={!!user && user.uid === ADMIN_UID}
              onTabChange={(tab) => setMode(tab === "tv" ? "tv" : "movies")}
              onMovieClick={setDetailMovie}
              ctx={ctx} myMovies={rankedList} myTv={tvRankedList} onToast={showToast} />
          ))}

          {/* Kept while a profile is open, so Back finds everything as it was. */}
          {listsShown.current && <div style={{ display: viewing ? "none" : undefined }}>
          {titleRoute && (
            <TitlePage id={titleRoute.id} isTV={titleRoute.isTV} rankedList={activeList}
              watchlistIds={activeWatchlistIds}
              onRank={handleSelectMovie} onWatchlist={handleAddToWatchlist}
              onRerank={handleRerank} onShareCard={openShareCardFor}
              onToast={showToast} onHome={handleGoHome} ctx={ctx} />
          )}

          {!titleRoute && <>
          <div className="nav-tabs">
            <button className={`nav-tab ${tab === "rank" ? "active" : ""}`} onClick={() => setTab("rank")}>
              My Rankings
            </button>
            <button className={`nav-tab ${tab === "watchlist" ? "active" : ""}`} onClick={() => setTab("watchlist")}>
              Watchlist {activeWatchlist.length > 0 ? `(${activeWatchlist.length})` : ""}
            </button>
            {FIREBASE_READY && (
              <button className={`nav-tab ${tab === "community" ? "active" : ""}`} onClick={openFeed}>
                Feed{feedCount > 0 && <span className="nav-count" aria-label={`${feedCount} new`}>{feedCount}</span>}
              </button>
            )}
          </div>

          {tab === "rank" && (
            <>
              <SearchBar onSelect={handleSelectMovie} onBookmark={handleAddToWatchlist}
                onRerank={handleRerank}
                rankedIds={activeIds} watchlistIds={activeWatchlistIds}
                localDb={isTV ? TV_DB : MOVIE_DB}
                searchFn={isTV ? searchTMDBTV : searchTMDB}
                placeholder={isTV ? "Search for a TV show to rank..." : "Search for a movie to rank..."}
                customLabel={isTV ? "TV show" : "movie"} />
              <Recommendations onSelect={handleSelectMovie} onBookmark={handleAddToWatchlist}
                rankedIds={activeIds} watchlistIds={activeWatchlistIds} rankedList={activeList}
                localDb={isTV ? TV_DB : MOVIE_DB} mode={mode} />
              <RankedList list={activeList} onRemove={handleRemove} onClear={handleClear}
                onMove={handleMove} onShare={handleShare} user={user}
                onShareCard={(m) => openShareCardFor(m, isTV)}
                onMovieClick={setDetailMovie}
                isPrivate={isPrivate} canTogglePrivate={canTogglePrivate} onTogglePrivate={handleTogglePrivate}
                onImport={!isTV ? () => setShowImport(true) : undefined}
                onUndoImport={!isTV ? undoLastImport : undefined}
                itemLabel={isTV ? "TV show" : "movie"} />
              {activeList.length > 0 && (
                <div className={`stats-accordion ${statsOpen ? "open" : ""}`}>
                  <div className="stats-accordion-header" onClick={() => setStatsOpen(o => !o)}>
                    <h3>📊 Stats & Insights</h3>
                    <span className="stats-chevron">▼</span>
                  </div>
                  <div className="stats-body">
                    <StatsView rankedList={activeList} watchlist={activeWatchlist} isTV={isTV} />
                  </div>
                </div>
              )}
            </>
          )}

          {tab === "watchlist" && (
            <div className="watchlist-section">
              <SearchBar onSelect={handleAddToWatchlist} rankedIds={activeWatchlistIds}
                localDb={isTV ? TV_DB : MOVIE_DB}
                searchFn={isTV ? searchTMDBTV : searchTMDB}
                placeholder={isTV ? "Search for a TV show to add to watchlist..." : "Search for a movie to add to watchlist..."}
                customLabel={isTV ? "TV show" : "movie"}
                dupeLabel="Already on watchlist" />
              {activeWatchlist.length === 0 ? (
                <div className="watchlist-empty">
                  <p>&#x1F4D6;</p>
                  <p>No {isTV ? "TV shows" : "movies"} on your watchlist yet.</p>
                  <p style={{fontSize:"0.85rem",marginTop:8}}>Search above to add some!</p>
                </div>
              ) : (
                <>
                  <h2 style={{marginBottom:16}}>Watchlist ({activeWatchlist.length})</h2>
                  <div className="watchlist-list">
                    {activeWatchlist.map(movie => (
                      <div key={movie.id} className="watchlist-item">
                        <Poster poster={movie.poster} title={movie.title}
                          className={movie.poster ? "ranked-poster" : "ranked-poster-ph poster-placeholder"} />
                        <div className="ranked-item-info">
                          <div className="ranked-item-title">{movie.title}</div>
                          <div className="ranked-item-year">
                            {movie.year}{movie.genre ? ` \u00b7 ${movie.genre}` : ""}
                            <NytTag id={movie.id} isTV={isTV} />
                          </div>
                        </div>
                        <button className="watchlist-watched-btn" onClick={() => handleWatchedIt(movie)}
                          title="Watched it — rank it now!">
                          &#x2714; Watched
                        </button>
                        <button className="watchlist-remove-btn" onClick={() => handleRemoveFromWatchlist(movie.id)}
                          title="Remove from watchlist">&#x2715;</button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "community" && (
            <FeedTab key={account.uid || "out"} ctx={ctx} user={user} account={account} activity={activity} library={{ movies: rankedList, tvShows: tvRankedList, watchlist, tvWatchlist }}
              tools={{ TrophyShelf, computeTrophies, computePersonalBadges, computeCompatibility, timeAgo }}
              onMovieClick={handleActivityMovieClick} onInvite={() => setShowInvite(true)}
              onSignIn={askToSignIn} onPickUsername={() => setPickUsername("")} seenAt={seenAt}
              dismissed={dismissedFollowers} onDismissFollower={dismissFollower} onSeeFollowers={seeAllFollowers}
              adminPanel={user && user.uid === ADMIN_UID ? <AdminPanel db={db} ctx={ctx} timeAgo={timeAgo} loadProfiles={loadAllProfiles} deleteProfile={deleteProfile} /> : null} />
          )}
          </>}
          </div>}

          <ComparisonView session={activeSession} onChoice={handleChoice} onCancel={handleCancelSession}
            onWatchlist={handleAddToWatchlistFromComparison}
            onSkip={handleCantDecide}
            itemLabel={isTV ? "TV show" : "movie"} />
          <MovieDetail movie={detailMovie} onClose={closeDetail}
            onRerank={handleRerank} onRemove={handleRemove} rankedList={activeList} isTV={isTV}
            onShareCard={openShareCardFor} onToast={showToast}
            ctx={ctx} writeReview={!!detailMovie && reviewFor === detailMovie.id} />
          <ShareCard item={shareCard} user={user} isPrivate={isPrivate}
            onClose={() => setShareCard(null)} onToast={showToast}
            onMakePublic={isPrivate ? handleTogglePrivate : null} />
          {newcomerModal}{socialModals}
          {showBackups && user && (
            <Backups uid={user.uid} onRestore={handleRestore} onClose={() => setShowBackups(false)}
              // With a username, this is in Account instead.
              onDelete={account.card === null ? () => { setShowBackups(false); setShowDelete(true); } : null} />
          )}
          {showImport && (
            <LetterboxdImport
              onImport={handleLetterboxdImport}
              onClose={() => setShowImport(false)}
              existingCount={rankedList.length} />
          )}
          <Toast message={toast}
            actionLabel={justRanked ? "Share \u2197" : null}
            onAction={() => setShareCard(justRanked)}
            secondLabel={justRanked && account.uid ? "Review" : null}
            onSecond={() => reviewJustRanked(justRanked)} />
          <AppStoreLink />
              <footer style={{textAlign:"center",padding:"16px 0 20px",opacity:0.5}}>
            <div style={{color:"var(--text-muted)",fontSize:"12px",marginBottom:"8px"}}>a website by Axel Hufford &middot; <a href="https://axelhufford.com" target="_blank" rel="noopener noreferrer" style={{color:"var(--text-muted)"}}>axelhufford.com</a></div>
            <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer" style={{display:"inline-flex",alignItems:"center",gap:"8px",color:"var(--text-muted)",textDecoration:"none",fontSize:"12px"}}>
              <img src="https://www.themoviedb.org/assets/v4/logos/v2/blue_square_1-5bdc75aaebeb75dc7ae79426ddd9be3b2be1e342510f8202baf6bffa71d7f5c4.svg" alt="TMDB" style={{height:"16px"}} />
              Data provided by TMDB
            </a>
            <div style={{fontSize:"12px",marginTop:"8px"}}><a href="/how-it-works" style={{color:"var(--text-muted)"}}>How it works</a> &middot; <a href="/iphone" style={{color:"var(--text-muted)"}}>iPhone app</a> &middot; <a href="/privacy" style={{color:"var(--text-muted)"}}>Privacy</a> &middot; <a href="/support" style={{color:"var(--text-muted)"}}>Support</a></div>
            <div style={{color:"var(--text-muted)",fontSize:"11px",marginTop:"8px"}}>This product uses the TMDB API but is not endorsed or certified by TMDB.</div>
          </footer>
        </div>
      );
    }

    ReactDOM.createRoot(document.getElementById("root")).render(<App />);
