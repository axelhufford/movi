// What every window over the page needs, whatever it holds: focus moves into it and
// back again, Tab stays inside, the page behind doesn't scroll, and Escape closes only
// the topmost one.
const { useEffect, useRef } = React;

const open = []; // the top one last
let bodyBefore;

// Returns the ref for the window's box. `onClose` may be empty while it can't be closed.
export function usePopup(onClose, isOpen = true) {
  const box = useRef(null), close = useRef(onClose), before = useRef(null), was = useRef(false);
  close.current = onClose;
  // Noted before a field inside can take the focus.
  if (isOpen && !was.current) before.current = document.activeElement;
  was.current = isOpen;
  useEffect(() => {
    if (!isOpen) return;
    const me = {}, opener = before.current;
    if (!open.length) {
      const { style } = document.body, bar = window.innerWidth - document.documentElement.clientWidth;
      bodyBefore = { overflow: style.overflow, paddingRight: style.paddingRight };
      style.overflow = "hidden";
      if (bar > 0) style.paddingRight = bar + "px"; // where the scroll bar was
    }
    open.push(me);
    if (box.current && !box.current.contains(document.activeElement)) box.current.focus({ preventScroll: true });
    function key(e) {
      if (open[open.length - 1] !== me || !box.current) return;
      if (e.key === "Escape") {
        // Whatever is behind this has its own Escape.
        e.stopPropagation();
        if (close.current) close.current();
      } else if (e.key === "Tab") {
        const stops = [...box.current.querySelectorAll("a[href], button, input, select, textarea")].filter(el => !el.disabled && el.getClientRects().length);
        const first = stops[0] || box.current, last = stops[stops.length - 1] || box.current, at = document.activeElement;
        const isOutside = !box.current.contains(at) || at === box.current;
        if (e.shiftKey ? at === first || isOutside : at === last || !box.current.contains(at)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    }
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("keydown", key, true);
      open.splice(open.indexOf(me), 1);
      if (!open.length) Object.assign(document.body.style, bodyBefore);
      if (opener && opener.isConnected && opener.focus) opener.focus({ preventScroll: true });
    };
  }, [isOpen]);
  return box;
}

// The same, for a window with a dimmed area around it that closes it. Spread `backdrop`
// on that area and `box` on the window itself.
export function useDialog(isOpen, onClose, label) {
  const ref = usePopup(onClose, isOpen), pressedOutside = useRef(false);
  return {
    // Only a press that also began outside: selecting text can end out here.
    backdrop: {
      onMouseDown: e => { pressedOutside.current = e.target === e.currentTarget; },
      onClick: e => {
        e.stopPropagation();
        if (e.target === e.currentTarget && pressedOutside.current && onClose) onClose();
      },
    },
    box: { ref, role: "dialog", "aria-modal": "true", "aria-label": label, tabIndex: -1 },
  };
}
