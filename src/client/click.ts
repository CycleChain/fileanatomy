/** Drops the click a browser fires after a drag ends, so a pan or a range selection does not also pick. */
export function swallowClick() {
  const stop = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener('click', stop, { capture: true, once: true });
  // no click follows when the pointer was released elsewhere: forget the listener
  setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0);
}
