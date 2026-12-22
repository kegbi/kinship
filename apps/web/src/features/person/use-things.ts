/**
 * The gifts, the money, and the files. The person's own answer counts them,
 * so they are read only when there are some, and again after a change.
 */

import { useEffect, useState } from "react";
import {
  type Debt,
  type Gift,
  listPersonFiles,
  listPersonGifts,
  type PersonFile,
  type RecurringDebt,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { settle } from "../../islands/core/index.ts";

export interface Money {
  readonly debts: readonly Debt[];
  readonly gifts: readonly Gift[];
  readonly recurringDebts: readonly RecurringDebt[];
}

export interface Things {
  readonly files: readonly PersonFile[] | "failed" | undefined;
  readonly money: Money | "failed" | undefined;
  readonly refresh: () => Promise<void>;
}

const NO_MONEY: Money = { debts: [], gifts: [], recurringDebts: [] };

/** Every page of the gifts and debts; a person has few of either. */
async function readMoney(
  personId: string,
  workspaceId: string,
): Promise<Money | "failed"> {
  let money = NO_MONEY;
  let cursors: { debtCursor?: string; giftCursor?: string } = {};
  do {
    const answer = await settle(() =>
      listPersonGifts(personId, workspaceId, cursors)
    );
    if (!answer.data) return "failed";
    const { debts, gifts, nextDebtCursor, nextGiftCursor, recurringDebts } =
      answer.data;
    const first = Object.keys(cursors).length === 0;
    money = {
      debts: first || cursors.debtCursor
        ? [...money.debts, ...debts]
        : money.debts,
      gifts: first || cursors.giftCursor
        ? [...money.gifts, ...gifts]
        : money.gifts,
      recurringDebts,
    };
    cursors = {
      ...(nextDebtCursor ? { debtCursor: nextDebtCursor } : {}),
      ...(nextGiftCursor ? { giftCursor: nextGiftCursor } : {}),
    };
  } while (Object.keys(cursors).length > 0);
  return money;
}

async function readFiles(
  personId: string,
  workspaceId: string,
): Promise<readonly PersonFile[] | "failed"> {
  const files: PersonFile[] = [];
  let cursor: string | undefined;
  do {
    const answer = await settle(() =>
      listPersonFiles(personId, workspaceId, cursor ? { cursor } : {})
    );
    if (!answer.data) return "failed";
    files.push(...answer.data.files);
    cursor = answer.data.nextCursor;
  } while (cursor);
  return files;
}

export function useThings(
  personId: string,
  workspaceId: string,
  has: { readonly files: boolean; readonly money: boolean },
): Things {
  const [files, setFiles] = useState<Things["files"]>();
  const [money, setMoney] = useState<Things["money"]>();
  useEffect(() => {
    if (has.files) void readFiles(personId, workspaceId).then(setFiles);
  }, [has.files, personId, workspaceId]);
  useEffect(() => {
    if (has.money) void readMoney(personId, workspaceId).then(setMoney);
  }, [has.money, personId, workspaceId]);
  return {
    files,
    money,
    refresh: async () => {
      await Promise.all([
        readFiles(personId, workspaceId).then(setFiles),
        readMoney(personId, workspaceId).then(setMoney),
      ]);
    },
  };
}
