/** The tags to choose from: all there are, or those people here carry. */

import {
  listPeopleTagFacet,
  listPeopleTagOptions,
  type PeopleDirectoryLifecycle,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import type { Findable } from "@/components/ui/find-menu.tsx";
import type { ApiCall } from "../../../islands/core/index.ts";

export interface TagChoice extends Findable {
  /** How many of the people here carry it, when that is known. */
  readonly count?: number;
}

/** Every tag of the workspace, by name. */
export function findTags(
  workspaceId: string,
): (name: string) => ApiCall<readonly TagChoice[]> {
  return (name) => async () => {
    const answer = await listPeopleTagOptions(
      name ? { search: name } : {},
      workspaceId,
    );
    return answer.ok ? { ok: true, value: answer.value.options } : answer;
  };
}

/**
 * The tags people here carry, the most used first, each with how many that
 * is; once there is a name to go by, any tag.
 */
export function findCarriedTags(
  lifecycle: PeopleDirectoryLifecycle,
  workspaceId: string,
): (name: string) => ApiCall<readonly TagChoice[]> {
  return (name) =>
    name ? findTags(workspaceId)(name) : async () => {
      const answer = await listPeopleTagFacet(lifecycle, workspaceId);
      return answer.ok ? { ok: true, value: answer.value.tags } : answer;
    };
}
