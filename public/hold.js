// A new drawing replaces each button, and a tap that starts on the old button and ends on the new one does nothing.
// So while a finger or the mouse is down in the area, a drawing waits until it lifts, for at most `most` ms.
// A waiting drawing with a first argument that is true (draw all again) stays before a later one without it.
export function holdWhileDown(on, inArea, draw, most = 2000) {
  let down = 0, waiting = null, timer = null;
  const flush = () => { down = 0; clearTimeout(timer); if (!waiting) return; const args = waiting; waiting = null; draw(...args); };
  on.addEventListener('pointerdown', (e) => { down = inArea(e.target) ? Date.now() : 0; }, true);
  // The click comes after the lift in the same task, so the drawing waits one more turn.
  for (const t of ['pointerup', 'pointercancel']) on.addEventListener(t, () => { if (down) setTimeout(flush); }, true);
  return (...args) => {
    if (!down || Date.now() - down >= most) return draw(...args);
    if (!waiting) timer = setTimeout(flush, most);
    if (!waiting?.[0]) waiting = args;
  };
}
