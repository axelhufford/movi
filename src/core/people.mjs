// Usernames, and who to suggest. Pure, so the iPhone app can match it.

export const USERNAME = /^[a-z0-9_]{3,20}$/;

const RESERVED = new Set(["admin", "administrator", "movi", "movirank", "support", "help", "about", "privacy", "terms", "settings", "login", "signin", "signup", "signout", "me", "you", "everyone", "official", "staff", "team", "moderator", "mod", "root", "system", "null", "undefined", "anonymous", "user", "users", "movie", "movies", "tv", "feed", "search", "invite"]);

// Said when an account goes private: nobody following it stops seeing it.
// MoviCore's People.swift must say the same.
export function nowPrivate(followers) {
  return "Your account is private." + (followers > 0
    ? ` Your ${followers} current ${followers === 1 ? "follower" : "followers"} can still see your lists.` : "");
}

// Short on purpose; reports cover the rest. The first list is matched anywhere,
// ignoring case, look-alike digits and separators. The second holds words that
// sit inside ordinary names (Matsushita, Ignazio), so they must stand alone.
const ANYWHERE = ["fuck", "nigger", "nigga", "faggot", "bitch", "whore", "pornhub", "cocksuck"];
const ALONE = ["shit", "cunt", "slut", "rapist", "nazi", "hitler", "kkk"];

// Lowercase, without accents, and with look-alike digits and signs as letters.
export const plainText = text => String(text).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/0/g, "o").replace(/[1!|]/g, "i").replace(/3/g, "e").replace(/[4@]/g, "a").replace(/[5$]/g, "s").replace(/7/g, "t");

export function hasBlockedWord(text) {
  const plain = plainText(text);
  const letters = plain.replace(/[^a-z]/g, "");
  const words = plain.split(/[^a-z]+/);
  return ANYWHERE.some(w => letters.includes(w)) || ALONE.some(w => letters === w || words.includes(w) || words.includes(w + "s"));
}

// TMDB's titles have whole numbers as ids, sometimes kept as text. Anything else is a
// title someone typed in.
const isTypedIn = id => !/^(0|-?[1-9]\d*)$/.test(String(id));

// A title as other people see it. Anyone can type in a title of their own, so those go
// through the same filter as names. MoviCore's People.swift must behave identically
// (shared/fixtures/others.json).
export function shownToOthers(title) {
  if (!title || !isTypedIn(title.id) || !hasBlockedWord(title.title || "")) return title;
  return { ...title, title: "Hidden title", year: "", genre: "", poster: null, rating: null };
}

// Only photos from Google accounts, where they all come from. People can write any
// address on their own card, and opening one would tell its server who looked. Null
// for any other.
export function safePhoto(address) {
  if (typeof address !== "string" || !/^https:\/\//i.test(address)) return null;
  try {
    const { href, hostname } = new URL(address);
    return hostname === "googleusercontent.com" || hostname.endsWith(".googleusercontent.com") ? href : null;
  } catch { return null; }
}

// Why a username can't be used, or null if it can.
export function usernameProblem(name) {
  if (name.length < 3) return "Use at least 3 characters.";
  if (name.length > 20) return "Use 20 characters or fewer.";
  if (!USERNAME.test(name)) return "Use only lowercase letters, numbers and underscores.";
  if (RESERVED.has(name)) return "That username isn’t available.";
  if (hasBlockedWord(name)) return "That username isn’t allowed.";
  return null;
}

export function displayNameProblem(name) {
  const text = String(name).trim();
  if (!text) return "Enter a name.";
  if (text.length > 50) return "Use 50 characters or fewer.";
  if (hasBlockedWord(text)) return "That name isn’t allowed.";
  return null;
}

// What someone is typing, made into something a username can be.
export const cleanUsername = text => String(text).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/^@/, "").replace(/[\s.-]+/g, "_").replace(/[^a-z0-9_]/g, "").slice(0, 20);

// Usernames to offer for a name, best first. `taken` is a Set.
export function suggestUsernames(displayName, taken = new Set(), count = 3) {
  const words = cleanUsername(displayName).split("_").filter(Boolean);
  const joined = words.join("");
  const bases = [joined, words.join("_"), words[0] || "", words.length > 1 ? words[0] + words[words.length - 1][0] : ""]
    .map(b => b.slice(0, 20));
  const out = [];
  const offer = name => { if (!usernameProblem(name) && !taken.has(name) && !out.includes(name)) out.push(name); };
  bases.forEach(offer);
  const stem = (bases.find(b => b.length >= 2 && !hasBlockedWord(b)) || "moviefan").slice(0, 16);
  for (let n = 2; out.length < count && n < 5000; n++) offer(stem + n);
  return out.slice(0, count);
}

// ─── The card others see ────────────────────────────────────
const TOP = 40;

// Titles a public account can be matched on, best first. Movies and shows have
// separate TMDB ids, so each is marked.
export function topIds(library) {
  const pick = (list, mark) => (list || []).filter(m => typeof m.id === "number").slice(0, TOP).map(m => mark + m.id);
  return [...pick(library.movies, "m"), ...pick(library.tvShows, "t")];
}

export function cardFields(library, isPrivate) {
  return {
    isPrivate: !!isPrivate,
    movieCount: (library.movies || []).length,
    tvShowCount: (library.tvShows || []).length,
    top: isPrivate ? [] : topIds(library),
  };
}

// ─── Suggestions ────────────────────────────────────────────

// Ties go by id, compared as plain text: localeCompare puts capitals elsewhere, and the
// app doesn't.
const byId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// `connections` are { follower, followee } among people I follow. Returns
// [{ uid, via: [uids] }], most mutual first.
export function friendsOfFriends(connections, me, following, hidden = new Set()) {
  const via = new Map();
  connections.forEach(({ follower, followee }) => {
    if (followee === me || following.has(followee) || hidden.has(followee)) return;
    if (!via.has(followee)) via.set(followee, new Set());
    via.get(followee).add(follower);
  });
  return [...via].map(([uid, who]) => ({ uid, via: [...who] }))
    .sort((a, b) => b.via.length - a.via.length || byId(a.uid, b.uid));
}

// Public cards sharing favourites with mine: more shared titles first, then
// titles both put near the top.
export function similarTaste(myTop, cards, me, following, hidden = new Set()) {
  const mine = new Map(myTop.map((id, i) => [id, i]));
  return cards.filter(c => c.uid !== me && !following.has(c.uid) && !hidden.has(c.uid) && !c.isPrivate)
    .map(card => {
      let shared = 0, closeness = 0;
      (card.top || []).forEach((id, i) => {
        if (!mine.has(id)) return;
        shared++;
        closeness += 1 - Math.min(1, Math.abs(mine.get(id) - i) / TOP);
      });
      return { uid: card.uid, shared, score: shared + closeness };
    })
    .filter(s => s.shared > 0)
    .sort((a, b) => b.score - a.score || byId(a.uid, b.uid));
}

// People who follow me that I don't follow or haven't asked to follow, newest
// first. `followers` holds [uid, when in ms] pairs, or is a Map of them.
export function followBack(followers, me, following, hidden = new Set()) {
  return [...followers].filter(([uid]) => uid !== me && !following.has(uid) && !hidden.has(uid))
    .sort((a, b) => b[1] - a[1] || byId(a[0], b[0])).map(([uid]) => uid);
}

// `connections` are { follower, followee } where each followee is someone I
// follow. Returns people who follow at least `least` of the same people as me,
// [{ uid, via: [uids we both follow] }], most in common first.
export function similarFollows(connections, me, following, hidden = new Set(), least = 2) {
  const via = new Map();
  connections.forEach(({ follower, followee }) => {
    if (follower === me || following.has(follower) || hidden.has(follower)) return;
    if (!via.has(follower)) via.set(follower, new Set());
    via.get(follower).add(followee);
  });
  return [...via].map(([uid, who]) => ({ uid, via: [...who] })).filter(s => s.via.length >= least)
    .sort((a, b) => b.via.length - a.via.length || byId(a.uid, b.uid));
}

// Public accounts that joined in the last `days` days, newest first: not me, nobody
// I follow or have asked to, nobody hidden, and no date still to come. `joined` is in
// milliseconds.
const DAY = 24 * 60 * 60 * 1000;
export function newcomers(cards, me, following, hidden = new Set(), now = Date.now(), days = 30) {
  return cards.filter(c => !c.isPrivate && c.joined && c.joined <= now && now - c.joined <= days * DAY && c.uid !== me && !following.has(c.uid) && !hidden.has(c.uid))
    .sort((a, b) => b.joined - a.joined || byId(a.uid, b.uid)).map(c => c.uid);
}

// ─── Searching by name ──────────────────────────────────────

const KEY = 15; // the longest start of a word kept for searching
const KEYS = 100;

// The words of a name, for searching: lowercase, without accents, split at
// anything that isn't a letter or a digit. "Zoë O'Brien-Smith" is zoe, o, brien, smith.
export function searchWords(text) {
  return Array.from(String(text || "")).map(c => c.toLowerCase()).join("").replace(/ς/g, "σ").normalize("NFKD").replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

// What a card can be found by: the start of every word of its name and
// username, two letters or more. Stored on the card, so a search for "huff"
// finds Axel Hufford.
export function nameKeys(displayName, username) {
  const keys = new Set();
  [...searchWords(displayName), ...searchWords(username)].forEach(word => {
    const letters = Array.from(word);
    for (let n = 2; n <= Math.min(letters.length, KEY); n++) keys.add(letters.slice(0, n).join(""));
  });
  return [...keys].slice(0, KEYS);
}

// The key to look a search up by: its longest word, as long as a stored key
// can be. Null if nothing typed is two letters long.
export function searchKey(text) {
  const words = searchWords(text).map(w => Array.from(w)).filter(w => w.length >= 2);
  if (!words.length) return null;
  return words.reduce((a, b) => (b.length > a.length ? b : a)).slice(0, KEY).join("");
}

// Whether every word typed starts a word of the card's name or username.
export function matchesSearch(text, card) {
  const typed = searchWords(text);
  const words = [...searchWords(card.displayName), ...searchWords(card.username)];
  return typed.length > 0 && typed.every(t => words.some(w => w.startsWith(t)));
}

export const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
