// Usernames, and who to suggest. Pure, so the iPhone app can match it.

export const USERNAME = /^[a-z0-9_]{3,20}$/;

const RESERVED = new Set(["admin", "administrator", "movi", "movirank", "support", "help", "about", "privacy", "terms", "settings", "login", "signin", "signup", "signout", "me", "you", "everyone", "official", "staff", "team", "moderator", "mod", "root", "system", "null", "undefined", "anonymous", "user", "users", "movie", "movies", "tv", "feed", "search", "invite"]);

// Short on purpose; reports cover the rest. The first list is matched anywhere,
// ignoring case, look-alike digits and separators. The second holds words that
// sit inside ordinary names (Matsushita, Ignazio), so they must stand alone.
const ANYWHERE = ["fuck", "nigger", "nigga", "faggot", "bitch", "whore", "pornhub", "cocksuck"];
const ALONE = ["shit", "cunt", "slut", "rapist", "nazi", "hitler", "kkk"];

export function hasBlockedWord(text) {
  const plain = String(text).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/0/g, "o").replace(/[1!|]/g, "i").replace(/3/g, "e").replace(/[4@]/g, "a").replace(/[5$]/g, "s").replace(/7/g, "t");
  const letters = plain.replace(/[^a-z]/g, "");
  const words = plain.split(/[^a-z]+/);
  return ANYWHERE.some(w => letters.includes(w)) || ALONE.some(w => letters === w || words.includes(w) || words.includes(w + "s"));
}

// Why a username can't be used, or null if it can.
export function usernameProblem(name) {
  if (name.length < 3) return "Use at least 3 characters.";
  if (name.length > 20) return "Use 20 characters or fewer.";
  if (!USERNAME.test(name)) return "Use only lowercase letters, numbers and underscores.";
  if (RESERVED.has(name)) return "That username isn't available.";
  if (hasBlockedWord(name)) return "That username isn't allowed.";
  return null;
}

export function displayNameProblem(name) {
  const text = String(name).trim();
  if (!text) return "Enter a name.";
  if (text.length > 50) return "Use 50 characters or fewer.";
  if (hasBlockedWord(text)) return "That name isn't allowed.";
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
    .sort((a, b) => b.via.length - a.via.length || a.uid.localeCompare(b.uid));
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
    .sort((a, b) => b.score - a.score || a.uid.localeCompare(b.uid));
}

export const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
