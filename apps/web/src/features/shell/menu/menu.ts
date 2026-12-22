/**
 * A header menu: a button and the list it opens. It closes when something in
 * it is chosen, on Escape, on a press anywhere else, and when the focus moves
 * on, and Escape hands the focus back to its button.
 */

export function mountMenu(toggle: HTMLButtonElement, menu: HTMLElement): void {
  const show = (open: boolean): void => {
    menu.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };
  const inside = (target: EventTarget | null): boolean =>
    target instanceof Node &&
    (menu.contains(target) || toggle.contains(target));
  toggle.addEventListener("click", () => {
    show(Boolean(menu.hidden));
    toggle.focus();
  });
  menu.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest(".menu-item")) {
      show(false);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || menu.hidden) return;
    event.preventDefault();
    show(false);
    toggle.focus();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!inside(event.target)) show(false);
  });
  document.addEventListener("focusout", (event) => {
    // A control that disables itself drops the focus without moving it on.
    if (
      event.relatedTarget !== null && inside(event.target) &&
      !inside(event.relatedTarget)
    ) show(false);
  });
}
