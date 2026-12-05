// Feed, following, finding people, and account settings.
import { cleanUsername, displayNameProblem, suggestUsernames, usernameProblem } from "./core/people.mjs";
import { confirmsDeletion, deletionPhrase } from "./core/deletion.mjs";
import { accountProof } from "./core/joining.mjs";
import { qr } from "./core/qr.mjs";
import { activityItems, likedWhat, unseen, visibleLikers } from "./core/likes.mjs";
import { REVIEW_LIMIT, cleanReview, hasSlur, reviewLength, reviewProblem, titleReviews } from "./core/reviews.mjs";
import { dayOf, diaryMonths, seenBefore, sortDiary, validDay } from "./core/diary.mjs";

const { useState, useEffect, useRef, useMemo, useCallback } = React;

const EMPTY = { following: new Map(), requested: new Map(), followers: new Map(), requests: new Map(), blocked: new Set(), ready: false };
const SITE = "https://movirank.com";
export const profileLink = card => SITE + "/u/" + card.username;

// My card and connections, kept current. `card` is undefined while loading and
// null when this account hasn't picked a username.
export function useSocial(social, user) {
  const uid = user ? user.uid : null;
  const [card, setCard] = useState(undefined);
  const [connections, setConnections] = useState(EMPTY);
  const [failed, setFailed] = useState(false);

  const reloadCard = useCallback(async () => {
    if (!social || !uid) return null;
    const got = (await social.getCards([uid], { fresh: true })).get(uid) || null;
    setCard(got);
    return got;
  }, [social, uid]);

  useEffect(() => {
    setCard(undefined);
    setConnections(EMPTY);
    setFailed(false);
    if (!social || !uid) return;
    let on = true;
    const fail = e => { console.error("Following couldn't load:", e); if (on) setFailed(true); };
    social.getCards([uid], { fresh: true }).then(m => { if (on) setCard(m.get(uid) || null); }, fail);
    const stop = social.watchConnections(uid, c => { if (on) setConnections(c); }, fail);
    return () => { on = false; stop(); };
  }, [social, uid]);

  return { uid, card, setCard, reloadCard, connections, failed };
}

export function Avatar({ person, size = 40 }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size };
  return person && person.photoURL && !failed
    ? <img src={person.photoURL} alt="" className="person-avatar" style={style} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : <div className="person-avatar person-avatar-ph" style={{ ...style, fontSize: size * 0.42 }}>{((person && person.displayName) || "?")[0]}</div>;
}

function Modal({ title, onClose, children, closeLabel = "Close" }) {
  const box = useRef(null);
  useEffect(() => {
    const before = document.activeElement;
    if (box.current) box.current.focus();
    const key = e => { if (e.key === "Escape" && onClose) onClose(); };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); if (before && before.focus) before.focus(); };
  }, []);
  return (
    <div className="import-overlay" onClick={onClose}>
      <div className="import-modal social-modal" ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <h3>{title}</h3>
        {children}
        {onClose && <div className="import-btns"><button className="import-btn import-btn-secondary" onClick={onClose}>{closeLabel}</button></div>}
      </div>
    </div>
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
    if (!uid) return onSignIn();
    if (needUsername()) return;
    if (state === "following" && person.isPrivate && !window.confirm(`Unfollow ${person.displayName}? You'd need to ask again to see their rankings.`)) return;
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
        <div className="person-name">{person.displayName}{person.isPrivate && <span title="Private account"> 🔒</span>}</div>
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
  return `How alike ${name ? `your rankings and ${name}'s` : "your rankings"} are. It looks at the movies and shows you've both ranked: mostly whether you put them in similar places, and partly how many you have in common.`;
}

// A match %, explained on hover, and in a card on a click or tap.
function MatchChip({ score, name, className, tipSide, children }) {
  const [open, setOpen] = useState(false);
  const close = e => { e.stopPropagation(); setOpen(false); };
  const text = matchExplanation(name);
  return <>
    <button type="button" className={className + " has-tip"} aria-label={`${score}% match. ${text}`}
      onClick={e => { e.stopPropagation(); setOpen(true); }} onKeyDown={e => e.stopPropagation()}>
      {children}
      <span className={"personal-badge-tip" + (tipSide === "right" ? " tip-right" : "")} role="tooltip">{text}</span>
    </button>
    {open && (
      <div className="badge-modal-backdrop" onClick={close}>
        <div className="badge-modal" role="dialog" aria-modal="true" aria-label={`${score}% match`} onClick={e => e.stopPropagation()}>
          <button className="badge-modal-close" aria-label="Close" onClick={close}>&times;</button>
          <div className="badge-modal-emoji">{score}%</div>
          <div className="badge-modal-label">Match{name ? ` with ${name}` : ""}</div>
          <div className="badge-modal-tooltip">{text}</div>
          <div className="badge-modal-who" style={{ marginTop: 12, marginBottom: 0 }}>100% would be the same titles in the same order.</div>
          <button className="badge-modal-action" onClick={close} autoFocus>Got it</button>
        </div>
      </div>
    )}
  </>;
}

// An award, explained on hover, and in a card on a click or tap (phones have no hover).
// `name` is whose it is; null for your own.
function BadgeChip({ badge, name }) {
  const [open, setOpen] = useState(false);
  const close = e => { e.stopPropagation(); setOpen(false); };
  return <>
    <button type="button" className="personal-badge" aria-label={`${badge.label}: ${badge.tooltip}`}
      onClick={e => { e.stopPropagation(); setOpen(true); }} onKeyDown={e => e.stopPropagation()}>
      <span className="personal-badge-emoji" aria-hidden="true">{badge.emoji}</span><span className="personal-badge-label">{badge.label}</span>
      <span className="personal-badge-tip" role="tooltip">{badge.tooltip}</span>
    </button>
    {open && (
      <div className="badge-modal-backdrop" onClick={close}>
        <div className="badge-modal" role="dialog" aria-modal="true" aria-label={badge.label} onClick={e => e.stopPropagation()}>
          <button className="badge-modal-close" aria-label="Close" onClick={close}>&times;</button>
          <div className="badge-modal-emoji" aria-hidden="true">{badge.emoji}</div>
          <div className="badge-modal-label">{badge.label}</div>
          <div className="badge-modal-who">{name ? `${name}'s award` : "Your award"} among the people you follow</div>
          <div className="badge-modal-tooltip">{badge.tooltip}</div>
          <button className="badge-modal-action" onClick={close} autoFocus>Got it</button>
        </div>
      </div>
    )}
  </>;
}

function usePeople(ctx, uids) {
  const key = uids ? uids.join() : null;
  const [people, setPeople] = useState(null);
  useEffect(() => {
    if (key === null) return;
    let on = true;
    ctx.social.getCards(uids).then(m => { if (on) setPeople(uids.map(u => m.get(u)).filter(Boolean)); }, e => { console.error(e); if (on) setPeople([]); });
    return () => { on = false; };
  }, [key]);
  return people;
}

const Loading = () => <div className="social-loading"><div className="spinner"></div></div>;
const Empty = ({ children }) => <div className="community-empty">{children}</div>;

export function PeopleModal({ title, uids, ctx, onClose, empty }) {
  const people = usePeople(ctx, uids);
  return (
    <Modal title={title} onClose={onClose}>
      {uids === null ? <p>These are visible to approved followers only.</p>
        : !people ? <Loading />
        : people.length === 0 ? <p>{empty || "Nobody yet."}</p>
        : <div className="person-list">{people.map(p => <PersonRow key={p.uid} person={p} ctx={{ ...ctx, onViewProfile: u => { onClose(); ctx.onViewProfile(u); } }} />)}</div>}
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
      () => { if (on) set({ text: "Couldn't check. Try again in a moment.", ok: false }); }), 400);
    return () => { on = false; clearTimeout(t); };
  }, [value, current]);
  return (
    <label className="social-field">
      <span>Username</span>
      <div className="username-input"><span>@</span><input className="auth-input" value={value} maxLength={20} autoCapitalize="none" autoCorrect="off" spellCheck={false}
        onChange={e => onChange(cleanUsername(e.target.value))} aria-describedby="username-state" /></div>
      <small id="username-state" role="status" className={state.ok ? "ok" : ""}>{state.text || "3 to 20 letters, numbers or underscores."}</small>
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
      const { card, created } = await social.claimUsername(user, name, { displayName: shown, library, isPrivate: hidden });
      onDone(card, choice, created);
    } catch (e) {
      console.error("Couldn't claim the username:", e);
      setError(e.code === "taken" ? "Someone just took that username. Try another." : "Couldn't save. Check your connection and try again.");
      setBusy(false);
    }
  }
  return (
    <Modal title="Pick your username" onClose={onLater} closeLabel="Later">
      <p>{reason || "It's how friends find and follow you. You can change it later."}</p>
      <UsernameField value={name} onChange={setName} social={social} uid={user.uid} onState={setOk} />
      <label className="social-field"><span>Name</span><input className="auth-input" value={shown} maxLength={50} onChange={e => setShown(e.target.value)} /></label>
      <fieldset className="social-choice">
        <legend>Who can see your rankings?</legend>
        <label><input type="radio" name="privacy" checked={!hidden} onChange={() => setChoice(false)} /><span><b>Everyone</b><small>Anyone can follow you and see your lists and activity.</small></span></label>
        <label><input type="radio" name="privacy" checked={hidden} onChange={() => setChoice(true)} /><span><b>Followers you approve</b><small>Your name and photo are visible; your lists and activity aren't.</small></span></label>
      </fieldset>
      {error && <div className="auth-error" role="alert">{error}</div>}
      <button className="import-btn import-btn-primary social-wide" disabled={!ok || busy} onClick={save}>{busy ? "Saving…" : "Continue"}</button>
    </Modal>
  );
}

// ─── Account settings ───────────────────────────────────────
export function AccountModal({ ctx, user, card, isPrivate, onTogglePrivate, onInvite, onBackups, onDelete, onAddMethod, onClose, onToast, onCard }) {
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
      setError(e.code === "taken" ? "That username is taken." : "Couldn't save. Check your connection and try again.");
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
      <button className="import-btn import-btn-primary social-wide" disabled={!changed || !ok || busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
      <label className="social-switch">
        <span><b>Private account</b><small>{isPrivate ? "Only followers you approve see your lists and activity." : "Anyone can follow you and see your lists and activity."}</small></span>
        <input type="checkbox" role="switch" checked={isPrivate} onChange={onTogglePrivate} />
      </label>
      <div className="social-links">
        <button onClick={onInvite}>Invite friends</button>
        {!methods.includes("apple.com") && <button onClick={() => add("apple")}>Add Sign in with Apple</button>}
        {!methods.includes("google.com") && <button onClick={() => add("google")}>Add Google sign-in</button>}
        <button onClick={() => setView("blocked")}>Blocked people{ctx.connections.blocked.size ? ` (${ctx.connections.blocked.size})` : ""}</button>
        <button onClick={onBackups}>Backups</button>
        <button className="social-danger" onClick={onDelete}>Delete account</button>
      </div>
    </Modal>
  );
}

function BlockedModal({ ctx, onClose }) {
  const people = usePeople(ctx, [...ctx.connections.blocked]);
  return (
    <Modal title="Blocked people" onClose={onClose} closeLabel="Back">
      <p>They can't follow you or see your rankings while signed in, and aren't told.</p>
      {!people ? <Loading /> : people.length === 0 ? <p>You haven't blocked anyone.</p>
        : <div className="person-list">{people.map(p => <PersonRow key={p.uid} person={p} ctx={{ ...ctx, onViewProfile: () => {} }} />)}</div>}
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
  const message = `Follow me on Movirank, where I rank the movies and shows I've seen: ${link}`;
  return (
    <Modal title="Invite friends" onClose={onClose}>
      <p>They'll see your profile with a Follow button.</p>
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
        <button className="import-btn import-btn-secondary social-wide" onClick={onStartNew}>I'm new here</button>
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
    <Modal title="You're signed in" onClose={onClose} closeLabel="Not now">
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
      <p><b>This can't be undone.</b> It removes your {counts.ranked} ranked {counts.ranked === 1 ? "title" : "titles"}, your watchlists, backups, posts, reviews, likes, followers and who you follow{username ? <>, and frees <b>@{username}</b></> : null}. They go from this device too.</p>
      <p>Copies on your other devices stay there until you clear them, but can't be uploaded again.</p>
      <button className="import-btn import-btn-secondary social-wide" onClick={onSaveCopy} disabled={busy}>Save a copy of my rankings first</button>
      <form onSubmit={go}>
        <label className="social-field"><span>Type <b>{deletionPhrase(username)}</b> to confirm</span>
          <input className="auth-input" value={typed} onChange={e => setTyped(e.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} disabled={busy} /></label>
        {hasPassword
          ? <label className="social-field"><span>Your password</span><input className="auth-input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} disabled={busy} /></label>
          : <p><small>You'll be asked to sign in with {proof === "apple" ? "Apple" : "Google"} once more.</small></p>}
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
      onToast("Thanks. We'll take a look.");
      onClose();
    } catch (e) { console.error(e); onToast("Couldn't send the report. Try again."); setBusy(false); }
  }
  return (
    <Modal title={`Report ${person.displayName}`} onClose={onClose} closeLabel="Cancel">
      <fieldset className="social-choice"><legend>What's wrong?</legend>
        {reasons.map(([id, text]) => <label key={id}><input type="radio" name="reason" checked={reason === id} onChange={() => setReason(id)} /><span><b>{text}</b></span></label>)}
      </fieldset>
      <label className="social-field"><span>Anything else? (optional)</span><textarea className="auth-input" rows={3} maxLength={500} value={details} onChange={e => setDetails(e.target.value)} /></label>
      <button className="import-btn import-btn-primary social-wide" disabled={busy} onClick={send}>Send report</button>
    </Modal>
  );
}

// ─── Profile header ─────────────────────────────────────────
export function ProfileHeader({ person, ctx, score, onToast }) {
  const [lists, setLists] = useState({ followers: undefined, following: undefined });
  const [open, setOpen] = useState(null);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const { social, uid, connections, act } = ctx;
  const iFollow = connections.following.has(person.uid);
  useEffect(() => {
    let on = true;
    setLists({ followers: undefined, following: undefined });
    if (!uid) return;
    Promise.all([social.people(person.uid, "followee"), social.people(person.uid, "follower")])
      .then(([followers, following]) => { if (on) setLists({ followers, following }); }, e => { console.error(e); if (on) setLists({ followers: null, following: null }); });
    return () => { on = false; };
  }, [person.uid, uid, iFollow]);
  const count = list => (list === undefined ? "–" : list === null ? "🔒" : list.length >= 200 ? "200+" : list.length);
  const followsMe = connections.followers.has(person.uid);
  const blocked = connections.blocked.has(person.uid);
  return (
    <div className="profile-social">
      <div className="person-username">@{person.username}{followsMe && <span className="follows-you">Follows you</span>}</div>
      {uid && <div className="profile-counts">
        <button disabled={!lists.followers} onClick={() => setOpen("followers")}><b>{count(lists.followers)}</b> {lists.followers && lists.followers.length === 1 ? "follower" : "followers"}</button>
        <button disabled={!lists.following} onClick={() => setOpen("following")}><b>{count(lists.following)}</b> following</button>
        {score != null && <MatchChip score={score} name={person.displayName} className="profile-match"><b>{score}%</b> match</MatchChip>}
      </div>}
      <div className="profile-actions">
        <FollowButton person={person} ctx={ctx} />
        {uid && uid !== person.uid && <button className="follow-btn" aria-haspopup="menu" aria-expanded={menu} aria-label="More" onClick={() => setMenu(m => !m)}>•••</button>}
      </div>
      {menu && <div className="social-links profile-menu" role="menu">
        {followsMe && <button role="menuitem" onClick={() => { setMenu(false); act.removeFollower(person); }}>Remove follower</button>}
        <button role="menuitem" onClick={() => { setMenu(false); if (blocked) act.unblock(person); else if (window.confirm(`Block ${person.displayName}? You'll stop following each other, and they won't be told.`)) act.block(person); }}>{blocked ? "Unblock" : "Block"}</button>
        <button role="menuitem" onClick={() => { setMenu(false); setReporting(true); }}>Report</button>
      </div>}
      {open && <PeopleModal title={open === "followers" ? "Followers" : "Following"} uids={lists[open]} ctx={ctx} onClose={() => setOpen(null)} />}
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

function ReviewEditor({ review, onSave, onCancel }) {
  const [text, setText] = useState(review ? review.text : "");
  const [spoilers, setSpoilers] = useState(review ? !!review.spoilers : false);
  const [busy, setBusy] = useState(false);
  const n = reviewLength(text);
  const problem = reviewProblem(text);
  async function save() {
    if (problem) return;
    setBusy(true);
    if (!(await onSave(cleanReview(text), spoilers))) setBusy(false);
  }
  return (
    <div className="review-editor">
      <textarea className="auth-input" rows={4} autoFocus value={text} onChange={e => setText(e.target.value)}
        placeholder="What did you think?" aria-label="Your review" />
      <div className="review-editor-row">
        <label className="review-spoiler-check"><input type="checkbox" checked={spoilers} onChange={e => setSpoilers(e.target.checked)} /> Has spoilers</label>
        <span className={"review-count" + (n > REVIEW_LIMIT ? " over" : "")}>{n}/{REVIEW_LIMIT}</span>
      </div>
      {n > 0 && n <= REVIEW_LIMIT && problem && <p className="review-problem" role="alert">{problem}</p>}
      <div className="review-editor-row">
        <button className="title-page-btn" onClick={onCancel} disabled={busy}>Cancel</button>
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
  useEffect(() => {
    if (!ctx.social || !movie) return;
    let on = true;
    ctx.social.reviewsOf(movie.id, isTV, ctx.uid, following).then(r => { if (on) setReviews(r); });
    return () => { on = false; };
  }, [movie && movie.id, isTV, ctx.uid, following.join(), again]);
  useEffect(() => { if (startWriting) setWriting(true); }, [startWriting]);
  const shown = useMemo(() => titleReviews(reviews || [], ctx.uid, new Set(following), ctx.connections.blocked), [reviews, following, ctx.connections.blocked, ctx.uid]);
  const people = usePeople(ctx, reviews ? [...new Set(shown.map(r => r.uid))] : null);
  if (!ctx.social || !movie) return null;
  const mine = shown.find(r => r.uid === ctx.uid) || null;
  const canWrite = !!ctx.uid && myRank != null;
  const named = new Map((people || []).map(p => [p.uid, p]));
  const others = shown.filter(r => r.uid !== ctx.uid);
  if (reviews && !others.length && !mine && !canWrite) return null;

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
      ctx.toast("Couldn't save the review. Check your connection and try again.");
      return false;
    }
  }
  async function remove() {
    if (!window.confirm("Delete your review? Its likes go with it.")) return;
    try {
      await ctx.social.deleteReview(mine);
      setAgain(a => a + 1);
      ctx.toast("Review deleted");
    } catch (e) { console.error(e); ctx.toast("Couldn't delete the review. Try again."); }
  }
  const head = (r, person) => (
    <div className="review-head">
      <button className="feed-avatar" aria-label={`See ${person.displayName}'s profile`} onClick={() => ctx.onViewProfile(r.uid)}><Avatar person={person} size={28} /></button>
      <button className="review-name" onClick={() => ctx.onViewProfile(r.uid)}>{r.uid === ctx.uid ? "You" : person.displayName}</button>
      {Number.isInteger(r.rank) && <span className="review-rank">{r.uid === ctx.uid ? "rank" : "ranks"} it #{r.rank}</span>}
      <span className="activity-time">{timeAgo(r.at)}{r.editedAt ? " · edited" : ""}</span>
    </div>
  );
  return (
    <section className="reviews" aria-label="Reviews">
      <h3 className="reviews-title">Reviews{others.length + (mine ? 1 : 0) > 0 ? ` (${others.length + (mine ? 1 : 0)})` : ""}</h3>
      {writing && canWrite ? <ReviewEditor review={mine} onSave={save} onCancel={() => setWriting(false)} />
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
        ) : canWrite ? <button className="title-page-btn review-write" onClick={() => { if (!ctx.needUsername()) setWriting(true); }}>Write a review</button> : null}
      {!reviews ? <Loading /> : others.filter(r => named.has(r.uid)).map(r => (
        <div key={r._id} className="review">
          {head(r, named.get(r.uid))}
          <ReviewText review={r} />
          {ctx.uid && <div className="review-actions"><button onClick={() => setReporting(r)}>Report</button></div>}
        </div>
      ))}
      {reporting && named.get(reporting.uid) && <ReportModal person={named.get(reporting.uid)} post={reporting} ctx={ctx} onClose={() => setReporting(null)} onToast={ctx.toast} />}
    </section>
  );
}

// ─── Diary ──────────────────────────────────────────────────
// "Dec 5, 2026", from a stored day.
const shownDay = day => new Date(day + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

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
        {onRemove && <button type="button" className="title-page-btn" disabled={busy} onClick={() => run(onRemove)}>Remove</button>}
        <button type="button" className="title-page-btn" disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="submit" className="title-page-btn primary" disabled={busy || !ok}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </form>
  );
}

// On a title's page: when I watched it, and a way to add another.
export function TitleDiary({ ctx, movie, isTV, isRanked }) {
  const [watches, setWatches] = useState(null);
  const [editing, setEditing] = useState(null);
  const [again, setAgain] = useState(0);
  const signedIn = !!(ctx.social && ctx.uid);
  useEffect(() => {
    if (!signedIn || !movie) return;
    let on = true;
    ctx.social.watchesOfTitle(ctx.uid, movie.id, isTV).then(w => { if (on) setWatches(sortDiary(w)); },
      e => { console.error("Diary couldn't load:", e); if (on) setWatches([]); });
    return () => { on = false; };
  }, [ctx.uid, movie && movie.id, isTV, again]);
  if (!signedIn || !movie) return null;
  async function act(work, said) {
    try {
      await work();
      setEditing(null);
      setAgain(a => a + 1);
      ctx.toast(said);
      return true;
    } catch (e) {
      console.error(e);
      ctx.toast("Couldn't update your diary. Check your connection and try again.");
      return false;
    }
  }
  const list = watches || [];
  return (
    <section className="diary" aria-label="Diary">
      <div className="diary-head">
        <h3 className="reviews-title">Diary</h3>
        {editing === null && <button className="title-page-btn" onClick={() => setEditing("new")}>Log a watch</button>}
      </div>
      {editing === "new" && <WatchForm rewatch={seenBefore(list, movie.id, isTV, isRanked)} onCancel={() => setEditing(null)}
        onSave={w => act(() => ctx.social.logWatch(ctx.uid, { movie, isTV, ...w }), "Added to your diary")} />}
      {watches && !list.length && editing !== "new" && <p className="diary-empty">Keep track of when you watched it.</p>}
      {list.map(w => editing && editing._id === w._id
        ? <WatchForm key={w._id} entry={w} onCancel={() => setEditing(null)}
            onSave={c => act(() => ctx.social.changeWatch(ctx.uid, w._id, c), "Diary updated")}
            onRemove={() => act(() => ctx.social.deleteWatch(ctx.uid, w._id), "Taken out of your diary")} />
        : <div key={w._id} className="diary-watch">
            <span>Watched {shownDay(w.day)}{w.rewatch ? <span className="review-rank"> · Rewatch</span> : null}</span>
            {editing === null && <button className="diary-edit" onClick={() => setEditing(w)}>Change</button>}
          </div>)}
    </section>
  );
}

// Everything someone has logged, by month.
export function DiaryList({ ctx, uid, onMovieClick }) {
  const [entries, setEntries] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!ctx.social) return;
    let on = true;
    setEntries(null);
    setFailed(false);
    ctx.social.diary(uid).then(e => { if (on) setEntries(e); }, e => { console.error("Diary couldn't load:", e); if (on) setFailed(true); });
    return () => { on = false; };
  }, [uid]);
  if (failed) return <p className="diary-empty">Couldn't load the diary.</p>;
  if (!entries) return <Loading />;
  if (!entries.length) return <p className="diary-empty">{uid === ctx.uid ? "Nothing logged yet. Log a watch from any title's page." : "Nothing logged yet."}</p>;
  return (
    <div className="diary-list">
      {diaryMonths(entries).map(m => (
        <section key={m.month} aria-label={m.month}>
          <h3 className="diary-month">{new Date(m.month + "-01T12:00:00").toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h3>
          {m.entries.map(e => {
            const date = new Date(e.day + "T12:00:00");
            const movie = { id: e.titleId, title: e.title, year: e.year, poster: e.poster };
            return (
              <button key={e._id} className="diary-row" onClick={() => onMovieClick(movie, !!e.isTV)}>
                <span className="diary-date"><strong>{date.getDate()}</strong><small>{date.toLocaleDateString(undefined, { weekday: "short" })}</small></span>
                {e.poster ? <img src={"https://image.tmdb.org/t/p/w92" + e.poster} alt="" className="activity-poster" /> : <span className="activity-poster diary-noposter" />}
                <span className="diary-title"><strong>{e.title}</strong><small>{[e.year, e.isTV ? "TV" : "", e.rewatch ? "Rewatch" : ""].filter(Boolean).join(" · ")}</small></span>
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );
}

// ─── Feed tab ───────────────────────────────────────────────
// A heart to like the post, and how many have: tapping the number lists them. On
// my own posts only the number, since nobody likes their own.
function Likes({ ev, likers, ctx, onToggle, onShow }) {
  const mine = ev.uid === ctx.uid;
  const liked = likers.includes(ctx.uid);
  const n = likers.length;
  const who = ev.displayName || "this";
  return (
    <div className="like-group" onClick={e => e.stopPropagation()}>
      {!mine && <button className={"like-btn" + (liked ? " liked" : "")} aria-pressed={liked} aria-label={liked ? "Unlike" : "Like"}
        title={liked ? "Unlike" : "Like"} onClick={() => onToggle(ev, liked)}>{liked ? "♥" : "♡"}</button>}
      {n > 0 && <button className="like-count" aria-label={`${n} ${n === 1 ? "like" : "likes"}. See who liked it.`} onClick={() => onShow(ev)}>{mine && "♥ "}{n}</button>}
    </div>
  );
}

function FeedPost({ ev, person, ctx, onMovieClick, timeAgo, likes }) {
  const label = ev.isTV ? "TV show" : "movie";
  const name = <strong>{person ? person.displayName : ev.displayName}</strong>;
  const ending = n => (n % 100 >= 11 && n % 100 <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");
  const text = ev.type === "ranked" && ev.movie ? <>{name} ranked <strong>{ev.movie.title}</strong> at #{ev.rank}{ev.isTV ? " (TV)" : ""}</>
    : ev.type === "top10" ? <>{name}’s top 10 {ev.isTV ? "TV shows" : "movies"} changed</>
    : ev.type === "milestone" ? <>🎉 {name} ranked their {ev.count}{ending(ev.count)} {label}!</>
    : ev.type === "joined" ? <>{name} joined Movirank!</>
    : ev.type === "review" && ev.movie ? <>{name} reviewed <strong>{ev.movie.title}</strong>{ev.isTV ? " (TV)" : ""}{Number.isInteger(ev.rank) ? <span className="review-rank"> · ranks it #{ev.rank}</span> : null}</> : null;
  if (!text) return null;
  const aboutTitle = (ev.type === "ranked" || ev.type === "review") && ev.movie;
  const open = aboutTitle ? () => onMovieClick(ev.movie, !!ev.isTV) : () => ctx.onViewProfile(ev.uid);
  return (
    <div className="activity-item clickable" role="button" tabIndex={0} onClick={open} onKeyDown={e => { if (e.key === "Enter" && e.target === e.currentTarget) open(); }}>
      <button className="feed-avatar" aria-label={`See ${person ? person.displayName : ev.displayName}'s profile`} onClick={e => { e.stopPropagation(); ctx.onViewProfile(ev.uid); }}><Avatar person={person || ev} size={34} /></button>
      <div className="activity-text">{text}{ev.type === "review" && <ReviewText review={ev} mine={ev.uid === ctx.uid} />}</div>
      {aboutTitle && ev.movie.poster && <img src={"https://image.tmdb.org/t/p/w92" + ev.movie.poster} alt="" className="activity-poster" />}
      <div className="activity-time">{timeAgo(ev.timestamp)}</div>
      {likes && <Likes ev={{ ...ev, displayName: person ? person.displayName : ev.displayName }} ctx={ctx} {...likes} />}
    </div>
  );
}

function Feed({ ctx, onMovieClick, timeAgo, onFind, onLoaded }) {
  const { social, uid, connections } = ctx;
  const uids = useMemo(() => [...connections.following.keys(), uid].sort(), [connections.following, uid]);
  const key = uids.join();
  const [posts, setPosts] = useState(null);
  const [people, setPeople] = useState(new Map());
  const [shown, setShown] = useState(20);
  const [likes, setLikes] = useState(new Map()); // post id -> [{ liker, at }]
  const [showing, setShowing] = useState(null); // the post whose likers are listed
  useEffect(() => {
    if (!connections.ready) return;
    let on = true;
    social.feed(uids, 60).then(async p => {
      const cards = await social.getCards([...new Set(p.map(e => e.uid))]);
      if (on) { setPeople(cards); setPosts(p); }
    }).catch(e => { console.error("Feed couldn't load:", e); if (on) setPosts([]); }).finally(() => { if (on && onLoaded) onLoaded(); });
    return () => { on = false; };
  }, [key, connections.ready]);
  // Likes for the posts on screen, as more are shown.
  useEffect(() => {
    if (!posts) return;
    const want = posts.slice(0, shown).map(p => p._id).filter(id => !likes.has(id));
    if (!want.length) return;
    let on = true;
    social.likes(want).then(got => { if (on) setLikes(m => new Map([...m, ...got])); });
    return () => { on = false; };
  }, [posts, shown]);
  async function toggle(ev, liked) {
    if (ctx.needUsername()) return;
    const before = likes.get(ev._id) || [];
    const after = liked ? before.filter(l => l.liker !== uid) : [...before, { liker: uid, at: Date.now() }];
    setLikes(m => new Map(m).set(ev._id, after));
    try {
      await (liked ? social.unlike(uid, ev) : social.like(uid, ev));
    } catch (e) {
      console.error(e);
      setLikes(m => new Map(m).set(ev._id, before));
      ctx.toast(liked ? "Couldn't take the like back. Try again." : "Couldn't like that. Check your connection and try again.");
    }
  }
  if (!posts) return <Loading />;
  const others = posts.filter(p => p.uid !== uid);
  const likersOf = ev => visibleLikers(likes.get(ev._id) || [], connections.blocked);
  return (
    <>
      {connections.following.size === 0 && <Empty><p>Your feed shows what people you follow are ranking.</p><button className="import-btn import-btn-primary" onClick={onFind}>Find people</button></Empty>}
      {connections.following.size > 0 && others.length === 0 && <Empty><p>Nothing yet from the people you follow.</p></Empty>}
      <div className="activity-feed">
        {posts.slice(0, shown).map(ev => <FeedPost key={ev._id} ev={ev} person={people.get(ev.uid)} ctx={ctx} onMovieClick={onMovieClick} timeAgo={timeAgo}
          likes={likes.has(ev._id) ? { likers: likersOf(ev), onToggle: toggle, onShow: setShowing } : null} />)}
        {posts.length > shown && <button className="activity-more" onClick={() => setShown(s => s + 20)}>Show more</button>}
      </div>
      {showing && <PeopleModal title="Liked by" uids={likersOf(showing)} ctx={ctx} onClose={() => setShowing(null)} />}
    </>
  );
}

// Likes on my posts and new followers, newest first. Loaded when the Feed tab
// opens and again whenever Activity does.
function useActivity(ctx, active) {
  const [likes, setLikes] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!ctx.uid) return;
    let on = true;
    ctx.social.likesOnMine(ctx.uid).then(l => { if (on) { setLikes(l); setFailed(false); } }, e => { console.error("Activity couldn't load:", e); if (on) setFailed(true); });
    return () => { on = false; };
  }, [ctx.uid, active]);
  const items = useMemo(() => activityItems(likes || [], ctx.connections.followers, ctx.uid, ctx.connections.blocked),
    [likes, ctx.connections.followers, ctx.connections.blocked, ctx.uid]);
  return { items, ready: likes !== null && ctx.connections.ready, failed };
}

function Activity({ ctx, activity, since, onMovieClick, timeAgo }) {
  const people = usePeople(ctx, activity.ready ? [...new Set(activity.items.map(i => i.uid))] : null);
  if (activity.failed && !activity.ready) return <Empty><p>Activity couldn't load. Check your connection and try again.</p></Empty>;
  if (!activity.ready || !people) return <Loading />;
  const named = new Map(people.map(p => [p.uid, p]));
  const items = activity.items.filter(i => named.has(i.uid));
  if (!items.length) return <Empty><p>When people like your posts or follow you, you'll see it here.</p></Empty>;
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
            <button className="feed-avatar" aria-label={`See ${person.displayName}'s profile`} onClick={e => { e.stopPropagation(); ctx.onViewProfile(i.uid); }}><Avatar person={person} size={34} /></button>
            <div className="activity-text">{i.kind === "like" ? <><strong>{person.displayName}</strong> liked {likedWhat(post)}</> : <><strong>{person.displayName}</strong> started following you</>}</div>
            {aboutTitle && post.movie.poster && <img src={"https://image.tmdb.org/t/p/w92" + post.movie.poster} alt="" className="activity-poster" />}
            {i.kind === "follow" && <FollowButton person={person} ctx={ctx} small />}
            <div className="activity-time">{timeAgo(i.at)}</div>
          </div>
        );
      })}
    </div>
  );
}

function Requests({ ctx }) {
  const uids = [...ctx.connections.requests.keys()];
  const people = usePeople(ctx, uids);
  if (!uids.length) return null;
  return (
    <div className="social-card">
      <div className="community-section-label">Follow requests</div>
      {!people ? <Loading /> : people.map(p => <PersonRow key={p.uid} person={p} ctx={ctx} actions={<>
        <button className="follow-btn small primary" onClick={e => { e.stopPropagation(); ctx.act.approve(p); }}>Approve</button>
        <button className="follow-btn small" onClick={e => { e.stopPropagation(); ctx.act.removeFollower(p, true); }}>Decline</button>
      </>} />)}
    </div>
  );
}

// People who followed since this device last looked.
// Dismissing someone takes them off this list only; they still follow you.
function NewFollowers({ ctx, since, dismissed, onDismiss }) {
  const uids = [...ctx.connections.followers].filter(([u, at]) => at > since && !(dismissed[u] >= at)).sort((a, b) => b[1] - a[1]).map(([u]) => u).slice(0, 5);
  const people = usePeople(ctx, uids);
  if (!uids.length || !people || !people.length) return null;
  const shown = people.filter(p => uids.includes(p.uid));
  if (!shown.length) return null;
  return (
    <div className="social-card">
      <div className="community-section-label">New followers</div>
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
  const people = usePeople(ctx, connections.ready ? uids : null);
  if (!connections.ready || (uids.length && !people)) return <Loading />;
  if (!uids.length) return <Empty><p>No followers yet. Invite friends to follow you.</p><button className="import-btn import-btn-primary" onClick={onFind}>Find people</button></Empty>;
  return (
    <div className="social-card">
      {people.filter(p => connections.followers.has(p.uid)).map(p => <PersonRow key={p.uid} person={p} ctx={ctx} actions={<div className="person-actions">
        <FollowButton person={p} ctx={ctx} small />
        <button className="follow-btn small" onClick={e => {
          e.stopPropagation();
          if (window.confirm(`Remove ${p.displayName} from your followers? They won't be told, and can follow you again.`)) act.removeFollower(p);
        }}>Remove</button>
      </div>} />)}
    </div>
  );
}

function Following({ ctx, myMovies, myTv, me, tools, onFind }) {
  const { social, connections } = ctx;
  const uids = useMemo(() => [...connections.following.keys()], [connections.following]);
  const people = usePeople(ctx, connections.ready ? uids : null);
  const [profiles, setProfiles] = useState(null);
  const key = uids.join();
  useEffect(() => {
    let on = true;
    social.visibleProfiles(uids.slice(0, 50)).then(p => { if (on) setProfiles(p); });
    return () => { on = false; };
  }, [key]);
  const extra = useMemo(() => {
    if (!profiles || !people) return null;
    const named = new Map(people.map(p => [p.uid, p]));
    const all = [...profiles.map(p => ({ ...p, displayName: named.has(p.uid) ? named.get(p.uid).displayName : p.displayName })),
      { uid: ctx.uid, ...me, movies: myMovies, tvShows: myTv, movieCount: myMovies.length, tvShowCount: myTv.length }];
    return {
      trophies: tools.computeTrophies(all), badges: tools.computePersonalBadges(all),
      scores: new Map(profiles.map(p => [p.uid, tools.computeCompatibility(myMovies, myTv, p.movies || [], p.tvShows || [])])),
    };
  }, [profiles, people, myMovies, myTv]);
  if (!people) return <Loading />;
  if (!people.length) return <Empty><p>You aren't following anyone yet.</p><button className="import-btn import-btn-primary" onClick={onFind}>Find people</button></Empty>;
  const score = p => (extra && extra.scores.get(p.uid) != null ? extra.scores.get(p.uid) : null);
  const sorted = [...people].sort((a, b) => (score(b) ?? -1) - (score(a) ?? -1) || a.displayName.localeCompare(b.displayName));
  return (
    <>
      {extra && <tools.TrophyShelf title="Awards among people you follow" trophies={extra.trophies} onViewProfile={ctx.onViewProfile} />}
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
  useEffect(() => {
    if (!connections.ready || !start || found) return;
    const kept = keptSuggestions;
    if (kept && kept.uid === uid && Date.now() - kept.at < 5 * 60 * 1000) {
      // Not anyone followed since.
      const known = s => connections.following.has(s.uid) || connections.requested.has(s.uid);
      setFound(Object.fromEntries(SUGGESTED.map(kind => [kind, kept.found[kind].filter(s => !known(s))])));
      return;
    }
    let on = true;
    const safe = (promise, what) => promise.catch(e => { console.error(`${what} suggestions couldn't load:`, e); return []; });
    Promise.all([
      social.suggestFollowBack(uid, connections).slice(0, 30),
      safe(social.suggestFriends(uid, connections), "Friends of friends"),
      safe(social.suggestAlike(uid, connections), "Similar follows"),
      safe(social.suggestTaste(uid, library, connections), "Similar taste"),
      safe(social.suggestNew(uid, connections), "New account"),
    ]).then(async lists => {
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
    }).catch(e => { console.error("Suggestions couldn't load:", e); if (on) setFound(Object.fromEntries(SUGGESTED.map(kind => [kind, []]))); });
    return () => { on = false; };
  }, [connections.ready, start]);
  return found;
}

function suggestionNote(s) {
  const n = s.names;
  if (s.kind === "back") return "Follows you";
  if (s.kind === "fresh") {
    const day = t => new Date(t).setHours(0, 0, 0, 0);
    const days = Math.round((day(Date.now()) - day(s.joined)) / 86_400_000);
    return days < 1 ? "Joined today" : days === 1 ? "Joined yesterday" : `Joined ${days} days ago`;
  }
  if (s.kind === "taste") return `${s.shared} shared ${s.shared === 1 ? "favorite" : "favorites"}`;
  if (s.kind === "alike") return n.length === 2 ? `Follows ${n[0]} and ${n[1]} too` : `Follows ${n[0]} and ${n.length - 1} others you follow`;
  return n.length === 1 ? `Followed by ${n[0]}` : n.length === 2 ? `Followed by ${n[0]} and ${n[1]}` : `Followed by ${n[0]} and ${n.length - 1} others`;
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
        <button className="dismiss-btn" aria-label={`Stop suggesting ${s.person.displayName}`} title="Don't suggest"
          onClick={e => { e.stopPropagation(); onHide(s.uid); }}>&times;</button>
      </div>} />)}
      <button className="activity-more" onClick={onSeeAll}>See more people</button>
    </div>
  );
}

const SUGGESTION_LABELS = { back: "Follows you", friends: "Friends of friends", alike: "Follows the same people", taste: "Similar taste", fresh: "New on Movirank" };

function FindPeople({ ctx, suggestions, shows, onInvite }) {
  const { social, uid, connections } = ctx;
  const [text, setText] = useState("");
  const [found, setFound] = useState(null);
  useEffect(() => {
    if (text.trim().length < 2) return setFound(null);
    let on = true;
    const t = setTimeout(() => social.search(text).then(r => { if (on) setFound(r); }, e => { console.error(e); if (on) setFound([]); }), 300);
    return () => { on = false; clearTimeout(t); };
  }, [text]);
  const visible = p => p.uid !== uid && !connections.blocked.has(p.uid);
  const sections = suggestions && SUGGESTED.map(kind => [kind, suggestions[kind].filter(shows)]).filter(([, list]) => list.length);
  return (
    <>
      <div className="find-row">
        <input className="auth-input" type="search" placeholder="Search by name or @username" aria-label="Search for people" value={text} onChange={e => setText(e.target.value)} />
        <button className="follow-btn primary" onClick={onInvite}>Invite</button>
      </div>
      {found ? (found.filter(visible).length
        ? <div className="person-list">{found.filter(visible).map(p => <PersonRow key={p.uid} person={p} ctx={ctx} />)}</div>
        : <Empty><p>No one found. Check the spelling, or invite them.</p></Empty>) : <>
        {!sections ? <Loading /> : sections.length ? sections.map(([kind, list]) => <React.Fragment key={kind}>
          <div className="community-section-label">{SUGGESTION_LABELS[kind]}</div>
          <div className="person-list">{list.map(s => <PersonRow key={s.uid} person={s.person} ctx={ctx} note={kind === "back" ? null : suggestionNote(s)} />)}</div>
        </React.Fragment>) : <Empty><p>No suggestions yet. Search for friends, or invite them.</p></Empty>}
      </>}
    </>
  );
}

export function FeedTab({ ctx, user, account, library, tools, onMovieClick, onInvite, onSignIn, onPickUsername, seenAt, dismissed, onDismissFollower, onSeeFollowers, adminPanel }) {
  const [view, setView] = useState("feed");
  const [feedLoaded, setFeedLoaded] = useState(false);
  const suggestions = useSuggestions(ctx, library, feedLoaded || view !== "feed");
  const activity = useActivity(ctx, view === "activity");
  // When Activity was last opened on this device. What came after is marked new
  // there until it's opened again.
  const activityKey = ctx.uid ? "movi-activity-seen-" + ctx.uid : null;
  const [activitySeen, setActivitySeen] = useState({ at: Infinity, before: Infinity });
  useEffect(() => {
    let at = 0;
    try { at = Number(activityKey && localStorage.getItem(activityKey)) || 0; } catch { /* private window */ }
    // A first visit has nothing new.
    if (!at) { at = Date.now(); try { localStorage.setItem(activityKey, String(at)); } catch { /* private window */ } }
    setActivitySeen({ at, before: at });
  }, [activityKey]);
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
    if (id === "activity") {
      const now = Date.now();
      try { localStorage.setItem(activityKey, String(now)); } catch { /* private window */ }
      setActivitySeen(s => ({ at: now, before: s.at }));
    }
  };
  if (!user) return <div className="community-section"><Empty><p>Sign in to follow friends and see what they're ranking.</p><button className="import-btn import-btn-primary" onClick={onSignIn}>Sign in</button></Empty></div>;
  if (account.failed) return <div className="community-section"><Empty><p>Your feed couldn't load. Check your connection and reload the page.</p></Empty></div>;
  if (account.card === undefined) return <div className="community-section"><Loading /></div>;
  if (account.card === null) return <div className="community-section"><Empty><p>Pick a username to follow friends and be found.</p><button className="import-btn import-btn-primary" onClick={onPickUsername}>Pick a username</button></Empty></div>;
  const n = ctx.connections;
  const fresh = activity.ready && view !== "activity" ? unseen(activity.items, activitySeen.at) : 0;
  const tabs = [["feed", "Feed"], ["activity", <>Activity{fresh > 0 && <span className="tab-count" aria-label={`, ${fresh} new`}>{fresh}</span>}</>], ["following", `Following${n.ready ? ` (${n.following.size})` : ""}`], ["followers", `Followers${n.ready ? ` (${n.followers.size})` : ""}`], ["find", "Find people"]];
  return (
    <div className="community-section">
      <div className="profile-subtabs" role="tablist">{tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={view === id} className={"profile-subtab" + (view === id ? " active" : "")} onClick={() => open(id)}>{label}</button>)}</div>
      {view === "feed" && <><Requests ctx={ctx} /><NewFollowers ctx={ctx} since={seenAt} dismissed={dismissed} onDismiss={onDismissFollower} /><SuggestedForYou ctx={ctx} suggestions={suggestions} shows={inFeed} onHide={hide} onSeeAll={() => setView("find")} /><Feed ctx={ctx} onMovieClick={onMovieClick} timeAgo={tools.timeAgo} onFind={() => setView("find")} onLoaded={() => setFeedLoaded(true)} /></>}
      {view === "activity" && <Activity ctx={ctx} activity={activity} since={activitySeen.before} onMovieClick={onMovieClick} timeAgo={tools.timeAgo} />}
      {view === "following" && <Following ctx={ctx} myMovies={library.movies} myTv={library.tvShows} me={account.card} tools={tools} onFind={() => setView("find")} />}
      {view === "followers" && <Followers ctx={ctx} onFind={() => setView("find")} />}
      {view === "find" && <FindPeople ctx={ctx} suggestions={suggestions} shows={shows} onInvite={onInvite} />}
      {adminPanel}
    </div>
  );
}

// ─── Admin ──────────────────────────────────────────────────
// One report. A review's report shows the review, which can be deleted with its
// likes. Opening the row opens the reported person's profile.
function ReportRow({ report, db, ctx, onDone }) {
  // undefined while loading, null once gone.
  const [review, setReview] = useState(report.post ? undefined : null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!report.post) return;
    db.collection("activity").doc(report.post).get()
      .then(d => setReview(d.exists ? { _id: d.id, ...d.data() } : null), e => { console.error(e); setReview(null); });
  }, [report.post]);
  async function remove(e) {
    e.stopPropagation();
    if (!window.confirm(`Delete ${review.displayName || "this person"}'s review of ${review.movie && review.movie.title}? Its likes go with it.`)) return;
    setBusy(true);
    try { await ctx.social.deleteReview(review); setReview(null); }
    catch (err) { console.error(err); window.alert("Couldn't delete the review."); }
    setBusy(false);
  }
  const done = e => { e.stopPropagation(); db.collection("reports").doc(report.id).delete().then(onDone); };
  return (
    <div className="person-row report-row" role="button" tabIndex={0} onClick={() => ctx.onViewProfile(report.reported)}>
      <div className="person-info">
        <div className="person-name">{report.reason}</div>
        <div className="person-username">{report.details || "No details"}</div>
        {report.post && (review === undefined ? <div className="person-username">Loading the review…</div>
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

export function AdminPanel({ db, ctx, loadProfiles, deleteProfile }) {
  const [open, setOpen] = useState(false);
  const [reports, setReports] = useState(null);
  const [profiles, setProfiles] = useState(null);
  useEffect(() => {
    if (!open) return;
    db.collection("reports").get().then(s => setReports(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => { console.error(e); setReports([]); });
    loadProfiles().then(async list => {
      // Profiles don't hold usernames; the public cards do.
      const cards = await ctx.social.getCards(list.map(p => p.uid)).catch(() => new Map());
      setProfiles(list.map(p => ({ ...p, username: cards.get(p.uid) ? cards.get(p.uid).username : null })));
    });
  }, [open]);
  const person = p => ({ uid: p.uid, displayName: p.displayName || "Anonymous", username: p.username, photoURL: p.photoURL, isPrivate: p.isPrivate });
  return (
    <div className="social-card">
      <button className="activity-more" aria-expanded={open} onClick={() => setOpen(o => !o)}>Admin</button>
      {open && <>
        <div className="community-section-label">Reports</div>
        {!reports ? <Loading /> : reports.length === 0 ? <p className="person-username">None.</p> : reports.map(r => (
          <ReportRow key={r.id} report={r} db={db} ctx={ctx} onDone={() => setReports(list => list.filter(x => x.id !== r.id))} />))}
        <div className="community-section-label">Everyone</div>
        {!profiles ? <Loading /> : profiles.map(p => <PersonRow key={p.uid} person={person(p)} ctx={ctx} actions={
          p.uid === ctx.uid ? <span /> : <button className="follow-btn small" onClick={e => { e.stopPropagation(); if (window.confirm(`Delete ${p.displayName || "this user"}'s profile?`)) deleteProfile(p.uid).then(() => setProfiles(list => list.filter(x => x.uid !== p.uid))); }}>Delete</button>} />)}
      </>}
    </div>
  );
}
