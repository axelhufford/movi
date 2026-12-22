// What a window over the page needs whatever it holds: the keyboard goes into it and
// back again, Tab stays inside, Escape closes only the one on top, and the page behind
// doesn't scroll. For a component that is only there while its window is open; returns
// the ref for its box.
const { useEffect, useRef } = React;

const open = [];

export function usePopup(onClose) {
  const box = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const me = {}, before = document.activeElement;
    open.push(me);
    if (open.length === 1) document.body.style.overflow = "hidden";
    if (box.current) box.current.focus({ preventScroll: true });
    function onKey(e) {
      if (open[open.length - 1] !== me || !box.current) return;
      const at = document.activeElement;
      // Something else has been opened on top of this.
      if (at && at !== document.body && !box.current.contains(at)) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        if (close.current) close.current();
      } else if (e.key === "Tab") {
        const stops = [...box.current.querySelectorAll("button:not(:disabled), a[href], input:not(:disabled)")].filter(el => el.offsetParent !== null);
        if (!stops.length) return e.preventDefault();
        const first = stops[0], last = stops[stops.length - 1];
        if (e.shiftKey ? at === first || at === box.current : at === last) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    }
    // Before the page's own listeners, so one Escape closes one window.
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      open.splice(open.indexOf(me), 1);
      if (!open.length) document.body.style.overflow = "";
      if (before && before.isConnected && before.focus) before.focus({ preventScroll: true });
    };
  }, []);
  return box;
}
