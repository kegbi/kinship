/** Gifts and money between the member and the person, and who owes whom. */

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  changeDebtStatus,
  changeGiftStatus,
  personFileContentUrl,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Actions } from "@/components/ui/actions.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { toast } from "../../islands/core/index.ts";
import {
  addIcon,
  archiveIcon,
  checkIcon,
  closeIcon,
  fileIcon,
  linkIcon,
  moreIcon,
  noteIcon,
} from "../../lib/icons.ts";
import { firstLine } from "../../lib/contacts.ts";
import { dayOf, shortDate } from "../../lib/when.ts";
import { isWebAddress } from "./facts.ts";
import { focusIfLost } from "./focus.ts";
import {
  balanceWords,
  GIFT_MOVES,
  GIFT_STATES,
  type MoneyRow,
  moneyRows,
  moneyWords,
  NEXT_GIFT_STATES,
  ruleWords,
} from "./money.ts";
import { usePerson, useWrite } from "./person-context.ts";
import { useRecipient } from "./use-recipient.ts";
import type { Things } from "./use-things.ts";

export function MoneyList(
  { money, onRetry }: {
    readonly money: Things["money"];
    readonly onRetry: () => void;
  },
) {
  const { archived, firstName, member, open } = usePerson();
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const known = money === "failed" ? undefined : money;
  const { now, past } = known ? moneyRows(known) : { now: [], past: [] };
  const balance = balanceWords(known?.debts ?? [], firstName, member.locale);
  const showAll = () => {
    flushSync(() => setAll(true));
    // The button is gone now; the first of those it brought takes the focus.
    list.current?.children[now.length]?.querySelector("button")?.focus();
  };
  return (
    <section aria-labelledby="person-money" className="section">
      <div className="section-head">
        <h2 id="person-money" tabIndex={-1}>Gifts and money</h2>
        {balance ? <b className="small person-balance">{balance}</b> : null}
        {archived ? null : (
          <div className="person-add">
            <button
              aria-haspopup="dialog"
              className="add-more"
              onClick={() => open({ is: "gift" })}
              type="button"
            >
              <Icon path={addIcon} />
              Gift
            </button>
            <button
              aria-haspopup="dialog"
              className="add-more"
              onClick={() => open({ is: "debt" })}
              type="button"
            >
              <Icon path={addIcon} />
              Money
            </button>
          </div>
        )}
      </div>
      {money === "failed"
        ? <Failed onRetry={onRetry}>Gifts and money didn’t load.</Failed>
        : !money
        ? <Loading lines={2} />
        : (
          <ul ref={list}>
            {[...now, ...(all ? past : [])].map((row) => (
              <Row
                key={row.is === "gift"
                  ? row.gift.id
                  : row.is === "debt"
                  ? row.debt.id
                  : row.rule.id}
                row={row}
              />
            ))}
          </ul>
        )}
      {known && now.length === 0 && !(all && past.length)
        ? <p className="quiet">Nothing is open between you.</p>
        : null}
      {past.length > 0 && !all
        ? (
          <button className="add-more" onClick={showAll} type="button">
            Show {past.length} settled or archived
          </button>
        )
        : null}
    </section>
  );
}

/** What a row says: its state, what it is, a quiet word, and how much. */
function useRowWords(row: MoneyRow) {
  const { archived, firstName, member, today } = usePerson();
  const recipient = useRecipient(
    row.is === "gift" ? row.gift.recipientPersonId : undefined,
  );
  const { effectiveTimezone: zone, locale } = member;
  const owes = (direction: "i_owe" | "they_owe") =>
    direction === "i_owe" ? "You owe" : `${firstName} owes`;
  if (row.is === "gift") {
    const { amount, comment, currencyCode, eventAt, name, status, url } =
      row.gift;
    return {
      amount: amount ? moneyWords(amount, currencyCode, locale) : "",
      note: [
        recipient && `for ${recipient.name}`,
        eventAt && shortDate(dayOf(eventAt, zone), today, locale),
        // Of somebody archived there is no form that shows the rest.
        archived ? comment : firstLine(comment).title,
        archived && url && !isWebAddress(url) && url,
      ].filter(Boolean).join(", "),
      state: GIFT_STATES[status],
      title: name,
    };
  }
  if (row.is === "rule") {
    const { amount, currencyCode, direction, reason } = row.rule;
    return {
      amount: moneyWords(amount, currencyCode, locale),
      note: ruleWords(row.rule, locale),
      state: owes(direction),
      title: reason ?? "Regular payment",
    };
  }
  const { amount, currencyCode, direction, occurrenceOn, reason, status } =
    row.debt;
  return {
    amount: moneyWords(amount, currencyCode, locale),
    note: occurrenceOn ? `for ${shortDate(occurrenceOn, today, locale)}` : "",
    state: status === "open"
      ? owes(direction)
      : status === "settled"
      ? "Settled"
      : "Cancelled",
    title: reason ??
      (direction === "i_owe" ? "Money you borrowed" : "Money you lent"),
  };
}

function Row({ row }: { readonly row: MoneyRow }) {
  const { amount, note, state, title } = useRowWords(row);
  return (
    <li className="money">
      <span className="money-state">{state}</span>
      <span>
        {title}
        {note ? <span className="quiet">{` ${note}`}</span> : null}
      </span>
      <span className="money-amount">{amount}</span>
      <RowMenu
        // Those of one rule share its words; only the day tells them apart.
        label={`More for ${
          row.is === "gift" || !note ? title : `${title}, ${note}`
        }`}
        row={row}
      />
    </li>
  );
}

function RowMenu(
  { label, row }: { readonly label: string; readonly row: MoneyRow },
) {
  const { archived, member, open, personId, things: { files } } = usePerson();
  const { busy, problem, write } = useWrite();
  useEffect(() => {
    if (problem) toast(problem, "error");
  }, [problem]);
  const move = (call: Parameters<typeof write>[0]) => {
    // The button keeps the focus meanwhile, so it is not turned off. The row
    // may be among those put away now, and its button with it.
    if (busy) return;
    void write(call, { also: "things" })
      .then(() => setTimeout(() => focusIfLost("money")));
  };
  if (row.is === "gift") {
    const { gift } = row;
    const file = Array.isArray(files) &&
      files.find(({ fileId, status }) =>
        fileId === gift.attachmentFileId && status === "available"
      );
    const page = gift.url && isWebAddress(gift.url) ? gift.url : undefined;
    if (archived && !file && !page) return null;
    const next = archived ? [] : NEXT_GIFT_STATES[gift.status];
    return (
      <Actions
        label={label}
        of={[
          ...next.filter((status) => status !== "archived").map((status) => ({
            icon: checkIcon,
            name: GIFT_MOVES[status],
            onSelect: () =>
              move(() =>
                changeGiftStatus(
                  personId,
                  gift.id,
                  status,
                  member.workspaceId,
                )
              ),
          })),
          !!page && {
            href: page,
            icon: linkIcon,
            name: "Open the link",
          },
          !!file && {
            href: personFileContentUrl(personId, file.fileId),
            icon: fileIcon,
            name: `Open “${file.title}”`,
          },
          !archived && {
            icon: noteIcon,
            name: "Edit",
            onSelect: () => open({ gift, is: "gift" }),
          },
          next.includes("archived") && {
            icon: archiveIcon,
            line: true,
            name: GIFT_MOVES.archived,
            onSelect: () => open({ gift, is: "archive-gift" }),
            tone: "danger",
          },
        ]}
      />
    );
  }
  if (row.is === "rule") {
    const { rule } = row;
    return archived ? null : (
      <Actions
        label={label}
        of={[{
          icon: noteIcon,
          name: "Edit",
          onSelect: () => open({ is: "rule", rule }),
        }]}
      />
    );
  }
  const { debt } = row;
  const isOpen = debt.status === "open";
  return (
    <Actions
      label={label}
      of={[
        isOpen && !archived && {
          icon: checkIcon,
          name: "Settle",
          onSelect: () => open({ debt, is: "settle" }),
        },
        debt.status === "settled" && !archived && {
          icon: moreIcon,
          name: "Open again",
          onSelect: () =>
            move(() =>
              changeDebtStatus(
                personId,
                debt.id,
                { expectedUpdatedAt: debt.updatedAt, status: "open" },
                member.workspaceId,
              )
            ),
        },
        {
          icon: noteIcon,
          name: isOpen && !archived ? "Edit" : "Details",
          onSelect: () => open({ debt, is: "debt" }),
        },
        isOpen && !archived && {
          icon: closeIcon,
          line: true,
          name: "No longer owed",
          onSelect: () => open({ debt, is: "cancel-debt" }),
          tone: "danger",
        },
      ]}
    />
  );
}
