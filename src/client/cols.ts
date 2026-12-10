/** Hex columns that fit the panel: the offset column, then a hex and an ASCII cell per byte. */
export function colsFor(hex: HTMLElement) {
  const probe = document.createElement('span');
  probe.textContent = '0'.repeat(20);
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
  hex.append(probe);
  const ch = probe.getBoundingClientRect().width / 20 || 8;
  probe.remove();
  const row = getComputedStyle(hex.querySelector('.r') ?? hex);
  const gap = parseFloat(row.columnGap) || 16;
  const pad = (parseFloat(row.paddingLeft) || 14) + (parseFloat(row.paddingRight) || 14);
  const free = hex.clientWidth - pad - 2 * gap - 8 * ch; // offset column is 8 hex digits
  const perByte = (2.6 + 1.05 + 0.8 / 8) * ch; // hex cell, ASCII cell, share of the gap after every 8
  return Math.max(4, Math.min(48, Math.floor(free / perByte / 4) * 4));
}
