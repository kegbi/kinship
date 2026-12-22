/**
 * What a detail can be chosen from: the kinds and labels this workspace
 * keeps, the places people work at. A list comes in pages of fifty and is
 * read to its end, because a kind that is missing from a choice cannot be
 * chosen.
 */

import { useCallback } from "react";
import {
  listProfileFacts,
  type ProfileFactOption,
  type ProfileFactSectionId,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { type ApiCall, useApi } from "../../../islands/core/index.ts";
import { usePerson } from "../person-context.ts";

/** More pages than any list of kinds has. */
const PAGE_LIMIT = 10;

export interface Options {
  readonly all: readonly ProfileFactOption[];
  readonly is: "failed" | "loading" | "ready";
  readonly of: (
    kind: NonNullable<ProfileFactOption["kind"]>,
  ) => readonly ProfileFactOption[];
}

export function useOptions(
  section: ProfileFactSectionId,
  /** What the detail names already, which the list may no longer offer. */
  selected: readonly ProfileFactOption[] = [],
): Options {
  const { member: { workspaceId }, personId } = usePerson();
  const read: ApiCall<readonly ProfileFactOption[]> = useCallback(async () => {
    const found: ProfileFactOption[] = [];
    let optionCursor: string | undefined;
    for (let page = 0; page < PAGE_LIMIT; page++) {
      const answer = await listProfileFacts(personId, section, {
        includeOptions: true,
        ...(optionCursor ? { optionCursor } : {}),
      }, workspaceId);
      if (!answer.ok) return answer;
      found.push(...answer.value.options);
      optionCursor = answer.value.nextOptionsCursor;
      if (!optionCursor) break;
    }
    return { ok: true, value: found };
  }, [personId, section, workspaceId]);
  const { data, status } = useApi(read);
  const all = [
    ...(data ?? []),
    ...selected.filter(({ id }) => !data?.some((option) => option.id === id)),
  ];
  return {
    all,
    is: data ? "ready" : status === "loading" ? "loading" : "failed",
    of: (kind) => all.filter((option) => option.kind === kind),
  };
}
