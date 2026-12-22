// What every window over the page needs: focus moves into it and back again, Tab stays
// inside, the page behind doesn't scroll, and Escape closes only the topmost one.
const { useEffect, useRef } = React;

let windows = 0;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';

// Spread `backdrop` on the dimmed area and `box` on the window itself. Whatever opens
// later comes later in the page, which is how the topmost is told.
export function useDialog(isOpen, onClose, label) {
  const box = useRef(null), close = useRef(onClose), pressedOutside = useRef(false);
  close.current = onClose;
  useEffect(() => {
    if (!isOpen) return;
    const before = document.activeElement;
    // A field inside may have taken focus already.
    if (box.current && !box.current.contains(before)) box.current.focus({ preventScroll: true });
    if (windows++ === 0) document.body.style.overflow = "hidden";
    function key(e) {
      const open = document.querySelectorAll('[aria-modal="true"]');
      if (!box.current || open[open.length - 1] !== box.current) return;
      if (e.key === "Escape") { close.current(); return; }
      if (e.key !== "Tab") return;
      const all = [...box.current.querySelectorAll(FOCUSABLE)].filter(el => el.getClientRects().length);
      const first = all[0], last = all[all.length - 1], at = document.activeElement;
      if (!first) { e.preventDefault(); return; }
      const isOutside = !box.current.contains(at) || at === box.current;
      if (e.shiftKey ? isOutside || at === first : at === last || !box.current.contains(at)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      if (--windows === 0) document.body.style.overflow = "";
      if (before && before.isConnected && before.focus) before.focus({ preventScroll: true });
    };
  }, [isOpen]);
  return {
    // Only a press that also began outside: selecting text can end out here.
    backdrop: {
      onMouseDown: e => { pressedOutside.current = e.target === e.currentTarget; },
      onClick: e => { if (e.target === e.currentTarget && pressedOutside.current) close.current(); },
    },
    box: { ref: box, role: "dialog", "aria-modal": "true", "aria-label": label, tabIndex: -1 },
  };
}
