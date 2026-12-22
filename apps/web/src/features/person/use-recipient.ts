/** Who a gift is for, when that is not the person themselves. */

import { useCallback } from "react";
import { getPersonIdentity } from "../../../../../packages/contracts/generated/auth-client.ts";
import { useApi } from "../../islands/core/index.ts";
import { displayPersonName } from "../../lib/person-name.ts";
import type { PersonChoice } from "../add/contact-draft.ts";
import { usePerson } from "./person-context.ts";

/** Nothing until they are known; the page knows the person's relatives. */
export function useRecipient(id: string | undefined): PersonChoice | undefined {
  const { member: { nameOrder, workspaceId }, rail } = usePerson();
  const family = rail.relationships.status === "ready"
    ? rail.relationships.value.list.relationships
    : [];
  const relative = family.find(({ display }) => display.personId === id)
    ?.display;
  const read = useCallback(
    () => getPersonIdentity(id ?? "", workspaceId),
    [id, workspaceId],
  );
  const { data } = useApi(id && !relative?.name ? read : undefined);
  if (!id) return undefined;
  if (relative?.name) {
    return { avatar: relative.avatar, id, name: relative.name };
  }
  return data && { id, name: displayPersonName(data.person, nameOrder) };
}
