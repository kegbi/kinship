/**
 * Dragging a row by its grip, with a mouse, a pen, or a finger. Until the grip
 * is let go the rows only look moved; then the list hears from where to where.
 * Escape puts the row back, and near the window's edge the page scrolls along.
 */

/** How near the edge of the window the page starts to scroll. */
const EDGE = 96;

/** Where a row lands whose middle is at `y`, among the middles of all rows. */
export function landing(
  middles: readonly number[],
  from: number,
  y: number,
): number {
  let to = from;
  while (to + 1 < middles.length && y > middles[to + 1]!) to += 1;
  while (to > 0 && y < middles[to - 1]!) to -= 1;
  return to;
}

export function dragRow(
  grip: HTMLElement,
  down: PointerEvent,
  dropped: (from: number, to: number) => void,
): void {
  const row = grip.closest("li");
  const list = row?.parentElement;
  if (down.button !== 0 || !row || !list) return;
  // Otherwise the pointer selects the words it passes.
  down.preventDefault();
  const rows = Array.from(list.children) as HTMLElement[];
  const from = rows.indexOf(row);
  const { height } = row.getBoundingClientRect();
  const middles = rows.map((each) => {
    const box = each.getBoundingClientRect();
    return box.top + box.height / 2 + globalThis.scrollY;
  });
  const start = down.clientY + globalThis.scrollY;
  let pointer = down.clientY;
  let to = from;
  let frame = 0;

  const draw = () => {
    const by = pointer + globalThis.scrollY - start;
    to = landing(middles, from, middles[from]! + by);
    rows.forEach((each, index) => {
      const shift = index === from
        ? by
        : index > from && index <= to
        ? -height
        : index < from && index >= to
        ? height
        : 0;
      each.style.transform = `translateY(${shift}px)`;
    });
  };
  const follow = () => {
    const past = Math.min(0, pointer - EDGE) +
      Math.max(0, pointer - globalThis.innerHeight + EDGE);
    if (past !== 0) {
      globalThis.scrollBy(0, past / 6);
      draw();
    }
    frame = requestAnimationFrame(follow);
  };

  const dragging = new AbortController();
  const { signal } = dragging;
  const end = (letGo: boolean) => {
    dragging.abort();
    cancelAnimationFrame(frame);
    delete list.dataset.dragging;
    delete row.dataset.dragged;
    for (const each of rows) each.style.transform = "";
    if (letGo && to !== from) dropped(from, to);
  };
  list.dataset.dragging = "";
  row.dataset.dragged = "";
  grip.setPointerCapture(down.pointerId);
  grip.addEventListener("pointermove", (event) => {
    pointer = event.clientY;
    draw();
  }, { signal });
  grip.addEventListener("pointerup", () => end(true), { signal });
  grip.addEventListener("pointercancel", () => end(false), { signal });
  globalThis.addEventListener("keydown", (event) => {
    if (event.key === "Escape") end(false);
  }, { signal });
  frame = requestAnimationFrame(follow);
}
