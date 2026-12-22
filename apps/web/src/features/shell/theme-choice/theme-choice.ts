/**
 * The member menu's theme choice: System, Light, or Dark. It saves through the
 * page's one theme saver (`lib/theme.ts`), the same one the preferences page
 * uses, so the two never race and each shows what the other chose.
 */

import { type Theme, themeSaver } from "../../../lib/theme.ts";
import { showToast } from "../toasts/toasts.ts";

export async function mountThemeChoice(): Promise<void> {
  const group = document.querySelector<HTMLFieldSetElement>(
    "[data-theme-choice]",
  );
  if (!group) return;
  const saver = await themeSaver();
  if (!saver) return;
  const show = (theme: Theme): void => {
    for (const input of group.querySelectorAll("input")) {
      input.checked = input.value === theme;
    }
  };
  saver.subscribe((event) => {
    show(event.theme);
    if (event.phase === "failed") {
      showToast({ message: event.detail, tone: "error" });
    }
  });
  show(saver.current());
  group.addEventListener("change", (event) => {
    saver.choose((event.target as HTMLInputElement).value as Theme);
  });
  group.disabled = false;
}
