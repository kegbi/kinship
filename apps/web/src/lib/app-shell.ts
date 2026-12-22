/**
 * What two surfaces share without knowing each other: the event a saved page
 * width announces to the shell, and the search of the settings overview,
 * which only hides and shows what the page drew. The shell itself is
 * `features/shell/application-shell/application-shell.ts`.
 */

import {
  foldName,
  nameSearchForms,
} from "../../../../packages/contracts/schemas/name_search.ts";

/** Dispatched on `#protected-shell` once a member's page width is saved. */
export const MEMBER_LAYOUT_SAVED_EVENT = "kinship:member-layout-saved";

export interface MemberLayoutSavedDetail {
  readonly workspaceId: string;
  readonly fluidLayout: boolean;
}

/**
 * Whether every word of `query` occurs in `text`, in any order, as typed or
 * re-typed from the other keyboard layout ("еруьу" is "theme"), by the same
 * rules as people search.
 */
function matches(text: string, query: string): boolean {
  const haystack = text.toLocaleLowerCase();
  const folded = foldName(text);
  return query.split(/\s+/).filter(Boolean).every((word) =>
    haystack.includes(word.toLocaleLowerCase()) ||
    nameSearchForms(word).some((form) => folded.includes(form))
  );
}

/**
 * "Find a setting": with words typed, the groups of pages give way to the
 * single settings that match, each a link to its control. The entries are
 * read on every input, so what the shell removed for the member's role is
 * never offered.
 */
export function mountSettingsSearch(): void {
  const input = document.querySelector<HTMLInputElement>("#settings-search");
  const groups = document.querySelector<HTMLElement>("[data-settings-groups]");
  const found = document.querySelector<HTMLElement>("[data-settings-found]");
  const nothing = document.querySelector<HTMLElement>(
    "[data-settings-nothing]",
  );
  if (!input || !groups || !found || !nothing) return;
  const search = () => {
    const query = input.value.trim();
    let count = 0;
    for (const entry of found.querySelectorAll<HTMLElement>("[data-search]")) {
      entry.hidden = !query || !matches(entry.dataset.search!, query);
      if (!entry.hidden) count += 1;
    }
    groups.hidden = query !== "";
    found.hidden = count === 0;
    nothing.textContent = query && count === 0
      ? `No setting is called “${query}”.`
      : "";
  };
  input.addEventListener("input", search);
  // Someone may have typed before this ran.
  search();
}
