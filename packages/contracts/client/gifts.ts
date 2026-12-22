/**
 * Gifts and debts, over fetch.
 *
 * Every shape these functions take and return is the one the document
 * publishes; what is written here is only how a caller spells the call.
 */

import type { ApiResult } from "./request.ts";
import type { components } from "../generated/api-types.ts";
import { pageQuery, request } from "./request.ts";
import type {
  Debt,
  DebtCreateInput,
  DebtSettlementList,
  DebtStatus,
  DebtStatusInput,
  DebtUpdateInput,
  Gift,
  GiftCreateInput,
  GiftDebtList,
  GiftStatus,
  GiftUpdateInput,
  PageInput,
  RecurringDebt,
  RecurringDebtCreateInput,
  RecurringDebtUpdateInput,
} from "./types.ts";

/**
 * Where each half of the answer resumes, and how many rows each page carries.
 *
 * Gifts and debts continue independently, so a caller extending one sends only
 * that cursor and still receives the first page of the other.
 */
export interface GiftDebtPageInput {
  readonly debtCursor?: string;
  readonly giftCursor?: string;
  readonly limit?: number;
}

/**
 * One page of a person's gifts and one of their debts.
 *
 * The page argument trails the workspace so the two-argument call every
 * caller already made keeps its meaning; a first page names neither cursor.
 */
export function listPersonGifts(
  personId: string,
  workspaceId?: string,
  input: GiftDebtPageInput = {},
): Promise<ApiResult<GiftDebtList>> {
  const suffix = pageQuery(
    input.limit === undefined ? {} : { limit: input.limit },
    { debtCursor: input.debtCursor, giftCursor: input.giftCursor },
  );
  return request(
    `/api/v1/people/${encodeURIComponent(personId)}/gifts${suffix}`,
    { headers: workspaceId ? { "X-Workspace-Id": workspaceId } : undefined },
  );
}

export function createGift(
  personId: string,
  input: GiftCreateInput,
  workspaceId?: string,
): Promise<ApiResult<{ readonly gift: Gift; readonly status: "created" }>> {
  return request(`/api/v1/people/${encodeURIComponent(personId)}/gifts`, {
    method: "POST",
    headers: workspaceId ? { "X-Workspace-Id": workspaceId } : undefined,
    body: JSON.stringify(input),
  });
}

/** Changes what a gift says; its state moves with `changeGiftStatus`. */
export function changeGift(
  personId: string,
  giftId: string,
  input: GiftUpdateInput,
  workspaceId?: string,
): Promise<
  ApiResult<{ readonly gift: Gift; readonly status: "saved" | "unchanged" }>
> {
  return request(
    `/api/v1/people/${encodeURIComponent(personId)}/gifts/${
      encodeURIComponent(giftId)
    }`,
    {
      method: "PATCH",
      headers: workspaceId ? { "X-Workspace-Id": workspaceId } : undefined,
      body: JSON.stringify(input),
    },
  );
}

export function deleteGift(
  personId: string,
  giftId: string,
  expectedUpdatedAt: string,
  workspaceId?: string,
): Promise<
  ApiResult<{ readonly giftId: string; readonly status: "deleted" }>
> {
  return request(
    `/api/v1/people/${encodeURIComponent(personId)}/gifts/${
      encodeURIComponent(giftId)
    }`,
    {
      method: "DELETE",
      headers: workspaceId ? { "X-Workspace-Id": workspaceId } : undefined,
      body: JSON.stringify({ expectedUpdatedAt }),
    },
  );
}

export function changeGiftStatus(
  personId: string,
  giftId: string,
  status: GiftStatus,
  workspaceId?: string,
): Promise<
  ApiResult<{ readonly gift: Gift; readonly status: "saved" | "unchanged" }>
> {
  return request(
    `/api/v1/people/${encodeURIComponent(personId)}/gifts/${
      encodeURIComponent(giftId)
    }/status`,
    {
      method: "PATCH",
      headers: workspaceId ? { "X-Workspace-Id": workspaceId } : undefined,
      body: JSON.stringify({ status }),
    },
  );
}

export function createDebt(
  personId: string,
  input: DebtCreateInput,
  workspaceId?: string,
): Promise<ApiResult<{ readonly debt: Debt; readonly status: "created" }>> {
  return request(`/api/v1/people/${encodeURIComponent(personId)}/debts`, {
    method: "POST",
    headers: workspaceId ? { "X-Workspace-Id": workspaceId } : undefined,
    body: JSON.stringify(input),
  });
}

/** Changes what a debt says; it is settled with `changeDebtStatus`. */
export function changeDebt(
  personId: string,
  debtId: string,
  input: DebtUpdateInput,
  workspaceId?: string,
): Promise<
  ApiResult<{ readonly debt: Debt; readonly status: "saved" | "unchanged" }>
> {
  return request(
    `/api/v1/people/${encodeURIComponent(personId)}/debts/${
      encodeURIComponent(debtId)
    }`,
    {
      method: "PATCH",
      headers: workspaceId ? { "X-Workspace-Id": workspaceId } : undefined,
      body: JSON.stringify(input),
    },
  );
}

export function changeDebtStatus(
  personId: string,
  debtId: string,
  status: DebtStatus | DebtStatusInput,
  workspaceId?: string,
): Promise<
  ApiResult<{ readonly debt: Debt; readonly status: "saved" | "unchanged" }>
> {
  return request(
    `/api/v1/people/${encodeURIComponent(personId)}/debts/${
      encodeURIComponent(debtId)
    }/status`,
    {
      method: "PATCH",
      headers: workspaceId ? { "X-Workspace-Id": workspaceId } : undefined,
      body: JSON.stringify(typeof status === "string" ? { status } : status),
    },
  );
}

export function listDebtSettlements(
  personId: string,
  debtId: string,
  workspaceId?: string,
  input: PageInput = {},
): Promise<ApiResult<DebtSettlementList>> {
  return request(
    `/api/v1/people/${encodeURIComponent(personId)}/debts/${
      encodeURIComponent(debtId)
    }/settlements${pageQuery(input)}`,
    { headers: workspaceId ? { "X-Workspace-Id": workspaceId } : undefined },
  );
}

/**
 * A rule that charges the person the same debt every period. The answer says
 * how many periods already due it charged at once.
 */
export function createRecurringDebt(
  personId: string,
  input: RecurringDebtCreateInput,
  workspaceId?: string,
): Promise<
  ApiResult<{
    readonly charged: number;
    readonly recurringDebt: RecurringDebt;
    readonly status: "created";
  }>
> {
  return request(
    `/api/v1/people/${encodeURIComponent(personId)}/recurring-debts`,
    {
      method: "POST",
      headers: workspaceId ? { "X-Workspace-Id": workspaceId } : undefined,
      body: JSON.stringify(input),
    },
  );
}

/** Permanently removes one debt, leaving a recurring schedule running. */
export function deleteDebt(
  personId: string,
  debtId: string,
  workspaceId?: string,
): Promise<ApiResult<components["schemas"]["DebtDeleted"]>> {
  return request(
    `/api/v1/people/${encodeURIComponent(personId)}/debts/${
      encodeURIComponent(debtId)
    }`,
    {
      method: "DELETE",
      headers: workspaceId ? { "X-Workspace-Id": workspaceId } : undefined,
    },
  );
}

/** Changes a rule; `{ active: false }` pauses it and `{ active: true }` resumes it. */
export function updateRecurringDebt(
  personId: string,
  recurringDebtId: string,
  input: RecurringDebtUpdateInput,
  workspaceId?: string,
): Promise<
  ApiResult<{
    readonly charged: number;
    readonly recurringDebt: RecurringDebt;
    readonly status: "saved";
  }>
> {
  return request(
    `/api/v1/people/${encodeURIComponent(personId)}/recurring-debts/${
      encodeURIComponent(recurringDebtId)
    }`,
    {
      method: "PATCH",
      headers: workspaceId ? { "X-Workspace-Id": workspaceId } : undefined,
      body: JSON.stringify(input),
    },
  );
}

/** Deletes a rule; the debts it already charged stay. */
export function deleteRecurringDebt(
  personId: string,
  recurringDebtId: string,
  workspaceId?: string,
): Promise<
  ApiResult<{ readonly recurringDebtId: string; readonly status: "deleted" }>
> {
  return request(
    `/api/v1/people/${encodeURIComponent(personId)}/recurring-debts/${
      encodeURIComponent(recurringDebtId)
    }`,
    {
      method: "DELETE",
      headers: workspaceId ? { "X-Workspace-Id": workspaceId } : undefined,
    },
  );
}
