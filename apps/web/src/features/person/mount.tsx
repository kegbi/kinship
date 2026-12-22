/**
 * Puts the person page into the frame its static shell holds, once it is
 * known who is reading. Without a session the shell shows its own message.
 */

import { mountIsland } from "../../islands/core/index.ts";
import { loadMember } from "../../lib/member.ts";
import { PersonPage } from "./person-page.tsx";

export const PERSON_PAGE_ISLAND = "person-page";

/** The person a page's address names. */
export function personIdOf(path: string): string | undefined {
  return /^\/app\/people\/([0-9a-f-]{36})\/?$/iu.exec(path)?.[1];
}

export async function mountPersonPage(): Promise<() => void> {
  const root = document.querySelector<HTMLElement>("[data-person]");
  const personId = personIdOf(globalThis.location.pathname);
  const member = root ? await loadMember() : undefined;
  if (!root || !member) return () => undefined;
  const section = new URLSearchParams(globalThis.location.search)
    .get("section") ?? undefined;
  return mountIsland(
    root,
    PERSON_PAGE_ISLAND,
    <PersonPage
      member={member}
      personId={personId}
      section={section}
    />,
  );
}
