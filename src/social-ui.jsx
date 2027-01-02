// Feed, following, finding people, and account settings.
import { cleanUsername, displayNameProblem, safePhoto, suggestUsernames, usernameProblem } from "./core/people.mjs";
import { useDialog } from "./dialog.mjs";
import { firstLetter, suggestionNote } from "./others.mjs";
import { confirmsDeletion, deletionPhrase } from "./core/deletion.mjs";
import { accountProof } from "./core/joining.mjs";
import { qr } from "./core/qr.mjs";
import { activityItems, likedWhat, unseen, visibleLikers } from "./core/likes.mjs";
import { REVIEW_LIMIT, cleanReview, hasSlur, reviewLength, reviewProblem, titleReviews } from "./core/reviews.mjs";
import { dayOf, diaryMonths, diaryYears, monthAfter, monthWeeks, rankedLately, seenBefore, sortDiary, totalsLine, validDay, watchFacts, watchesOf, yearTotals } from "./core/diary.mjs";

const { useState, useEffect, useRef, useMemo, useCallback } = React;

const EMPTY = { following: new Map(), requested: new Map(), followers: new Map(), requests: new Map(), blocked: new Set(), ready: false };
const SITE = "https://movirank.com";
export const profileLink = card => SITE + "/u/" + card.username;

// My card and connections, kept current. `card` is undefined until the server has
// answered, and null only when it says this account hasn't picked a username. `failed`
// is tried again when the connection comes back, or `online` turns true.
export function useSocial(social, user, online) {
  const uid = user ? user.uid : null;
  const [card, setCard] = useState(undefined);
  const [connections, setConnections] = useState(EMPTY);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const current = useRef(uid);
  current.current = uid;

  // Keeps the card there is if it can't be read again.
  const reloadCard = useCallback(async () => {
    if (!social || !uid) return;
    try {
      const got = (await social.getCards([uid], { fresh: true })).get(uid) || null;
      if (current.current === uid) setCard(got);
    } catch (e) { console.error("The card couldn't be read again:", e); }
  }, [social, uid]);

  useEffect(() => {
    setCard(undefined);
    setConnections(EMPTY);
  }, [social, uid]);
  useEffect(() => {
    setFailed(false);
    if (!social || !uid) return;
    let on = true;
    const fail = e => { console.error("Following couldn't load:", e); if (on) setFailed(true); };
    social.getCards([uid], { fresh: true }).then(m => { if (on) setCard(m.get(uid) || null); }, fail);
    const stop = social.watchConnections(uid, c => { if (on) setConnections(c); }, fail);
    return () => { on = false; stop(); };
  }, [social, uid, attempt]);
  // A save writes the card along with the lists. Known here at once, it isn't taken for
  // one that's behind and written again.
  useEffect(() => (social ? social.onCard(saved => setCard(c => (c && c.uid === saved.uid ? saved : c))) : undefined), [social]);

  const retry = useCallback(() => setAttempt(n => n + 1), []);
  useEffect(() => { if (failed && online) retry(); }, [online]);
  useEffect(() => {
    if (!failed) return;
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [failed]);

  // For the moment after switching accounts, before the first effect runs.
  const mine = card && card.uid !== uid ? undefined : card;
  return { uid, card: mine, connections, failed: failed && (mine === undefined || !connections.ready), retry, setCard, reloadCard };
}

// Someone's photo, or the first letter of their name.
export function Avatar({ person, size = 40, className = "person-avatar", letterClass = "person-avatar person-avatar-ph" }) {
  const photo = person ? safePhoto(person.photoURL) : null;
  const [failed, setFailed] = useState(null);
  const style = size ? { width: size, height: size } : null;
  return photo && failed !== photo
    ? <img loading="lazy" src={photo} alt="" className={className} style={style} referrerPolicy="no-referrer" onError={() => setFailed(photo)} />
    : <div className={letterClass} style={size ? { ...style, fontSize: size * 0.42 } : null} aria-hidden="true">{firstLetter(person && person.displayName)}</div>;
}

// ─── Dialogs ────────────────────────────────────────────────

// What every dialog does: takes the focus and gives it back, keeps Tab inside, holds
// the page behind it still, and closes on Escape (the top one only) or a click beside
// it. Without onClose it stays open.
export function Dialog({ label, onClose, overlay = "import-overlay", className = "import-modal social-modal", children }) {
  const dialog = useDialog(true, onClose, label);
  return (
    <div className={overlay} {...dialog.backdrop}>
      <div className={className} {...dialog.box}>{children}</div>
    </div>
  );
}

function Modal({ title, onClose, children, closeLabel = "Close" }) {
  return (
    <Dialog label={title} onClose={onClose}>
      <h3>{title}</h3>
      {children}
      {onClose && <div className="import-btns"><button className="import-btn import-btn-secondary" onClick={onClose}>{closeLabel}</button></div>}
    </Dialog>
  );
}

// ─── Follow button ──────────────────────────────────────────
export function FollowButton({ person, ctx, small }) {
  const { uid, connections, act, needUsername, onSignIn } = ctx;
  const [busy, setBusy] = useState(false);
  if (uid === person.uid) return null;
  const { following, requested, followers, blocked } = connections;
  const state = blocked.has(person.uid) ? "blocked" : following.has(person.uid) ? "following" : requested.has(person.uid) ? "requested" : "none";
  const label = { blocked: "Unblock", following: "Following", requested: "Requested", none: followers.has(person.uid) ? "Follow back" : person.isPrivate ? "Request" : "Follow" }[state];
  async function click(e) {
    e.stopPropagation();
    if (!uid) return onSignIn(`Sign in to follow ${person.displayName}.`);
    if (needUsername()) return;
    if (state === "following" && person.isPrivate && !window.confirm(`Unfollow ${person.displayName}? You’d need to ask again to see their rankings.`)) return;
    setBusy(true);
    await act[{ blocked: "unblock", following: "unfollow", requested: "unfollow", none: "follow" }[state]](person);
    setBusy(false);
  }
  return (
    <button className={"follow-btn" + (state === "none" ? " primary" : "") + (small ? " small" : "")} disabled={busy || (uid && !connections.ready)}
      aria-pressed={state === "following"} aria-label={`${label} ${person.displayName}`} onClick={click}>{label}</button>
  );
}

function PersonRow({ person, ctx, note, badge, score, actions }) {
  const open = () => ctx.onViewProfile(person.uid);
  return (
    <div className="person-row" role="button" tabIndex={0} onClick={open} onKeyDown={e => { if (e.key === "Enter" && e.target === e.currentTarget) open(); }}>
      <Avatar person={person} />
      <div className="person-info">
        <div className="person-name">{person.displayName}{person.isPrivate && <span role="img" aria-label="Private account" title="Private account"> 🔒</span>}</div>
        <div className="person-username">{person.username ? "@" + person.username : "No username yet"}{note ? ` · ${note}` : ""}</div>
        {badge && <BadgeChip badge={badge} name={person.uid === ctx.uid ? null : person.displayName} />}
      </div>
      {score != null && <MatchChip score={score} name={person.displayName} tipSide="right"
        className={"compatibility-badge " + (score >= 70 ? "compatibility-high" : score >= 40 ? "compatibility-mid" : "compatibility-low")}>{score}%</MatchChip>}
      {actions || <FollowButton person={person} ctx={ctx} small />}
    </div>
  );
}

// What a match % means: matches computeCompatibility (src/core/compatibility.mjs),
// mostly how alike shared titles are placed, partly how many are shared.
function matchExplanation(name) {
  return `How alike ${name ? `your rankings and ${name}’s` : "your rankings"} are. It looks at the movies and shows you’ve both ranked: mostly whether you put them in similar places, and partly how many you have in common.`;
}

// A match %, explained on hover, and in a card on a click or tap.
function MatchChip({ score, name, className, tipSide, children }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const text = matchExplanation(name);
  return <>
    <button type="button" className={className + " has-tip"} aria-label={`${score}% match. ${text}`}
      onClick={e => { e.stopPropagation(); setOpen(true); }} onKeyDown={e => e.stopPropagation()}>
      {children}
      <span className={"personal-badge-tip" + (tipSide === "right" ? " tip-right" : "")} role="tooltip">{text}</span>
    </button>
    {open && (
      <Dialog label={`${score}% match`} onClose={close} overlay="badge-modal-backdrop" className="badge-modal">
        <button className="badge-modal-close" aria-label="Close" onClick={close}>&times;</button>
        <div className="badge-modal-emoji">{score}%</div>
        <div className="badge-modal-label">Match{name ? ` with ${name}` : ""}</div>
        <div className="badge-modal-tooltip">{text}</div>
        <div className="badge-modal-who" style={{ marginTop: 12, marginBottom: 0 }}>100% would be the same titles in the same order.</div>
        <button className="badge-modal-action" onClick={close} autoFocus>Got it</button>
      </Dialog>
    )}
  </>;
}

// An award, explained on hover, and in a card on a click or tap (phones have no hover).
// `name` is whose it is; null for your own.
function BadgeChip({ badge, name }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <>
    <button type="button" className="personal-badge" aria-label={`${badge.label}: ${badge.tooltip}`}
      onClick={e => { e.stopPropagation(); setOpen(true); }} onKeyDown={e => e.stopPropagation()}>
      <span className="personal-badge-emoji" aria-hidden="true">{badge.emoji}</span><span className="personal-badge-label">{badge.label}</span>
      <span className="personal-badge-tip" role="tooltip">{badge.tooltip}</span>
    </button>
    {open && (
      <Dialog label={badge.label} onClose={close} overlay="badge-modal-backdrop" className="badge-modal">
        <button className="badge-modal-close" aria-label="Close" onClick={close}>&times;</button>
        <div className="badge-modal-emoji" aria-hidden="true">{badge.emoji}</div>
        <div className="badge-modal-label">{badge.label}</div>
        <div className="badge-modal-who">{name ? `${name}’s award` : "Your award"} among the people you follow</div>
        <div className="badge-modal-tooltip">{badge.tooltip}</div>
        <button className="badge-modal-action" onClick={close} autoFocus>Got it</button>
      </Dialog>
    )}
  </>;
}

// The cards of these people, in this order: { people, failed, retry }. `people` is
// null while loading. Anyone without a card any more is left out.
function usePeople(ctx, uids) {
  const key = uids ? uids.join() : null;
  const [people, setPeople] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (key === null) return;
    let on = true;
    setFailed(false);
    ctx.social.getCards(uids).then(m => { if (on) setPeople(uids.map(u => m.get(u)).filter(Boolean)); },
      e => { console.error("People couldn't load:", e); if (on) setFailed(true); });
    return () => { on = false; };
  }, [key, attempt]);
  return { people, failed, retry: () => setAttempt(n => n + 1) };
}

const byName = (a, b) => a.displayName.localeCompare(b.displayName) || (a.uid < b.uid ? -1 : 1);

const Loading = () => <div className="social-loading"><div className="spinner"></div></div>;
const Empty = ({ children }) => <div className="community-empty">{children}</div>;
const Failed = ({ what, onRetry }) => (
  <div className="community-empty" role="status">
    <p>Couldn’t load {what}. Check your connection and try again.</p>
    <button className="import-btn import-btn-secondary" onClick={onRetry}>Try again</button>
  </div>
);

export function PeopleModal({ title, uids, ctx, onClose, sorted }) {
  const { people, failed, retry } = usePeople(ctx, uids);
  return (
    <Modal title={title} onClose={onClose}>
      {failed ? <Failed what="these people" onRetry={retry} />
        : !people ? <Loading />
        : people.length === 0 ? <p>Nobody yet.</p>
        : <div className="person-list">{(sorted ? [...people].sort(byName) : people).map(p => <PersonRow key={p.uid} person={p} ctx={{ ...ctx, onViewProfile: u => { onClose(); ctx.onViewProfile(u); } }} />)}</div>}
    </Modal>
  );
}

// ─── Username ───────────────────────────────────────────────
function UsernameField({ value, onChange, social, uid, current, onState }) {
  const [state, setState] = useState({ text: "", ok: false });
  useEffect(() => {
    const problem = usernameProblem(value);
    const set = s => { setState(s); onState(s.ok); };
    if (problem) return set({ text: value ? problem : "", ok: false });
    if (value === current) return set({ text: "This is your username.", ok: true });
    set({ text: "Checking…", ok: false });
    let on = true;
    const t = setTimeout(() => social.usernameFree(value, uid).then(
      free => { if (on) set(free ? { text: "Available", ok: true } : { text: "That username is taken.", ok: false }); },
      () => { if (on) set({ text: "Couldn’t check. Try again in a moment.", ok: false }); }), 400);
    return () => { on = false; clearTimeout(t); };
  }, [value, current]);
  return (
    <label className="social-field">
      <span>Username</span>
      <div className="username-input"><span>@</span><input className="auth-input" value={value} maxLength={20} autoCapitalize="none" autoCorrect="off" spellCheck={false}
        onChange={e => onChange(cleanUsername(e.target.value))} aria-describedby="username-state" /></div>
      <small id="username-state" role="status" className={state.ok ? "ok" : ""}>{state.text || "Use 3 to 20 letters, numbers or underscores."}</small>
    </label>
  );
}

export function UsernameModal({ ctx, user, library, isPrivate, onDone, onLater, reason }) {
  const { social } = ctx;
  const [name, setName] = useState("");
  const [shown, setShown] = useState(user.displayName || "");
  // Until they choose, this is the account's own setting, which may still be
  // loading. Only a choice made here changes it.
  const [choice, setChoice] = useState(null);
  const hidden = choice === null ? isPrivate : choice;
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let on = true;
    (async () => {
      for (const s of suggestUsernames(user.displayName || "", new Set(), 6)) {
        if (await social.usernameFree(s, user.uid).catch(() => false)) { if (on) setName(n => n || s); return; }
      }
    })();
    return () => { on = false; };
  }, []);
  async function save() {
    const bad = displayNameProblem(shown);
    if (bad) return setError(bad);
    setBusy(true);
    setError("");
    try {
      const { card, created } = await social.claimUsername(user, name, { displayName: shown, library, isPrivate: hidden, choice });
      onDone(card, choice, created);
    } catch (e) {
      console.error("Couldn't claim the username:", e);
      setError(e.code === "taken" ? "Someone just took that username. Try another." : "Couldn’t save. Check your connection and try again.");
      setBusy(false);
    }
  }
  return (
    <Modal title="Pick a username" onClose={busy ? null : onLater} closeLabel="Later">
      <p>{reason || "It’s how friends find and follow you. You can change it later."}</p>
      <UsernameField value={name} onChange={setName} social={social} uid={user.uid} onState={setOk} />
      <label className="social-field"><span>Name</span><input className="auth-input" value={shown} maxLength={50} onChange={e => setShown(e.target.value)} /></label>
      <fieldset className="social-choice">
        <legend>Who can see your rankings?</legend>
        <label><input type="radio" name="privacy" checked={!hidden} onChange={() => setChoice(false)} /><span><b>Everyone</b><small>Anyone can follow you and see your lists and activity.</small></span></label>
        <label><input type="radio" name="privacy" checked={hidden} onChange={() => setChoice(true)} /><span><b>Followers you approve</b><small>Only they see your lists and activity.</small></span></label>
        <small>Your name, username, photo and how many titles you’ve ranked are always visible. You can change this later.</small>
      </fieldset>
      <RulesNote />
      {error && <div className="auth-error" role="alert">{error}</div>}
      <button className="import-btn import-btn-primary social-wide" disabled={!ok || busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
    </Modal>
  );
}

// Said wherever a name is chosen.
const RulesNote = () => (
  <p><small>Others see your name, username and photo. By saving you agree to <a href="/support#rules" target="_blank" rel="noopener noreferrer">Movirank’s rules</a>: no harassment, hateful or sexual content, or pretending to be someone else. Accounts that break them are removed.</small></p>
);

// ─── Account settings ───────────────────────────────────────
export function AccountModal({ ctx, user, card, isPrivate, canTogglePrivate, onTogglePrivate, onInvite, onBackups, onDelete, onAddMethod, onClose, onToast, onCard }) {
  const { social } = ctx;
  const [view, setView] = useState("main");
  const [name, setName] = useState(card.username);
  const [shown, setShown] = useState(card.displayName);
  const [ok, setOk] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changed = name !== card.username || shown.trim() !== card.displayName;
  async function save() {
    const bad = displayNameProblem(shown);
    if (bad) return setError(bad);
    setBusy(true);
    setError("");
    try {
      if (name !== card.username) await social.claimUsername(user, name, { displayName: shown });
      else await social.setDisplayName(user.uid, shown, card.username);
      await onCard();
      onToast("Saved.");
    } catch (e) {
      console.error("Couldn't save the account:", e);
      setError(e.code === "taken" ? "Someone just took that username. Try another." : "Couldn’t save. Check your connection and try again.");
    }
    setBusy(false);
  }
  const [, setAdded] = useState(0);
  const methods = user.providerData.map(p => p.providerId);
  async function add(kind) {
    setError("");
    try { if (await onAddMethod(kind)) setAdded(n => n + 1); } catch (e) { setError(e.message); }
  }
  if (view === "blocked") return <BlockedModal ctx={ctx} onClose={() => setView("main")} />;
  return (
    <Modal title="Account" onClose={onClose}>
      <UsernameField value={name} onChange={setName} social={social} uid={user.uid} current={card.username} onState={setOk} />
      <label className="social-field"><span>Name</span><input className="auth-input" value={shown} maxLength={50} onChange={e => setShown(e.target.value)} /></label>
      {error && <div className="auth-error" role="alert">{error}</div>}
      {changed && <RulesNote />}
      <button className="import-btn import-btn-primary social-wide" disabled={!changed || !ok || busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
      <label className="social-switch">
        <span><b>Private account</b><small>{isPrivate ? "Only your followers see your lists and activity. You approve new ones." : "Anyone can follow you and see your lists and activity."}</small></span>
        <input type="checkbox" role="switch" checked={isPrivate} disabled={!canTogglePrivate} onChange={onTogglePrivate} />
      </label>
      <div className="social-links">
        <button onClick={onInvite}>Invite friends</button>
        {!methods.includes("apple.com") && <button onClick={() => add("apple")}>Add Sign in with Apple</button>}
        {!methods.includes("google.com") && <button onClick={() => add("google")}>Add Sign in with Google</button>}
        <button onClick={() => setView("blocked")}>Blocked people{ctx.connections.blocked.size ? ` (${ctx.connections.blocked.size})` : ""}</button>
        <button onClick={onBackups}>Restore an earlier version</button>
        <button className="social-danger" onClick={onDelete}>Delete account</button>
      </div>
    </Modal>
  );
}

function BlockedModal({ ctx, onClose }) {
  const { people, failed, retry } = usePeople(ctx, [...ctx.connections.blocked].sort());
  // Everyone's card was asked for; whoever has none has deleted their account.
  const gone = people ? [...ctx.connections.blocked].filter(uid => !people.some(p => p.uid === uid)).sort().map(uid => ({ uid, displayName: "Deleted account" })) : [];
  return (
    <Modal title="Blocked people" onClose={onClose} closeLabel="Back">
      <p>They can’t follow you or see your rankings while signed in, and aren’t told.</p>
      {failed ? <Failed what="these people" onRetry={retry} /> : !people ? <Loading /> : !people.length && !gone.length ? <p>You haven’t blocked anyone.</p>
        : <div className="person-list">{[...people].sort(byName).map(p => <PersonRow key={p.uid} person={p} ctx={ctx} />)}
          {gone.map(p => <div key={p.uid} className="person-row"><div className="person-info"><div className="person-name">{p.displayName}</div></div><FollowButton person={p} ctx={ctx} /></div>)}</div>}
    </Modal>
  );
}

export function InviteModal({ card, onClose, onToast }) {
  const link = profileLink(card);
  const rows = useMemo(() => qr(link), [link]);
  const n = rows.length + 8;
  const path = rows.map((row, r) => row.map((dark, c) => (dark ? `M${c + 4} ${r + 4}h1v1h-1z` : "")).join("")).join("");
  const share = () => {
    if (navigator.share) navigator.share({ title: "Movirank", text: `Follow me on Movirank: @${card.username}`, url: link }).catch(() => {});
    else copy();
  };
  const copy = () => navigator.clipboard ? navigator.clipboard.writeText(link).then(() => onToast("Link copied."), () => onToast(link)) : onToast(link);
  const message = `Follow me on Movirank, where I rank the movies and shows I’ve seen: ${link}`;
  return (
    <Modal title="Invite friends" onClose={onClose}>
      <p>They’ll see your profile with a Follow button.</p>
      <svg className="invite-qr" viewBox={`0 0 ${n} ${n}`} role="img" aria-label={`QR code for ${link}`} shapeRendering="crispEdges"><rect width={n} height={n} fill="#fff" /><path d={path} fill="#000" /></svg>
      <div className="invite-link">{link.replace("https://", "")}</div>
      <div className="import-btns">
        <button className="import-btn import-btn-primary" onClick={share}>Share</button>
        <button className="import-btn import-btn-secondary" onClick={copy}>Copy link</button>
      </div>
      <div className="import-btns">
        <a className="import-btn import-btn-secondary" href={`sms:?&body=${encodeURIComponent(message)}`}>Text</a>
        <a className="import-btn import-btn-secondary" href={`mailto:?subject=${encodeURIComponent("Follow me on Movirank")}&body=${encodeURIComponent(message)}`}>Email</a>
      </div>
    </Modal>
  );
}

// For an Apple Account that is new to Movirank. onJoin throws an Error whose message is
// shown, empty when they only closed the window; true once Apple can be added.
export function NewcomerModal({ onStartNew, onJoin, onJoined, onCancel }) {
  const [view, setView] = useState("ask");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function join(...how) {
    setBusy(true);
    setError("");
    try { if (await onJoin(...how)) onJoined(); } catch (e) { setError(e.message); setPassword(""); setBusy(false); }
  }
  return (
    <Modal title="Have you used Movirank before?" onClose={busy ? null : onCancel} closeLabel="Cancel">
      <p>This Apple Account is new to Movirank. If you have an account here or in the app, sign in to it so your rankings stay together.</p>
      {view === "ask" ? <>
        <button className="import-btn import-btn-primary social-wide" onClick={() => setView("join")}>I already have an account</button>
        <button className="import-btn import-btn-secondary social-wide" onClick={onStartNew}>I’m new here</button>
      </> : <>
        <button className="import-btn import-btn-primary social-wide" disabled={busy} onClick={() => join()}>Sign in with Google</button>
        <form onSubmit={e => { e.preventDefault(); if (email && password && !busy) join(email, password); }}>
          <label className="social-field"><span>Email</span><input className="auth-input" type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} disabled={busy} /></label>
          <label className="social-field"><span>Password</span><input className="auth-input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} disabled={busy} /></label>
          <button type="submit" className="import-btn import-btn-secondary social-wide" disabled={busy || !email || !password}>Sign in with email</button>
        </form>
        {error && <div className="auth-error" role="alert">{error}</div>}
      </>}
    </Modal>
  );
}

// After joining. A button, as browsers open Apple's window only from a tap.
export function AddAppleModal({ onAdd, onClose }) {
  const [error, setError] = useState("");
  async function add() {
    setError("");
    try { if (await onAdd()) onClose(); } catch (e) { setError(e.message); }
  }
  return (
    <Modal title="You’re signed in" onClose={onClose} closeLabel="Not now">
      <p>Add Apple to your account to sign in with it from now on.</p>
      {error && <div className="auth-error" role="alert">{error}</div>}
      <button className="import-btn import-btn-primary social-wide" onClick={add}>Add Sign in with Apple</button>
    </Modal>
  );
}

// `providers` are how this account signs in, which decides how it proves itself. onConfirm(password) throws when the account is
// still there.
export function DeleteAccountModal({ username, providers, counts, onSaveCopy, onConfirm, onClose }) {
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const proof = accountProof(providers), hasPassword = proof === "password";
  const ready = confirmsDeletion(typed, username) && (!hasPassword || password);
  async function go(e) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      await onConfirm(hasPassword ? password : null);
    } catch (err) {
      console.error("Couldn't delete the account:", err);
      setError(err.message);
      setPassword("");
      setBusy(false);
    }
  }
  return (
    <Modal title="Delete your account?" onClose={busy ? null : onClose} closeLabel="Cancel">
      <p><b>This can’t be undone.</b> It removes your {counts.ranked > 0 && <>{counts.ranked} ranked {counts.ranked === 1 ? "title" : "titles"}, your </>}watchlists, diary, backups, posts, reviews, likes, followers and who you follow{username ? <>, and frees <b>@{username}</b></> : null}. They go from this device too.</p>
      <p>Copies on your other devices stay there until you clear them, but can’t be uploaded again.</p>
      <button className="import-btn import-btn-secondary social-wide" onClick={onSaveCopy} disabled={busy}>Save a copy of my rankings first</button>
      <form onSubmit={go}>
        <label className="social-field"><span>Type <b>{deletionPhrase(username)}</b> to confirm</span>
          <input className="auth-input" value={typed} onChange={e => setTyped(e.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} disabled={busy} /></label>
        {hasPassword
          ? <label className="social-field"><span>Your password</span><input className="auth-input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} disabled={busy} /></label>
          : <p><small>You’ll be asked to sign in with {proof === "apple" ? "Apple" : "Google"} once more.</small></p>}
        {error && <div className="auth-error" role="alert">{error}</div>}
        <button type="submit" className="import-btn social-wide social-delete" disabled={!ready || busy}>{busy ? "Deleting…" : "Delete my account"}</button>
      </form>
    </Modal>
  );
}

const REASONS = [["name", "Their name or username"], ["photo", "Their photo"], ["titles", "Titles they added"], ["harassment", "Harassment"], ["other", "Something else"]];
// `post` is the review being reported, when it's one.
export function ReportModal({ person, ctx, onClose, onToast, post }) {
  const reasons = post ? [["review", "What this review says"], ...REASONS] : REASONS;
  const [reason, setReason] = useState(post ? "review" : "name");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try {
      await ctx.social.report(ctx.uid, person.uid, reason, details, post && post._id);
      onToast("Thanks. We’ll take a look.");
      onClose();
    } catch (e) { console.error(e); onToast("Couldn’t send the report. Check your connection and try again."); setBusy(false); }
  }
  return (
    <Modal title={`Report ${person.displayName}`} onClose={onClose} closeLabel="Cancel">
      <fieldset className="social-choice"><legend>What’s wrong?</legend>
        {reasons.map(([id, text]) => <label key={id}><input type="radio" name="reason" checked={reason === id} onChange={() => setReason(id)} /><span><b>{text}</b></span></label>)}
      </fieldset>
      <label className="social-field"><span>Anything else? (optional)</span><textarea className="auth-input" rows={3} maxLength={500} value={details} onChange={e => setDetails(e.target.value)} /></label>
      <p>They aren’t told. You can also block them.</p>
      <button className="import-btn import-btn-primary social-wide" disabled={busy} onClick={send}>Send report</button>
    </Modal>
  );
}

const confirmRemove = p => window.confirm(`Remove ${p.displayName} from your followers? They won’t be told. They can follow you again.`);

// ─── Profile header ─────────────────────────────────────────
export function ProfileHeader({ person, ctx, score, onToast }) {
  // Each undefined until loaded, null when only their followers may see.
  const [lists, setLists] = useState({ followers: undefined, following: undefined });
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(null);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const { social, uid, connections, act } = ctx;
  // What changes these lists: whether I follow them, or on my own profile whom I follow and who follows me.
  const changes = person.uid === uid ? [...connections.following, "", ...connections.followers].join() : connections.following.has(person.uid);
  useEffect(() => {
    let on = true;
    setFailed(false);
    if (!uid) return setLists({ followers: undefined, following: undefined });
    Promise.all([social.people(person.uid, "followee"), social.people(person.uid, "follower")])
      .then(([followers, following]) => { if (on) setLists({ followers, following }); }, e => { console.error(e); if (on) setFailed(true); });
    return () => { on = false; };
  }, [person.uid, uid, changes, attempt]);
  // The menu closes on Escape, or a click anywhere else.
  const menuBox = useRef(null);
  useEffect(() => {
    if (!menu) return;
    const close = e => { if (e.type === "keydown" ? e.key === "Escape" : !(menuBox.current && menuBox.current.contains(e.target))) setMenu(false); };
    document.addEventListener("keydown", close);
    document.addEventListener("click", close);
    return () => { document.removeEventListener("keydown", close); document.removeEventListener("click", close); };
  }, [menu]);
  // A count that couldn't load shows a dash; tapping it tries again.
  // An open list keeps who was in it, so someone just unfollowed can be followed again.
  const show = side => (lists[side] ? setOpen({ side, uids: lists[side] }) : setAttempt(n => n + 1));
  const shut = side => !lists[side] && !(failed && lists[side] === undefined);
  const count = list => (list === undefined ? "–" : list === null ? <span role="img" aria-label="Only approved followers can see this">🔒</span> : list.length >= 200 ? "200+" : list.length);
  const followsMe = connections.followers.has(person.uid);
  const blocked = connections.blocked.has(person.uid);
  return (
    <div className="profile-social">
      <div className="person-username">@{person.username}{followsMe && <span className="follows-you">Follows you</span>}</div>
      {uid && <div className="profile-counts">
        <button disabled={shut("followers")} onClick={() => show("followers")}><b>{count(lists.followers)}</b> {lists.followers && lists.followers.length === 1 ? "follower" : "followers"}</button>
        <button disabled={shut("following")} onClick={() => show("following")}><b>{count(lists.following)}</b> following</button>
        {score != null && <MatchChip score={score} name={person.displayName} className="profile-match"><b>{score}%</b> match</MatchChip>}
      </div>}
      <div ref={menuBox}>
      <div className="profile-actions">
        <FollowButton person={person} ctx={ctx} />
        {uid && uid !== person.uid && <button className="follow-btn" aria-haspopup="menu" aria-expanded={menu} aria-label="More" onClick={() => setMenu(m => !m)}>•••</button>}
      </div>
      {menu && <div className="social-links profile-menu" role="menu">
        {followsMe && <button role="menuitem" onClick={() => { setMenu(false); if (confirmRemove(person)) act.removeFollower(person); }}>Remove follower</button>}
        <button role="menuitem" onClick={() => { setMenu(false); if (blocked) act.unblock(person); else if (window.confirm(`Block ${person.displayName}? You’ll stop following each other, and they won’t be told.`)) act.block(person); }}>{blocked ? "Unblock" : "Block"}</button>
        <button role="menuitem" onClick={() => { setMenu(false); setReporting(true); }}>Report</button>
      </div>}
      </div>
      {open && <PeopleModal title={open.side === "followers" ? "Followers" : "Following"} uids={open.uids} sorted ctx={ctx} onClose={() => setOpen(null)} />}
      {reporting && <ReportModal person={person} ctx={ctx} onClose={() => setReporting(false)} onToast={onToast} />}
    </div>
  );
}

// ─── Reviews ────────────────────────────────────────────────
// A review's words. Ones marked as spoilers stay hidden until asked for, except
// from their author. One with a slur, which the apps won't post but the database
// can't tell, is hidden from everyone else.
function ReviewText({ review, mine }) {
  const [shown, setShown] = useState(false);
  if (!mine && hasSlur(review.text)) return <p className="review-text review-hidden">Review hidden</p>;
  if (review.spoilers && !shown && !mine) {
    return <button className="review-spoiler" onClick={e => { e.stopPropagation(); setShown(true); }}>Has spoilers. Show the review</button>;
  }
  return <p className="review-text">{review.text}</p>;
}

// The text boxes holding a review that would be lost.
const unsavedReviews = new Set();
// False when they'd rather keep writing. Ask before closing `inside`, a selector for
// whatever holds the editor.
export const mayLeaveReview = inside => ![...unsavedReviews].some(box => box.closest(inside)) || confirmDiscard();
const confirmDiscard = () => window.confirm("Discard your review? What you’ve written won’t be saved.");

function ReviewEditor({ review, onSave, onCancel }) {
  const [text, setText] = useState(review ? review.text : "");
  const [spoilers, setSpoilers] = useState(review ? !!review.spoilers : false);
  const [busy, setBusy] = useState(false);
  const n = reviewLength(text);
  const problem = reviewProblem(text);
  const box = useRef(null);
  const changed = cleanReview(text) !== (review ? cleanReview(review.text) : "");
  useEffect(() => {
    if (!changed) return;
    const words = box.current;
    unsavedReviews.add(words);
    const ask = e => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", ask);
    return () => { unsavedReviews.delete(words); window.removeEventListener("beforeunload", ask); };
  }, [changed]);
  async function save() {
    if (problem) return;
    setBusy(true);
    if (!(await onSave(cleanReview(text), spoilers))) setBusy(false);
  }
  return (
    <div className="review-editor">
      <textarea ref={box} className="auth-input" rows={4} autoFocus value={text} onChange={e => setText(e.target.value)}
        placeholder="What did you think?" aria-label="Your review" />
      <div className="review-editor-row">
        <label className="review-spoiler-check"><input type="checkbox" checked={spoilers} onChange={e => setSpoilers(e.target.checked)} /> Has spoilers</label>
        <span className={"review-count" + (n > REVIEW_LIMIT ? " over" : "")}>{n}/{REVIEW_LIMIT}</span>
      </div>
      {n > 0 && n <= REVIEW_LIMIT && problem && <p className="review-problem" role="alert">{problem}</p>}
      <div className="review-editor-row">
        <button className="title-page-btn" onClick={() => { if (!changed || confirmDiscard()) onCancel(); }} disabled={busy}>Cancel</button>
        <button className="title-page-btn primary" onClick={save} disabled={busy || !!problem}>{busy ? "Saving…" : review ? "Save" : "Post review"}</button>
      </div>
    </div>
  );
}

// Reviews on a title's page and in its details: mine first, then people I follow,
// then everyone else. Only someone who ranked the title can review it.
export function TitleReviews({ ctx, movie, isTV, myRank, startWriting, timeAgo }) {
  const following = useMemo(() => [...ctx.connections.following.keys()].sort(), [ctx.connections.following]);
  const [reviews, setReviews] = useState(null);
  const [writing, setWriting] = useState(!!startWriting);
  const [reporting, setReporting] = useState(null);
  const [again, setAgain] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!ctx.social || !movie) return;
    let on = true;
    setFailed(false);
    ctx.social.reviewsOf(movie.id, isTV, ctx.uid, following).then(r => { if (on) setReviews(r); }, e => { console.error("Reviews couldn't load:", e); if (on) setFailed(true); });
    return () => { on = false; };
  }, [movie && movie.id, isTV, ctx.uid, following.join(), again]);
  useEffect(() => { if (startWriting) setWriting(true); }, [startWriting]);
  const shown = useMemo(() => titleReviews(reviews || [], ctx.uid, new Set(following), ctx.connections.blocked), [reviews, following, ctx.connections.blocked, ctx.uid]);
  const authors = usePeople(ctx, reviews ? [...new Set(shown.map(r => r.uid))] : null);
  const { people } = authors;
  if (!ctx.social || !movie) return null;
  const mine = shown.find(r => r.uid === ctx.uid) || null;
  const canWrite = !!ctx.uid && myRank != null;
  const named = new Map((people || []).map(p => [p.uid, p]));
  const others = shown.filter(r => r.uid !== ctx.uid && named.has(r.uid));
  const count = others.length + (mine ? 1 : 0);
  // Never offer to write one before knowing whether there is one already.
  const writable = !!reviews && (canWrite || !!mine);
  if (reviews && people && !others.length && !mine && !canWrite) return null;

  async function save(text, spoilers) {
    if (ctx.needUsername()) return false;
    try {
      await ctx.social.saveReview(ctx.uid, { movie, isTV, rank: myRank, text, spoilers, isPrivate: ctx.isPrivate, identity: ctx.identity() }, mine);
      setWriting(false);
      setAgain(a => a + 1);
      ctx.toast(mine ? "Review saved" : "Review posted");
      return true;
    } catch (e) {
      console.error(e);
      ctx.toast("Couldn’t save the review. Check your connection and try again.");
      return false;
    }
  }
  async function remove() {
    if (!window.confirm("Delete your review? Its likes go with it.")) return;
    try {
      await ctx.social.deleteReview(mine);
      setAgain(a => a + 1);
      ctx.toast("Review deleted");
    } catch (e) { console.error(e); ctx.toast("Couldn’t delete the review. Check your connection and try again."); }
  }
  const head = (r, person) => (
    <div className="review-head">
      <button className="feed-avatar" aria-label={r.uid === ctx.uid ? "See your profile" : `See ${person.displayName}’s profile`} onClick={() => ctx.onViewProfile(r.uid)}><Avatar person={person} size={28} /></button>
      <button className="review-name" onClick={() => ctx.onViewProfile(r.uid)}>{r.uid === ctx.uid ? "You" : person.displayName}</button>
      {Number.isInteger(r.rank) && <span className="review-rank">{r.uid === ctx.uid ? "rank" : "ranks"} it #{r.rank}</span>}
      <span className="activity-time">{timeAgo(r.at)}{r.editedAt ? " · edited" : ""}</span>
    </div>
  );
  return (
    <section className="reviews" aria-label="Reviews">
      <h3 className="reviews-title">Reviews{people && count > 0 ? ` (${count})` : ""}</h3>
      {writing && writable ? <ReviewEditor key={mine ? "edit" : "new"} review={mine} onSave={save} onCancel={() => setWriting(false)} />
        : mine ? (
          <div className="review mine">
            {head(mine, { ...ctx.identity(), uid: ctx.uid })}
            <ReviewText review={mine} mine />
            {mine.spoilers && <div className="review-rank">Marked as having spoilers</div>}
            <div className="review-actions">
              <button onClick={() => setWriting(true)}>Edit</button>
              <button onClick={remove}>Delete</button>
            </div>
          </div>
        ) : writable ? <button className="title-page-btn review-write" onClick={() => { if (!ctx.needUsername()) setWriting(true); }}>Write a review</button> : null}
      {failed || authors.failed ? <Failed what="reviews" onRetry={() => { setAgain(a => a + 1); authors.retry(); }} /> : !reviews || !people ? <Loading /> : others.map(r => (
        <div key={r._id} className="review">
          {head(r, named.get(r.uid))}
          <ReviewText review={r} />
          <div className="review-actions">{ctx.uid ? <button onClick={() => setReporting(r)}>Report</button> : <a href="/support#report">Report</a>}</div>
        </div>
      ))}
      {reporting && named.get(reporting.uid) && <ReportModal person={named.get(reporting.uid)} post={reporting} ctx={ctx} onClose={() => setReporting(null)} onToast={ctx.toast} />}
    </section>
  );
}

// ─── Diary ──────────────────────────────────────────────────
// "Dec 5, 2026", from a stored day.
const shownDay = day => new Date(day + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", calendar: "gregory" });

function WatchForm({ entry, rewatch, onSave, onCancel, onRemove }) {
  const today = dayOf(new Date());
  const [day, setDay] = useState(entry ? entry.day : today);
  const [again, setAgain] = useState(entry ? !!entry.rewatch : !!rewatch);
  const [busy, setBusy] = useState(false);
  const ok = validDay(day, today);
  async function run(work) {
    setBusy(true);
    if (!(await work())) setBusy(false);
  }
  return (
    <form className="watch-form" onSubmit={e => { e.preventDefault(); if (ok) run(() => onSave({ day, rewatch: again })); }}>
      <label className="watch-form-day">Watched <input className="auth-input" type="date" value={day} min="1888-01-01" max={today} required onChange={e => setDay(e.target.value)} /></label>
      <label className="review-spoiler-check"><input type="checkbox" checked={again} onChange={e => setAgain(e.target.checked)} /> Seen it before</label>
      <div className="review-editor-row">
        <button type="button" className="title-page-btn" disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="submit" className="title-page-btn primary" disabled={busy || !ok}>{busy ? "Saving…" : "Save"}</button>
      </div>
      {onRemove && <button type="button" className="title-page-btn watch-remove" disabled={busy} onClick={() => run(onRemove)}>Remove from diary</button>}
    </form>
  );
}

// Changes my diary and says how it went. True when it's saved.
async function updateDiary(ctx, work, said) {
  try {
    await work();
    ctx.toast(said);
    return true;
  } catch (e) {
    console.error(e);
    ctx.toast("Couldn’t update your diary. Check your connection and try again.");
    return false;
  }
}

// Takes a watch out. The past week's list then doesn't offer it again.
async function takeOut(ctx, watchId, titleId, isTV) {
  await ctx.social.deleteWatch(ctx.uid, watchId);
  if (!isTV) ctx.leaveOut(titleId);
}

// On a title's page: when I watched it, and a way to add another.
export function TitleDiary({ ctx, movie, isTV }) {
  const [watches, setWatches] = useState(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(null);
  const [again, setAgain] = useState(0);
  const signedIn = !!(ctx.social && ctx.uid);
  useEffect(() => {
    if (!signedIn || !movie) return;
    let on = true;
    setFailed(false);
    ctx.social.watchesOfTitle(ctx.uid, movie.id, isTV).then(w => { if (on) setWatches(sortDiary(w)); },
      e => { console.error("Diary couldn't load:", e); if (on) setFailed(true); });
    return () => { on = false; };
  }, [ctx.uid, movie && movie.id, isTV, again]);
  // A change made here, or in the diary itself while this waits behind it.
  useEffect(() => (signedIn && movie ? ctx.social.onDiary(change => setWatches(w => w && watchesOf(change(w), movie.id, isTV))) : undefined),
    [ctx.social, signedIn, movie && movie.id, isTV]);
  if (!signedIn || !movie) return null;
  async function act(work, said) {
    const saved = await updateDiary(ctx, work, said);
    if (saved) setEditing(null);
    return saved;
  }
  const list = watches || [];
  // A watch taken out in the diary itself takes its open form with it.
  const form = editing === "new" || (editing && list.some(w => w._id === editing._id)) ? editing : null;
  return (
    <section className="diary" aria-label="Diary">
      <div className="diary-head">
        <h3 className="reviews-title">Diary</h3>
        {watches && !form && <button className="title-page-btn" onClick={() => setEditing("new")}>Log a watch</button>}
      </div>
      {form === "new" && <WatchForm rewatch={seenBefore(list, movie.id, isTV)} onCancel={() => setEditing(null)}
        onSave={w => act(() => ctx.social.logWatch(ctx.uid, { movie, isTV, ...w }), "Added to your diary")} />}
      {failed ? <Failed what="your diary" onRetry={() => setAgain(a => a + 1)} /> : !watches && <Loading />}
      {watches && !list.length && form !== "new" && <p className="diary-empty">Keep track of when you watched it.</p>}
      {list.map(w => form && form._id === w._id
        ? <WatchForm key={[w._id, w.day, w.rewatch].join()} entry={w} onCancel={() => setEditing(null)}
            onSave={c => act(() => ctx.social.changeWatch(ctx.uid, w._id, c), "Diary updated")}
            onRemove={() => act(() => takeOut(ctx, w._id, movie.id, isTV), "Taken out of your diary")} />
        : <div key={w._id} className="diary-watch">
            <span>Watched {shownDay(w.day)}{w.rewatch ? <span className="review-rank"> · Rewatch</span> : null}</span>
            {!form && <button className="diary-edit" onClick={() => setEditing(w)}>Change</button>}
          </div>)}
    </section>
  );
}

// After ranking: the watch just added, to change or take out, or a new one. `note` is what
// app.jsx keeps about that ranking.
export function DiaryWindow({ ctx, note, onClose }) {
  const { movie, isTV, entry } = note;
  const [watches, setWatches] = useState(entry ? [entry] : null); // whether it was seen before takes the diary to know
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (entry) return;
    let on = true;
    setFailed(false);
    ctx.social.watchesOfTitle(ctx.uid, movie.id, isTV).then(w => { if (on) setWatches(sortDiary(w)); },
      e => { console.error("Diary couldn't load:", e); if (on) setFailed(true); });
    return () => { on = false; };
  }, [attempt]);
  async function act(work, said) {
    setSaving(true);
    const saved = await updateDiary(ctx, work, said);
    setSaving(false);
    if (saved) onClose();
    return saved;
  }
  return (
    <Dialog label={`${movie.title} in your diary`} onClose={saving ? null : onClose}>
      <h3>{movie.title}</h3>
      {failed ? <Failed what="your diary" onRetry={() => setAttempt(n => n + 1)} /> : !watches ? <Loading />
        : entry ? <WatchForm entry={entry} onCancel={onClose}
            onSave={c => act(() => ctx.social.changeWatch(ctx.uid, entry._id, c), "Diary updated")}
            onRemove={() => act(() => takeOut(ctx, entry._id, movie.id, isTV), "Taken out of your diary")} />
        : <>
            {watches.length > 0 && <p className="diary-note">In your diary already: {shownDay(watches[0].day)}{watches.length > 1 ? ` and ${watches.length - 1} more` : ""}.</p>}
            <WatchForm rewatch={seenBefore(watches, movie.id, isTV)} onCancel={onClose}
              onSave={w => act(() => ctx.social.logWatch(ctx.uid, { movie, isTV, ...w }), "Added to your diary")} />
          </>}
    </Dialog>
  );
}

// The day weeks start on here, from 0 for Sunday.
function firstWeekday() {
  try {
    const locale = new Intl.Locale(navigator.language), info = locale.getWeekInfo ? locale.getWeekInfo() : locale.weekInfo;
    if (info) return info.firstDay % 7;
    return ["US", "CA", "MX", "BR", "JP", "KR", "TW", "HK", "IN", "IL", "PH", "ZA"].includes(locale.maximize().region) ? 0 : 1;
  } catch { return 0; }
}
const monthName = (month, style = "long") => new Date(month + "-01T12:00:00").toLocaleDateString(undefined, { calendar: "gregory", ...(style === "long" ? { month: "long", year: "numeric" } : { month: style }) });

// A month of posters. Pressing a day shows only what was watched on it.
function DiaryCalendar({ month, entries, day, onDay }) {
  const [first] = useState(firstWeekday);
  const byDay = new Map();
  entries.forEach(e => byDay.set(e.day, [...(byDay.get(e.day) || []), e]));
  const today = dayOf(new Date());
  // January 7, 2024 was a Sunday.
  const names = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 7 + first + i));
  return (
    <table className="diary-calendar" aria-label={monthName(month)}>
      <thead><tr>{names.map(d => <th key={d.getDay()} scope="col" abbr={d.toLocaleDateString(undefined, { weekday: "long" })}>{d.toLocaleDateString(undefined, { weekday: "short" })}</th>)}</tr></thead>
      <tbody>{monthWeeks(month, first).map((week, i) => (
        <tr key={i}>{week.map((d, j) => {
          const watched = d && byDay.get(d), number = d && Number(d.slice(8));
          const poster = watched && watched.find(e => e.poster);
          return (
            <td key={j} className={d === today ? "today" : ""}>
              {watched ? (
                <button className="diary-day" aria-pressed={day === d} onClick={() => onDay(day === d ? null : d)}
                  aria-label={`${shownDay(d)}: ${watched.map(e => e.title).join(", ")}`}>
                  {poster && <img loading="lazy" src={"https://image.tmdb.org/t/p/w92" + poster.poster} alt="" />}
                  <span className="diary-day-number">{number}</span>
                  {watched.length > 1 && <span className="diary-day-more">{watched.length}</span>}
                </button>
              ) : d && <span className="diary-day empty"><span className="diary-day-number">{number}</span></span>}
            </td>
          );
        })}</tr>
      ))}</tbody>
    </table>
  );
}

// Movies ranked in the past week that aren't in the diary, each with the day it was probably
// ranked. Each is added or left out by hand. The daily copies are only fetched when asked for.
function RankedLately({ ctx, help, entries }) {
  const [copies, setCopies] = useState(null);
  const [state, setState] = useState("closed"); // "loading", "failed", "open"
  const [days, setDays] = useState({}); // changed here
  const [busy, setBusy] = useState(null);
  const heading = useRef(null);
  const today = dayOf(new Date());
  // The button just pressed is gone: first the one that opened this, then each row's.
  const gone = state === "closed" ? null : entries.length + help.leftOut.length;
  useEffect(() => { if (gone !== null && heading.current) heading.current.focus({ preventScroll: true }); }, [gone]);
  async function open() {
    setState("loading");
    try {
      setCopies(await help.copies());
      setState("open");
    } catch (e) {
      console.error("Copies couldn't load:", e);
      setState("failed");
    }
  }
  if (state === "closed") return <button className="title-page-btn diary-lately-open" onClick={open}>Add movies you ranked this past week</button>;
  const found = copies ? rankedLately({ ranked: help.ranked.map(m => m.id), copies, entries, leftOut: help.leftOut, today }) : [];
  async function add(movie, day) {
    setBusy(movie.id);
    await updateDiary(ctx, () => ctx.social.logWatch(ctx.uid, { movie, isTV: false, day, rewatch: false }), "Added to your diary");
    setBusy(null);
  }
  return (
    <section className="diary-lately" aria-label="Ranked this past week">
      <h2 ref={heading} tabIndex={-1} className="diary-month">Ranked this past week</h2>
      {state === "loading" ? <Loading /> : state === "failed" ? <Failed what="your recent rankings" onRetry={open} />
        : !found.length ? <p className="diary-empty">Nothing more from the past week to add.</p>
        : <p className="diary-note">The days are our best guess. Change any that are off.</p>}
      {found.map(({ id, day: guess }) => {
        const movie = help.ranked.find(m => m.id === id), day = days[id] ?? guess;
        return (
          <div key={id} className="diary-lately-row">
            {movie.poster ? <img loading="lazy" src={"https://image.tmdb.org/t/p/w92" + movie.poster} alt="" className="activity-poster" /> : <span className="activity-poster diary-noposter" />}
            <div className="diary-lately-what">
              <strong>{movie.title}</strong>
              <input className="auth-input" type="date" aria-label={`Day you watched ${movie.title}`} value={day} min="1888-01-01" max={today} onChange={e => setDays({ ...days, [id]: e.target.value })} />
              <span className="diary-lately-btns">
                <button className="title-page-btn primary" disabled={busy !== null || !validDay(day, today)} aria-label={`Add ${movie.title}`} onClick={() => add(movie, day)}>Add</button>
                <button className="title-page-btn" disabled={busy !== null} aria-label={`Leave out ${movie.title}`} onClick={() => help.leaveOut(id)}>Leave out</button>
              </span>
            </div>
          </div>
        );
      })}
    </section>
  );
}

// Everything someone has logged: a calendar for each month, and each year in full. In my
// own, each watch can be changed or taken out. `onReady` hears once it's on screen; `help`
// comes with my own page.
export function DiaryList({ ctx, uid, help, onMovieClick, onReady }) {
  const [entries, setEntries] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false); // its window stays until it's known how that went
  const [byYear, setByYear] = useState(false);
  const [chosen, setChosen] = useState(null); // the month looked at, once it's been changed
  const [day, setDay] = useState(null); // the one day of it shown
  const isMe = uid === ctx.uid;
  const list = useRef(null), heading = useRef(null);
  const backTo = useRef(null); // the watch whose button gets the focus once its window has closed
  useEffect(() => {
    if (!ctx.social) return;
    let on = true;
    setEntries(null);
    setFailed(false);
    ctx.social.diary(uid, ctx.uid).then(e => { if (on) setEntries(e); }, e => { console.error("Diary couldn't load:", e); if (on) setFailed(true); });
    return () => { on = false; };
  }, [uid, ctx.uid, attempt]);
  useEffect(() => (isMe && ctx.social ? ctx.social.onDiary(change => setEntries(e => e && change(e))) : undefined), [ctx.social, isMe]);
  useEffect(() => { if (entries && onReady) onReady(); }, [!!entries]);
  // A watch moved to another month has left the screen, and the button that opened the
  // window with it.
  useEffect(() => {
    if (editing || !backTo.current) return;
    const button = list.current && [...list.current.querySelectorAll(".diary-edit")].find(b => b.dataset.watch === backTo.current);
    backTo.current = null;
    if (button) button.focus(); else if (heading.current) heading.current.focus();
  }, [editing]);
  // What was watched that day is below the calendar, out of sight on a phone.
  useEffect(() => {
    const row = day && list.current && list.current.querySelector(".diary-item");
    if (row) row.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [day]);
  // `next` is the watch to go on from.
  async function act(work, said, next) {
    setSaving(true);
    const saved = await updateDiary(ctx, work, said);
    setSaving(false);
    if (saved) {
      backTo.current = next;
      setEditing(null);
    }
    return saved;
  }
  if (failed) return <Failed what="the diary" onRetry={() => setAttempt(n => n + 1)} />;
  if (!entries) return <Loading />;
  const today = dayOf(new Date()), thisMonth = today.slice(0, 7), months = diaryMonths(entries);
  // Mine opens on this month; someone else's on the last one with something in it.
  const month = chosen || (isMe || !months.length ? thisMonth : months[0].month), year = month.slice(0, 4);
  const years = diaryYears(entries, today), firstMonth = months.length ? months[months.length - 1].month : thisMonth;
  const inMonth = (months.find(m => m.month === month) || { entries: [] }).entries;
  const dayShown = day && inMonth.some(e => e.day === day) ? day : null; // it may have just been emptied
  const show = m => { setChosen(m); setDay(null); };
  const shown = byYear ? months.filter(m => m.month.startsWith(year + "-"))
    : inMonth.length ? [{ month, entries: dayShown ? inMonth.filter(e => e.day === dayShown) : inMonth }] : [];
  // The one below it, or above the last.
  function besides(id) {
    const all = shown.flatMap(m => m.entries), at = all.findIndex(e => e._id === id), next = all[at + 1] || all[at - 1];
    return next ? next._id : "none";
  }
  const before = years.find(y => y < year), after = years.filter(y => y > year).pop(); // one with nothing in it isn't listed
  const earlier = byYear ? before && (() => show(before + "-12")) : month > firstMonth && (() => show(monthAfter(month, -1)));
  const later = byYear ? after && (() => show(after === today.slice(0, 4) ? thisMonth : after + "-12")) : month < thisMonth && (() => show(monthAfter(month, 1)));
  const what = byYear ? "year" : "month";
  return (
    <div className="diary-list" ref={list}>
      {isMe && !entries.length && <p className="diary-empty">Nothing logged yet. Rank a new movie, or log a watch from any title’s page.</p>}
      <div className="diary-nav">
        <div className="diary-views">
          {[[false, "Month"], [true, "Year"]].map(([is, name]) => <button key={name} className={`profile-subtab ${byYear === is ? "active" : ""}`} aria-pressed={byYear === is} onClick={() => { setByYear(is); setDay(null); }}>{name}</button>)}
        </div>
        <div className="diary-when">
          <button className="diary-step" disabled={!earlier} aria-label={`Earlier ${what}`} onClick={earlier || undefined}>&#x2039;</button>
          <h2 ref={heading} tabIndex={-1} aria-live="polite">{byYear ? year : monthName(month)}</h2>
          <button className="diary-step" disabled={!later} aria-label={`Later ${what}`} onClick={later || undefined}>&#x203a;</button>
        </div>
      </div>
      {byYear ? <>
        <p className="diary-totals">{totalsLine(yearTotals(entries, year))}</p>
        <div className="diary-year">
          {Array.from({ length: 12 }, (_, i) => monthAfter(year + "-01", i)).map(m => {
            const count = (shown.find(s => s.month === m) || { entries: [] }).entries.length;
            return (
              <button key={m} disabled={!count} aria-label={`${monthName(m)}: ${count}`} onClick={() => { show(m); setByYear(false); heading.current.focus(); }}>
                <span>{monthName(m, "short")}</span><strong>{count || "–"}</strong>
              </button>
            );
          })}
        </div>
      </> : <DiaryCalendar month={month} entries={inMonth} day={dayShown} onDay={setDay} />}
      {isMe && help && <RankedLately ctx={ctx} help={help} entries={entries} />}
      {entries.length > 0 && !shown.length && <p className="diary-empty">Nothing logged in {byYear ? year : monthName(month)}.</p>}
      {!isMe && !entries.length && <p className="diary-empty">Nothing logged yet.</p>}
      {shown.map(m => ({ ...m, name: dayShown ? shownDay(dayShown) : monthName(m.month) })).map(m => (
        <section key={m.month} aria-label={m.name}>
          <h3 className="diary-month">{m.name}{dayShown && <button className="diary-edit" onClick={() => { setDay(null); heading.current.focus(); }}>Show the whole month</button>}</h3>
          {m.entries.map(e => {
            const date = new Date(e.day + "T12:00:00");
            const movie = { id: e.titleId, title: e.title, year: e.year, poster: e.poster };
            const watched = `${e.title}, watched ${shownDay(e.day)}${e.rewatch ? ", rewatch" : ""}`;
            return (
              <div key={e._id} className="diary-item">
              <button className="diary-row" aria-label={watched} onClick={() => onMovieClick(movie, !!e.isTV)}>
                <span className="diary-date"><strong>{date.getDate()}</strong><small>{date.toLocaleDateString(undefined, { weekday: "short" })}</small></span>
                {e.poster ? <img loading="lazy" src={"https://image.tmdb.org/t/p/w92" + e.poster} alt="" className="activity-poster" /> : <span className="activity-poster diary-noposter" />}
                <span className="diary-title"><strong>{e.title}</strong><small>{watchFacts(e)}</small></span>
              </button>
              {isMe && <button className="diary-edit" data-watch={e._id} aria-label={`Change ${watched}`} onClick={() => setEditing(e)}>Change</button>}
              </div>
            );
          })}
        </section>
      ))}
      {isMe && help && (
        <label className="diary-fills">
          <input type="checkbox" checked={help.fills} onChange={e => help.setFills(e.target.checked)} />
          <span><strong>Add new movies when I rank them</strong><small>For the day you rank them, in this browser. From the third in a day, you’re asked instead. Anyone who can see your lists can see your diary.</small></span>
        </label>
      )}
      {editing && (
        <Dialog label={editing.title} onClose={saving ? null : () => setEditing(null)}>
          <h3>{editing.title}</h3>
          <WatchForm entry={editing} onCancel={() => setEditing(null)}
            onSave={c => act(() => ctx.social.changeWatch(uid, editing._id, c), "Diary updated", editing._id)}
            onRemove={() => act(() => takeOut(ctx, editing._id, editing.titleId, editing.isTV), "Taken out of your diary", besides(editing._id))} />
        </Dialog>
      )}
    </div>
  );
}

// My whole diary, on a page of its own. It takes no username, unlike a profile.
export function MyDiary({ ctx, help, onBack, onMovieClick, onReady }) {
  const heading = useRef(null);
  useEffect(() => {
    heading.current.focus({ preventScroll: true }); // the button that led here is gone
    const previous = document.title;
    document.title = "My Diary · Movirank";
    return () => { document.title = previous; };
  }, []);
  return (
    <main>
      <div className="diary-page-head">
        <h1 ref={heading} tabIndex={-1} data-focus-home>My Diary</h1>
        <button className="profile-back" onClick={onBack}>&#x2190; Back</button>
      </div>
      {ctx.uid ? <DiaryList key={ctx.uid} ctx={ctx} uid={ctx.uid} help={help} onMovieClick={onMovieClick} onReady={onReady} /> : <Loading />}
    </main>
  );
}

// ─── Feed tab ───────────────────────────────────────────────
// A heart to like the post, and how many have: tapping the number lists them. On
// my own posts only the number, since nobody likes their own.
function Likes({ ev, likers, ctx, onToggle, onShow }) {
  const mine = ev.uid === ctx.uid;
  const liked = likers.includes(ctx.uid);
  const n = likers.length;
  return (
    <div className={"like-group" + (mine ? " mine" : "")} onClick={e => e.stopPropagation()}>
      {!mine && <button className={"like-btn" + (liked ? " liked" : "")} aria-pressed={liked} aria-label="Like"
        title={liked ? "Unlike" : "Like"} onClick={() => onToggle(ev, liked)}>{liked ? "♥" : "♡"}</button>}
      {n > 0 && <button className="like-count" aria-label={`${n} ${n === 1 ? "like" : "likes"}. See who liked it.`} onClick={() => onShow(ev)}>{mine && "♥ "}{n}</button>}
    </div>
  );
}

function FeedPost({ ev, person, ctx, onMovieClick, timeAgo, likes }) {
  const label = ev.isTV ? "TV show" : "movie";
  const who = (person && person.displayName) || ev.displayName || "Someone";
  const name = <strong>{who}</strong>;
  const ending = n => (n % 100 >= 11 && n % 100 <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");
  const text = ev.type === "ranked" && ev.movie ? <>{name} ranked <strong>{ev.movie.title}</strong> at #{ev.rank}{ev.isTV ? " (TV)" : ""}</>
    : ev.type === "top10" ? <>{name}’s top 10 {ev.isTV ? "TV shows" : "movies"} changed</>
    : ev.type === "milestone" ? <>🎉 {name} ranked their {ev.count}{ending(ev.count)} {label}</>
    : ev.type === "joined" ? <>{name} joined Movirank</>
    : ev.type === "review" && ev.movie ? <>{name} reviewed <strong>{ev.movie.title}</strong>{ev.isTV ? " (TV)" : ""}{Number.isInteger(ev.rank) ? <span className="review-rank"> · ranks it #{ev.rank}</span> : null}</> : null;
  if (!text) return null;
  const aboutTitle = (ev.type === "ranked" || ev.type === "review") && ev.movie;
  const open = aboutTitle ? () => onMovieClick(ev.movie, !!ev.isTV) : () => ctx.onViewProfile(ev.uid);
  return (
    <div className="activity-item clickable" role="button" tabIndex={0} onClick={open} onKeyDown={e => { if (e.key === "Enter" && e.target === e.currentTarget) open(); }}>
      <button className="feed-avatar" aria-label={`See ${who}’s profile`} onClick={e => { e.stopPropagation(); ctx.onViewProfile(ev.uid); }}><Avatar person={person || ev} size={34} /></button>
      <div className="activity-text">{text}{ev.type === "review" && <ReviewText review={ev} mine={ev.uid === ctx.uid} />}</div>
      {aboutTitle && ev.movie.poster && <img loading="lazy" src={"https://image.tmdb.org/t/p/w92" + ev.movie.poster} alt="" className="activity-poster" />}
      <div className="activity-time">{timeAgo(ev.timestamp)}</div>
      {likes ? <Likes ev={ev} ctx={ctx} {...likes} /> : <div className="like-group" />}
    </div>
  );
}

function Feed({ ctx, onMovieClick, timeAgo, onFind, onLoaded }) {
  const { social, uid, connections } = ctx;
  const uids = useMemo(() => [...connections.following.keys(), uid].sort(), [connections.following, uid]);
  const key = uids.join();
  const [posts, setPosts] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [people, setPeople] = useState(new Map());
  const [shown, setShown] = useState(20);
  const [likes, setLikes] = useState(new Map()); // post id -> [{ liker, at }]
  const [showing, setShowing] = useState(null); // the post whose likers are listed
  useEffect(() => {
    if (!connections.ready) return;
    let on = true;
    setFailed(false);
    social.feed(uids, 60, uid).then(async p => {
      const cards = await social.getCards([...new Set(p.map(e => e.uid))]);
      if (on) { setPeople(cards); setPosts(p); }
    }).catch(e => { console.error("Feed couldn't load:", e); if (on) setFailed(true); }).finally(() => { if (on && onLoaded) onLoaded(); });
    return () => { on = false; };
  }, [key, connections.ready, attempt]);
  // Likes for the posts on screen, as more are shown.
  useEffect(() => {
    if (!posts) return;
    const want = posts.slice(0, shown).map(p => p._id).filter(id => !likes.has(id));
    if (!want.length) return;
    let on = true;
    social.likes(want).then(got => { if (on) setLikes(m => new Map([...m, ...got])); });
    return () => { on = false; };
  }, [posts, shown]);
  const sending = useRef(new Set());
  async function toggle(ev, liked) {
    if (ctx.needUsername() || sending.current.has(ev._id)) return;
    sending.current.add(ev._id);
    const before = likes.get(ev._id) || [];
    const after = liked ? before.filter(l => l.liker !== uid) : [...before, { liker: uid, at: Date.now() }];
    setLikes(m => new Map(m).set(ev._id, after));
    try {
      await (liked ? social.unlike(uid, ev) : social.like(uid, ev));
    } catch (e) {
      console.error(e);
      setLikes(m => new Map(m).set(ev._id, before));
      ctx.toast(liked ? "Couldn’t take the like back. Check your connection and try again." : "Couldn’t like that. Check your connection and try again.");
    }
    sending.current.delete(ev._id);
  }
  if (failed) return <Failed what="your feed" onRetry={() => setAttempt(n => n + 1)} />;
  if (!posts) return <Loading />;
  // Someone just unfollowed goes at once; the rest of the posts follow.
  const list = posts.filter(p => p.uid === uid || connections.following.has(p.uid));
  const others = list.filter(p => p.uid !== uid);
  const likersOf = ev => visibleLikers(likes.get(ev._id) || [], connections.blocked);
  return (
    <>
      {connections.following.size === 0 && <Empty><p>Follow people to see what they’re ranking.</p><button className="import-btn import-btn-primary" onClick={onFind}>Find people</button></Empty>}
      {connections.following.size > 0 && others.length === 0 && <Empty><p>Nothing yet from the people you follow.</p></Empty>}
      <div className="activity-feed">
        {list.slice(0, shown).map(ev => <FeedPost key={ev._id} ev={ev} person={people.get(ev.uid)} ctx={ctx} onMovieClick={onMovieClick} timeAgo={timeAgo}
          likes={likes.has(ev._id) ? { likers: likersOf(ev), onToggle: toggle, onShow: setShowing } : null} />)}
        {list.length > shown && <button className="activity-more" onClick={() => setShown(s => s + 20)}>Show more</button>}
      </div>
      {showing && <PeopleModal title="Liked by" uids={likersOf(showing)} ctx={ctx} onClose={() => setShowing(null)} />}
    </>
  );
}

// Likes on my posts and new followers, newest first, and how much of it is new since
// Activity was last opened on this device. Kept by the App, for the Feed tab's count.
export function useActivity(ctx, on) {
  const uid = on ? ctx.uid : null;
  const [found, setFound] = useState(null); // { uid, likes }
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!uid) return;
    let on = true;
    ctx.social.likesOnMine(uid).then(likes => { if (on) { setFound({ uid, likes }); setFailed(false); } }, e => { console.error("Activity couldn't load:", e); if (on) setFailed(true); });
    return () => { on = false; };
  }, [uid, attempt]);
  const likes = found && found.uid === uid ? found.likes : null;
  const items = useMemo(() => activityItems(likes || [], ctx.connections.followers, uid, ctx.connections.blocked),
    [likes, ctx.connections.followers, ctx.connections.blocked, uid]);

  // `before` is the look before this one: what came after it is marked new until
  // Activity is opened again.
  const key = uid ? "movi-activity-seen-" + uid : null;
  const [seen, setSeen] = useState({ at: Infinity, before: Infinity });
  useEffect(() => {
    if (!key) return setSeen({ at: Infinity, before: Infinity });
    let at = 0;
    try { at = Number(localStorage.getItem(key)) || 0; } catch { /* private window */ }
    // A first visit has nothing new.
    if (!at) { at = Date.now(); try { localStorage.setItem(key, String(at)); } catch { /* private window */ } }
    setSeen({ at, before: at });
  }, [key]);
  const reload = useCallback(() => { setFailed(false); setAttempt(n => n + 1); }, []);
  function look() {
    // Up to the newest too, in case the server's clock runs ahead of this one.
    const now = Math.max(Date.now(), ...items.map(i => i.at));
    try { localStorage.setItem(key, String(now)); } catch { /* private window */ }
    setSeen(s => ({ at: now, before: s.at }));
    reload();
  }
  const ready = likes !== null && ctx.connections.ready;
  return { items, ready, failed, reload, look, since: seen.before,
    fresh: ready ? unseen(items, seen.at) : 0, freshLikes: ready ? unseen(items.filter(i => i.kind === "like"), seen.at) : 0 };
}

function Activity({ ctx, activity, onMovieClick, timeAgo }) {
  const { since } = activity;
  const { people, failed, retry } = usePeople(ctx, activity.ready ? [...new Set(activity.items.map(i => i.uid))] : null);
  if (activity.failed || failed) return <Failed what="your activity" onRetry={() => { activity.reload(); retry(); }} />;
  if (!activity.ready || !people) return <Loading />;
  const named = new Map(people.map(p => [p.uid, p]));
  const items = activity.items.filter(i => named.has(i.uid));
  if (!items.length) return <Empty><p>When people like your posts or follow you, you’ll see it here.</p></Empty>;
  return (
    <div className="activity-feed">
      {items.map(i => {
        const person = named.get(i.uid);
        const post = i.post;
        const aboutTitle = i.kind === "like" && (post.type === "ranked" || post.type === "review") && post.movie;
        const open = aboutTitle ? () => onMovieClick(post.movie, !!post.isTV) : () => ctx.onViewProfile(i.uid);
        return (
          <div key={i.kind + i.uid + (post ? post._id : "")} className={"activity-item clickable" + (i.at > since ? " unseen" : "")} role="button" tabIndex={0} onClick={open}
            onKeyDown={e => { if (e.key === "Enter" && e.target === e.currentTarget) open(); }}>
            <button className="feed-avatar" aria-label={`See ${person.displayName}’s profile`} onClick={e => { e.stopPropagation(); ctx.onViewProfile(i.uid); }}><Avatar person={person} size={34} /></button>
            <div className="activity-text">{i.kind === "like" ? <><strong>{person.displayName}</strong> liked {likedWhat(post)}</> : <><strong>{person.displayName}</strong> started following you</>}</div>
            {aboutTitle && post.movie.poster && <img loading="lazy" src={"https://image.tmdb.org/t/p/w92" + post.movie.poster} alt="" className="activity-poster" />}
            {i.kind === "follow" && <FollowButton person={person} ctx={ctx} small />}
            <div className="activity-time">{timeAgo(i.at)}</div>
          </div>
        );
      })}
    </div>
  );
}

function Requests({ ctx }) {
  const { requests } = ctx.connections;
  const uids = [...requests].sort((a, b) => b[1] - a[1]).map(([u]) => u);
  const { people, failed, retry } = usePeople(ctx, uids);
  const [busy, setBusy] = useState(false);
  if (!uids.length) return null;
  async function answer(e, work) {
    e.stopPropagation();
    setBusy(true);
    await work();
    setBusy(false);
  }
  return (
    <div className="social-card">
      <div className="community-section-label">Follow requests</div>
      {failed ? <Failed what="these people" onRetry={retry} /> : !people ? <Loading /> : people.filter(p => requests.has(p.uid)).map(p => <PersonRow key={p.uid} person={p} ctx={ctx} actions={<div className="person-actions">
        <button className="follow-btn small primary" aria-label={`Approve ${p.displayName}`} disabled={busy} onClick={e => answer(e, () => ctx.act.approve(p))}>Approve</button>
        <button className="follow-btn small" aria-label={`Decline ${p.displayName}`} disabled={busy} onClick={e => answer(e, () => ctx.act.removeFollower(p, true))}>Decline</button>
      </div>} />)}
    </div>
  );
}

// People who followed since this device last looked.
// Dismissing someone takes them off this list only; they still follow you.
function NewFollowers({ ctx, since, dismissed, onDismiss }) {
  const uids = [...ctx.connections.followers].filter(([u, at]) => at > since && !(dismissed[u] >= at)).sort((a, b) => b[1] - a[1]).map(([u]) => u).slice(0, 5);
  const { people, failed, retry } = usePeople(ctx, uids);
  if (!uids.length || (!people && !failed)) return null;
  const shown = failed ? [] : people.filter(p => uids.includes(p.uid));
  if (!shown.length && !failed) return null;
  return (
    <div className="social-card">
      <div className="community-section-label">New followers</div>
      {failed && <Failed what="these people" onRetry={retry} />}
      {shown.map(p => <PersonRow key={p.uid} person={p} ctx={ctx} actions={<div className="person-actions">
        <FollowButton person={p} ctx={ctx} small />
        <button className="dismiss-btn" aria-label={`Dismiss ${p.displayName}. They still follow you.`} title="Dismiss"
          onClick={e => { e.stopPropagation(); onDismiss(p.uid); }}>&times;</button>
      </div>} />)}
    </div>
  );
}

// Everyone who follows you, newest first: follow them back, or remove them.
function Followers({ ctx, onFind }) {
  const { connections, act } = ctx;
  const uids = [...connections.followers].sort((a, b) => b[1] - a[1]).map(([u]) => u);
  const { people, failed, retry } = usePeople(ctx, connections.ready ? uids : null);
  if (failed) return <Failed what="your followers" onRetry={retry} />;
  if (!connections.ready || (uids.length && !people)) return <Loading />;
  if (!uids.length) return <Empty><p>No followers yet. Invite friends to follow you.</p><button className="import-btn import-btn-primary" onClick={onFind}>Find people</button></Empty>;
  return (
    <div className="social-card">
      {people.filter(p => connections.followers.has(p.uid)).map(p => <PersonRow key={p.uid} person={p} ctx={ctx} actions={<div className="person-actions">
        <FollowButton person={p} ctx={ctx} small />
        <button className="follow-btn small" aria-label={`Remove ${p.displayName}`} onClick={e => {
          e.stopPropagation();
          if (confirmRemove(p)) act.removeFollower(p);
        }}>Remove</button>
      </div>} />)}
    </div>
  );
}

// The lists last compared with mine, so that coming back to this tab doesn't download
// them all again: { key, at, profiles }. Anyone followed, unfollowed or blocked since
// changes the key.
let keptProfiles = null;

function Following({ ctx, myMovies, myTv, watchlistCounts, me, tools, onFind }) {
  const { social, connections } = ctx;
  const uids = useMemo(() => [...connections.following.keys()], [connections.following]);
  const { people, failed, retry } = usePeople(ctx, connections.ready ? uids : null);
  const [profiles, setProfiles] = useState(null);
  const key = uids.join();
  useEffect(() => {
    const mine = ctx.uid + ":" + key, asked = uids.slice(0, 50);
    if (keptProfiles && keptProfiles.key === mine && Date.now() - keptProfiles.at < 5 * 60 * 1000) return setProfiles(keptProfiles.profiles);
    let on = true;
    social.visibleProfiles(asked).then(p => {
      // Not if anyone's is missing, so the next visit asks again.
      if (p.length === asked.length) keptProfiles = { key: mine, at: Date.now(), profiles: p };
      if (on) setProfiles(p);
    },
      // Only the match percentages and awards are missing.
      e => { console.error("Rankings couldn't load:", e); });
    return () => { on = false; };
  }, [key]);
  const extra = useMemo(() => {
    if (!profiles || !people) return null;
    // Without anyone unfollowed or blocked since these loaded.
    const theirs = profiles.filter(p => connections.following.has(p.uid));
    const named = new Map(people.map(p => [p.uid, p]));
    const all = [...theirs.map(p => ({ ...p, displayName: named.has(p.uid) ? named.get(p.uid).displayName : p.displayName })),
      { uid: ctx.uid, ...me, movies: myMovies, tvShows: myTv, movieCount: myMovies.length, tvShowCount: myTv.length, ...watchlistCounts }];
    return {
      trophies: tools.computeTrophies(all), badges: tools.computePersonalBadges(all),
      scores: new Map(theirs.map(p => [p.uid, tools.computeCompatibility(myMovies, myTv, p.movies || [], p.tvShows || [])])),
    };
  }, [profiles, people, connections.following, myMovies, myTv]);
  if (failed) return <Failed what="the people you follow" onRetry={retry} />;
  if (!connections.ready || !people) return <Loading />;
  const shown = people.filter(p => connections.following.has(p.uid));
  if (!shown.length) return <Empty><p>You aren’t following anyone yet.</p><button className="import-btn import-btn-primary" onClick={onFind}>Find people</button></Empty>;
  const score = p => (extra && extra.scores.get(p.uid) != null ? extra.scores.get(p.uid) : null);
  const sorted = [...shown].sort((a, b) => (score(b) ?? -1) - (score(a) ?? -1) || byName(a, b));
  return (
    <>
      {extra && <tools.TrophyShelf title="Awards among the people you follow" trophies={extra.trophies} uid={ctx.uid} onViewProfile={ctx.onViewProfile} />}
      <div className="person-list">{sorted.map(p => <PersonRow key={p.uid} person={p} ctx={ctx} score={score(p)} badge={extra && extra.badges.get(p.uid)} />)}</div>
    </>
  );
}

// Who to suggest following, from four places, each person once and in this
// order. Loaded once while the Feed tab is open, so following someone doesn't
// reshuffle the lists. They take a few dozen queries, so they wait for `start`
// (once the posts are in, or Find is open), and are kept for a few minutes.
const SUGGESTED = ["back", "friends", "alike", "taste", "fresh"];
let keptSuggestions = null; // { uid, at, found }
function useSuggestions(ctx, library, start) {
  const { social, uid, connections } = ctx;
  const [found, setFound] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!connections.ready || !start || found) return;
    setFailed(false);
    const kept = keptSuggestions;
    if (kept && kept.uid === uid && Date.now() - kept.at < 5 * 60 * 1000) {
      // Not anyone followed since.
      const known = s => connections.following.has(s.uid) || connections.requested.has(s.uid);
      setFound(Object.fromEntries(SUGGESTED.map(kind => [kind, kept.found[kind].filter(s => !known(s))])));
      return;
    }
    let on = true;
    let problem = null;
    const safe = (promise, what) => promise.catch(e => { console.error(`${what} suggestions couldn't load:`, e); problem = e; return []; });
    Promise.all([
      social.suggestFollowBack(uid, connections).slice(0, 30),
      safe(social.suggestFriends(uid, connections), "Friends of friends"),
      safe(social.suggestAlike(uid, connections), "Similar follows"),
      safe(social.suggestTaste(uid, library, connections), "Similar taste"),
      safe(social.suggestNew(uid, connections), "New account"),
    ]).then(async lists => {
      if (problem && !lists.flat().length) throw problem;
      const cards = await social.getCards([...new Set(lists.flat().flatMap(s => [s.uid, ...(s.via || [])]))]);
      const seen = new Set();
      const out = {};
      SUGGESTED.forEach((kind, i) => {
        out[kind] = lists[i].filter(s => cards.get(s.uid) && !seen.has(s.uid) && seen.add(s.uid)).map(s => ({
          ...s, kind, person: cards.get(s.uid), names: (s.via || []).map(v => cards.get(v) && cards.get(v).displayName).filter(Boolean),
        }));
      });
      keptSuggestions = { uid, at: Date.now(), found: out };
      if (on) setFound(out);
    }).catch(e => { console.error("Suggestions couldn't load:", e); if (on) setFailed(true); });
    return () => { on = false; };
  }, [connections.ready, start, attempt]);
  return { found, failed, retry: () => setAttempt(n => n + 1) };
}

// A few suggestions at the top of the Feed. ✕ stops suggesting someone, here and in Find.
function SuggestedForYou({ ctx, suggestions, shows, onHide, onSeeAll }) {
  if (!suggestions) return null;
  const list = SUGGESTED.flatMap(kind => suggestions[kind]).filter(shows).slice(0, 3);
  if (!list.length) return null;
  return (
    <div className="social-card">
      <div className="community-section-label">Suggested for you</div>
      {list.map(s => <PersonRow key={s.uid} person={s.person} ctx={ctx} note={suggestionNote(s)} actions={<div className="person-actions">
        <FollowButton person={s.person} ctx={ctx} small />
        <button className="dismiss-btn" aria-label={`Stop suggesting ${s.person.displayName}`} title="Don’t suggest"
          onClick={e => { e.stopPropagation(); onHide(s.uid); }}>&times;</button>
      </div>} />)}
      <button className="activity-more" onClick={onSeeAll}>See more people</button>
    </div>
  );
}

const SUGGESTION_LABELS = { back: "Follows you", friends: "Friends of friends", alike: "Follows the same people", taste: "Similar taste", fresh: "New on Movirank" };

function FindPeople({ ctx, suggestions, suggestionsFailed, onRetrySuggestions, shows, onInvite }) {
  const { social, uid, connections } = ctx;
  const [text, setText] = useState("");
  const [found, setFound] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setFailed(false);
    if (text.trim().length < 2) return setFound(null);
    let on = true;
    const t = setTimeout(() => social.search(text).then(r => { if (on) setFound(r); }, e => { console.error("Search failed:", e); if (on) setFailed(true); }), 300);
    return () => { on = false; clearTimeout(t); };
  }, [text, attempt]);
  const visible = p => p.uid !== uid && !connections.blocked.has(p.uid);
  const sections = suggestions && SUGGESTED.map(kind => [kind, suggestions[kind].filter(shows)]).filter(([, list]) => list.length);
  return (
    <>
      <div className="find-row">
        <input className="auth-input" type="search" placeholder="Name or @username" aria-label="Search for people" value={text} onChange={e => setText(e.target.value)} />
        <button className="follow-btn primary" onClick={onInvite}>Invite</button>
      </div>
      {failed ? <Empty><p>Couldn’t search. Check your connection and try again.</p><button className="import-btn import-btn-secondary" onClick={() => setAttempt(n => n + 1)}>Try again</button></Empty>
        : found ? (found.filter(visible).length
        ? <div className="person-list">{found.filter(visible).map(p => <PersonRow key={p.uid} person={p} ctx={ctx} />)}</div>
        : <Empty><p>No one found. Check the spelling, or invite them.</p></Empty>) : <>
        {suggestionsFailed ? <Failed what="suggestions" onRetry={onRetrySuggestions} /> : !sections ? <Loading /> : sections.length ? sections.map(([kind, list]) => <React.Fragment key={kind}>
          <div className="community-section-label">{SUGGESTION_LABELS[kind]}</div>
          <div className="person-list">{list.map(s => <PersonRow key={s.uid} person={s.person} ctx={ctx} note={kind === "back" ? null : suggestionNote(s)} />)}</div>
        </React.Fragment>) : <Empty><p>No suggestions yet. Search for friends, or invite them.</p></Empty>}
      </>}
    </>
  );
}

export function FeedTab({ ctx, user, account, library, tools, activity, onMovieClick, onInvite, onSignIn, onPickUsername, seenAt, dismissed, onDismissFollower, onSeeFollowers, adminPanel }) {
  const [view, setView] = useState("feed");
  const [feedLoaded, setFeedLoaded] = useState(false);
  const { found: suggestions, failed: suggestionsFailed, retry: retrySuggestions } = useSuggestions(ctx, library, feedLoaded || view !== "feed");
  useEffect(() => { if (ctx.uid) activity.reload(); }, []);
  // Suggestions hidden with ✕, kept on this device.
  const hiddenKey = ctx.uid ? "movi-hidden-suggestions-" + ctx.uid : null;
  const [hidden, setHidden] = useState(() => new Set());
  useEffect(() => {
    let stored = [];
    try { stored = JSON.parse(hiddenKey && localStorage.getItem(hiddenKey)) || []; } catch { /* unreadable: none */ }
    setHidden(new Set(stored));
  }, [hiddenKey]);
  function hide(uid) {
    const next = new Set([...hidden, uid].slice(-500));
    setHidden(next);
    try { localStorage.setItem(hiddenKey, JSON.stringify([...next])); } catch { /* private window */ }
  }
  // Someone dismissed from "New followers" isn't suggested to follow back either.
  const shows = s => s.uid !== ctx.uid && !ctx.connections.blocked.has(s.uid) && !hidden.has(s.uid)
    && !(s.kind === "back" && dismissed[s.uid] >= ctx.connections.followers.get(s.uid));
  // New followers are listed on their own just above, so not suggested twice.
  const inFeed = s => shows(s) && !(s.kind === "back" && ctx.connections.followers.get(s.uid) > seenAt);
  // Looking at the Followers list counts as seeing everyone on it.
  const open = id => {
    setView(id);
    if (id === "followers") onSeeFollowers();
    if (id === "activity") activity.look();
  };
  if (!user) return <div className="community-section"><Empty><p>Sign in to follow friends and see what they’re ranking.</p><button className="import-btn import-btn-primary" onClick={() => onSignIn("Sign in to follow friends and see what they’re ranking.")}>Sign in</button></Empty></div>;
  if (account.failed) return <div className="community-section"><Failed what="your feed" onRetry={account.retry} /></div>;
  if (account.card === undefined) return <div className="community-section"><Loading /></div>;
  if (account.card === null) return <div className="community-section"><Empty><p>Pick a username so friends can find and follow you.</p><button className="import-btn import-btn-primary" onClick={onPickUsername}>Pick a username</button></Empty></div>;
  const n = ctx.connections;
  const fresh = view !== "activity" ? activity.fresh : 0;
  const tabs = [["feed", "Feed"], ["activity", <>Activity{fresh > 0 && <span className="tab-count" aria-label={`, ${fresh} new`}>{fresh}</span>}</>], ["following", `Following${n.ready ? ` (${n.following.size})` : ""}`], ["followers", `Followers${n.ready ? ` (${n.followers.size})` : ""}`], ["find", "Find people"]];
  return (
    <div className="community-section">
      <div className="profile-subtabs" role="tablist">{tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={view === id} className={"profile-subtab" + (view === id ? " active" : "")} onClick={() => open(id)}>{label}</button>)}</div>
      {view === "feed" && <><Requests ctx={ctx} /><NewFollowers ctx={ctx} since={seenAt} dismissed={dismissed} onDismiss={onDismissFollower} /><SuggestedForYou ctx={ctx} suggestions={suggestions} shows={inFeed} onHide={hide} onSeeAll={() => setView("find")} /><Feed ctx={ctx} onMovieClick={onMovieClick} timeAgo={tools.timeAgo} onFind={() => setView("find")} onLoaded={() => setFeedLoaded(true)} /></>}
      {view === "activity" && <Activity ctx={ctx} activity={activity} onMovieClick={onMovieClick} timeAgo={tools.timeAgo} />}
      {view === "following" && <Following ctx={ctx} myMovies={library.movies} myTv={library.tvShows} watchlistCounts={{ watchlistCount: library.watchlist.length, tvWatchlistCount: library.tvWatchlist.length }} me={account.card} tools={tools} onFind={() => setView("find")} />}
      {view === "followers" && <Followers ctx={ctx} onFind={() => setView("find")} />}
      {view === "find" && <FindPeople ctx={ctx} suggestions={suggestions} suggestionsFailed={suggestionsFailed} onRetrySuggestions={retrySuggestions} shows={shows} onInvite={onInvite} />}
      {adminPanel}
    </div>
  );
}

// ─── Admin ──────────────────────────────────────────────────
// One report. A review's report shows the review, which can be deleted with its
// likes. Opening the row opens the reported person's profile.
const REASON_TEXT = { ...Object.fromEntries(REASONS), review: "What a review says" };
const reportedAt = r => (r.createdAt && r.createdAt.toMillis ? r.createdAt.toMillis() : 0);
function ReportRow({ report, person, db, ctx, timeAgo, onDone }) {
  // undefined while loading, null once gone.
  const [review, setReview] = useState(report.post ? undefined : null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!report.post) return;
    db.collection("activity").doc(report.post).get({ source: "server" })
      .then(d => setReview(d.exists ? { _id: d.id, ...d.data() } : null), e => { console.error(e); setFailed(true); });
  }, [report.post]);
  async function remove(e) {
    e.stopPropagation();
    if (!window.confirm(`Delete ${review.displayName || "this person"}’s review of ${review.movie && review.movie.title}? Its likes go with it.`)) return;
    setBusy(true);
    try { await ctx.social.deleteReview(review); setReview(null); }
    catch (err) { console.error(err); window.alert("Couldn’t delete the review. Check your connection and try again."); }
    setBusy(false);
  }
  const done = e => { e.stopPropagation(); db.collection("reports").doc(report.id).delete().then(onDone, err => { console.error(err); window.alert("Couldn’t close the report. Check your connection and try again."); }); };
  return (
    <div className="person-row report-row" role="button" tabIndex={0} onClick={() => ctx.onViewProfile(report.reported)}
      onKeyDown={e => { if (e.key === "Enter" && e.target === e.currentTarget) ctx.onViewProfile(report.reported); }}>
      <div className="person-info">
        <div className="person-name">{person ? person.displayName : "Someone without a card"}{person && person.username && <span className="person-username"> @{person.username}</span>}</div>
        <div className="person-username">{REASON_TEXT[report.reason] || report.reason}{reportedAt(report) ? " · " + timeAgo(report.createdAt) : ""}</div>
        <div className="person-username">{report.details || "No details"}</div>
        {report.post && (failed ? <div className="person-username">Couldn’t load the review.</div> : review === undefined ? <div className="person-username">Loading the review…</div>
          : review === null ? <div className="person-username">The review is gone.</div>
          : <div className="report-review">
              <div className="person-username">Review of {review.movie && review.movie.title}{review.spoilers ? " · marked as spoilers" : ""}</div>
              <p className="review-text">{review.text}</p>
            </div>)}
      </div>
      <div className="report-actions">
        {review && <button className="follow-btn small" disabled={busy} onClick={remove}>Delete review</button>}
        <button className="follow-btn small" onClick={done}>Done</button>
      </div>
    </div>
  );
}

export function AdminPanel({ db, ctx, timeAgo, loadProfiles, removePerson }) {
  const [open, setOpen] = useState(false);
  const [reports, setReports] = useState(null);
  const [profiles, setProfiles] = useState(null);
  const [failed, setFailed] = useState({ reports: false, profiles: false });
  const [attempt, setAttempt] = useState(0);
  const [removing, setRemoving] = useState(null);
  useEffect(() => {
    if (!open) return;
    setFailed({ reports: false, profiles: false });
    const fail = what => e => { console.error(e); setFailed(f => ({ ...f, [what]: true })); };
    const cardsOf = uids => ctx.social.getCards([...new Set(uids)]).catch(() => new Map());
    db.collection("reports").get({ source: "server" }).then(async s => {
      const list = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => reportedAt(b) - reportedAt(a));
      const cards = await cardsOf(list.map(r => r.reported));
      setReports(list.map(r => ({ ...r, person: cards.get(r.reported) })));
    }).catch(fail("reports"));
    loadProfiles().then(async list => {
      // Profiles don't hold usernames; the public cards do.
      const cards = await cardsOf(list.map(p => p.uid));
      setProfiles(list.map(p => ({ ...p, username: cards.get(p.uid) ? cards.get(p.uid).username : null })));
    }).catch(fail("profiles"));
  }, [open, attempt]);
  const retry = () => setAttempt(n => n + 1);
  async function remove(p) {
    const name = p.displayName || "this person", phrase = deletionPhrase(p.username);
    // For looking them up in Firebase: a prompt's own text can't always be selected.
    const copied = navigator.clipboard ? await navigator.clipboard.writeText(p.uid).then(() => true, () => false) : false;
    const typed = window.prompt(`Remove ${name} from Movirank? Their lists, reviews, posts, likes, follows and username go for good. Rankings saved on their own devices stay there.\n\nTo keep them from coming back, disable their sign-in first: in Firebase, under Authentication, user ID ${p.uid}${copied ? " (copied)" : ""}\n\nThen type ${phrase} to confirm.`);
    if (typed === null) return;
    if (!confirmsDeletion(typed, p.username)) return window.alert(`That isn’t ${phrase}. Nothing was removed.`);
    setRemoving(p.uid);
    try {
      await removePerson(p.uid);
      setProfiles(list => list.filter(x => x.uid !== p.uid));
      window.alert(`${name} has been removed.`);
    } catch (e) {
      console.error(e);
      window.alert(`Couldn’t finish removing ${name}. Check your connection and press Remove again.`);
    } finally { setRemoving(null); }
  }
  const person = p => ({ uid: p.uid, displayName: p.displayName || "Anonymous", username: p.username, photoURL: p.photoURL, isPrivate: p.isPrivate });
  return (
    <div className="social-card">
      <button className="activity-more" aria-expanded={open} onClick={() => setOpen(o => !o)}>Admin</button>
      {open && <>
        <div className="community-section-label">Reports</div>
        {failed.reports ? <Failed what="reports" onRetry={retry} /> : !reports ? <Loading /> : reports.length === 0 ? <p className="person-username">None.</p> : reports.map(r => (
          <ReportRow key={r.id} report={r} person={r.person} db={db} ctx={ctx} timeAgo={timeAgo} onDone={() => setReports(list => list.filter(x => x.id !== r.id))} />))}
        <div className="community-section-label">Everyone</div>
        {failed.profiles ? <Failed what="profiles" onRetry={retry} /> : !profiles ? <Loading /> : profiles.map(p => <PersonRow key={p.uid} person={person(p)} ctx={ctx} actions={
          p.uid === ctx.uid ? <span /> : <button className="follow-btn small" disabled={removing !== null} onClick={e => { e.stopPropagation(); remove(p); }}>{removing === p.uid ? "Removing…" : "Remove"}</button>} />)}
      </>}
    </div>
  );
}
