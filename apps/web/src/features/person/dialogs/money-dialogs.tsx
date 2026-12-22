/**
 * A gift, money that is owed, and how it was settled. Money that comes back
 * every month is the same form with a day to it.
 */

import { type ReactNode, useCallback, useState } from "react";
import {
  type ApiResult,
  changeDebt,
  changeDebtStatus,
  changeGift,
  changeGiftStatus,
  createDebt,
  createGift,
  createRecurringDebt,
  type Debt,
  type DebtSettlement,
  deleteDebt,
  deleteGift,
  deleteRecurringDebt,
  type Gift,
  type GiftUpdateInput,
  listDebtSettlements,
  listPersonGifts,
  type PersonFile,
  personFileContentUrl,
  type RecurringDebt,
  updateRecurringDebt,
  uploadPersonFile,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed } from "@/components/ui/states.tsx";
import { toast, useApi } from "../../../islands/core/index.ts";
import { clockIcon } from "../../../lib/icons.ts";
import { dayOf, instantAt, shortDate } from "../../../lib/when.ts";
import { ChoicePicker, drawPerson } from "../../add/choice-picker.tsx";
import type { PersonChoice } from "../../add/contact-draft.ts";
import { ChoiceChip, FormRow } from "../../add/form-row.tsx";
import { findPeople } from "../../add/options.ts";
import { GIFT_STATES, moneyWords, plainAmount, readAmount } from "../money.ts";
import { usePerson, useWrite } from "../person-context.ts";
import { useRecipient } from "../use-recipient.ts";
import { Extras, filled, textOf } from "./fields.tsx";
import { FILE_LIMIT, PICTURES, TOO_LARGE } from "./file-dialogs.tsx";
import { useClosing } from "./use-closing.ts";

const things = { also: "things" } as const;

/** What the page read last about the gifts and the money. */
function useMoney() {
  const { money } = usePerson().things;
  return money && money !== "failed" ? money : undefined;
}

/** An amount and its currency; the member's own currency comes first. */
function Amount(
  { amount, currency, label }: {
    readonly amount?: string | undefined;
    readonly currency?: string | undefined;
    readonly label: string;
  },
) {
  const { member: { locale, workspaceId }, personId } = usePerson();
  const { data, reload, status } = useApi(
    useCallback(
      () => listPersonGifts(personId, workspaceId),
      [personId, workspaceId],
    ),
  );
  const own = currency ?? data?.defaultCurrencyCode;
  const codes = [
    ...new Set([
      ...(own ? [own] : []),
      ...(data?.supportedCurrencyCodes ?? []),
    ]),
  ];
  return (
    <>
      <div className="form-line">
        <label>
          {label}
          <input
            autoComplete="off"
            defaultValue={amount && plainAmount(amount, locale)}
            inputMode="decimal"
            maxLength={20}
            name="amount"
          />
        </label>
        <label>
          Currency
          <select defaultValue={own} key={codes.length} name="currency">
            {codes.map((code) => <option key={code} value={code}>{code}
            </option>)}
          </select>
        </label>
      </div>
      {status === "problem" || status === "unavailable"
        ? <Failed onRetry={reload}>The currencies didn’t load.</Failed>
        : null}
    </>
  );
}

interface Money {
  readonly amount: string;
  readonly currencyCode: string;
}

/** The amount that was typed, or what is wrong with it. */
function readMoney(
  fields: FormData,
  locale: string,
): Money | { readonly problem: string } {
  const amount = readAmount(textOf(fields, "amount"), locale);
  const currencyCode = textOf(fields, "currency");
  if (!amount) {
    const example = plainAmount("45.50", locale);
    return { problem: `Write the amount as a number, like ${example}.` };
  }
  return currencyCode
    ? { amount, currencyCode }
    : { problem: "Choose a currency." };
}

export function GiftDialog(
  { gift: opened }: { readonly gift?: Gift | undefined },
) {
  const { close, member, personId, things: { files } } = usePerson();
  const { effectiveTimezone: zone, locale, workspaceId } = member;
  const { busy, problem, refuse, write } = useWrite();
  const gifts = useMoney()?.gifts ?? [];
  const gift = opened && (gifts.find(({ id }) => id === opened.id) ?? opened);
  const recipientId = gift?.recipientPersonId;
  const recipient = useRecipient(recipientId);
  const [status, setStatus] = useState<Gift["status"]>("idea");
  // Undefined until somebody else is chosen, or nobody.
  const [chosen, setChosen] = useState<readonly PersonChoice[] | undefined>();
  const forOther = chosen ??
    (recipientId
      ? [recipient ?? { id: recipientId, name: "Someone else" }]
      : []);
  const attachable = Array.isArray(files)
    ? files.filter(({ status }) => status === "available")
    : [];

  const save = async (fields: FormData) => {
    const name = textOf(fields, "name");
    if (!name) return refuse("Write what it is.");
    const money = textOf(fields, "amount")
      ? readMoney(fields, locale)
      : { amount: null, currencyCode: null };
    if ("problem" in money) return refuse(money.problem);
    const link = textOf(fields, "url");
    const url = link && !/^https?:\/\//iu.test(link) ? `https://${link}` : link;
    if (url && !URL.canParse(url)) return refuse("Check the link.");
    const day = textOf(fields, "day");
    const values = {
      ...money,
      attachmentFileId: textOf(fields, "file") || null,
      comment: textOf(fields, "comment") || null,
      eventAt: !day
        ? null
        : gift?.eventAt && dayOf(gift.eventAt, zone) === day
        ? gift.eventAt
        : instantAt(`${day}T12:00`, zone) ?? null,
      name,
      recipientPersonId: forOther[0]?.id ?? null,
      url: url || null,
    };
    const saved = await write<unknown>(
      (requestId) =>
        gift
          ? changeGift(personId, gift.id, {
            ...values,
            expectedUpdatedAt: gift.updatedAt,
          } as GiftUpdateInput, workspaceId)
          : createGift(personId, {
            ...Object.fromEntries(
              Object.entries(values).filter(([, value]) => value !== null),
            ) as { name: string },
            requestId,
            status,
          }, workspaceId),
      things,
    );
    if (saved) close("money");
  };

  return (
    <FormDialog
      busy={busy}
      dirty={chosen !== undefined || status !== "idea"}
      onClose={() => close()}
      onSave={(fields) => void save(fields)}
      problem={problem}
      remove={gift && {
        detail: "This can’t be undone.",
        label: "Delete gift",
        onRemove: () =>
          void write(
            () => deleteGift(personId, gift.id, gift.updatedAt, workspaceId),
            things,
          ).then((gone) => gone && close("money")),
        question: `Delete “${gift.name}”?`,
      }}
      title={gift ? "Edit gift" : "Add a gift"}
    >
      <label>
        What is it?
        <input
          defaultValue={gift?.name}
          maxLength={500}
          name="name"
          placeholder="A fountain pen"
        />
      </label>
      {gift
        ? null
        : (
          <div aria-label="Where it stands" className="choices" role="group">
            {(["idea", "planned", "given", "received"] as const).map((one) => (
              <ChoiceChip
                key={one}
                on={status === one}
                onChoose={() => setStatus(one)}
              >
                {GIFT_STATES[one]}
              </ChoiceChip>
            ))}
          </div>
        )}
      <Amount
        amount={gift?.amount}
        currency={gift?.currencyCode}
        label="What it costs"
      />
      <Extras
        fields={[
          {
            children: (
              <label>
                Day
                <input
                  defaultValue={gift?.eventAt && dayOf(gift.eventAt, zone)}
                  name="day"
                  type="date"
                />
              </label>
            ),
            label: "Day",
            shown: Boolean(gift?.eventAt),
          },
          {
            children: (
              <label>
                Link
                <input
                  defaultValue={gift?.url}
                  inputMode="url"
                  maxLength={2000}
                  name="url"
                />
              </label>
            ),
            label: "Link",
            shown: Boolean(gift?.url),
          },
          {
            children: (
              <FormRow label="For">
                <ChoicePicker
                  addLabel="Choose who"
                  chosen={forOther}
                  draw={drawPerson}
                  emptyText="Nobody by that name."
                  find={findPeople(member)}
                  limit={1}
                  onChange={setChosen}
                />
              </FormRow>
            ),
            label: "For someone close to them",
            shown: recipientId !== undefined,
          },
          ...(attachable.length > 0 || gift?.attachmentFileId
            ? [{
              children: (
                <label>
                  Photo or document
                  <select
                    defaultValue={gift?.attachmentFileId ?? ""}
                    name="file"
                  >
                    <option value="">None</option>
                    {gift?.attachmentFileId &&
                        !attachable.some(({ fileId }) =>
                          fileId === gift.attachmentFileId
                        )
                      ? (
                        <option value={gift.attachmentFileId}>
                          The one it has
                        </option>
                      )
                      : null}
                    {attachable.map(({ fileId, title }) => (
                      <option key={fileId} value={fileId}>{title}</option>
                    ))}
                  </select>
                </label>
              ),
              label: "Photo or document",
              shown: Boolean(gift?.attachmentFileId),
            }]
            : []),
          {
            children: (
              <label>
                Note
                <textarea
                  defaultValue={gift?.comment}
                  maxLength={10_000}
                  name="comment"
                  rows={2}
                />
              </label>
            ),
            label: "Note",
            shown: Boolean(gift?.comment),
          },
        ]}
      />
    </FormDialog>
  );
}

/** Who owes whom, how much, and what for: what a debt and a rule share. */
function MoneyFields(
  { children, direction, onDirection, record }: {
    readonly children?: ReactNode;
    readonly direction: Debt["direction"];
    readonly onDirection: (direction: Debt["direction"]) => void;
    readonly record?: Debt | RecurringDebt | undefined;
  },
) {
  const { firstName } = usePerson();
  return (
    <>
      <div aria-label="Who owes" className="choices" role="group">
        <ChoiceChip
          on={direction === "they_owe"}
          onChoose={() => onDirection("they_owe")}
        >
          {firstName} owes you
        </ChoiceChip>
        <ChoiceChip
          on={direction === "i_owe"}
          onChoose={() => onDirection("i_owe")}
        >
          You owe {firstName}
        </ChoiceChip>
      </div>
      <Amount
        amount={record?.amount}
        currency={record?.currencyCode}
        label="How much"
      />
      <label>
        What for
        <input
          defaultValue={record?.reason}
          maxLength={10_000}
          name="reason"
          placeholder="Concert tickets"
        />
      </label>
      {children}
    </>
  );
}

export function DebtDialog(
  { debt: opened }: { readonly debt?: Debt | undefined },
) {
  const debts = useMoney()?.debts ?? [];
  const debt = opened && (debts.find(({ id }) => id === opened.id) ?? opened);
  return debt ? <OwedDialog debt={debt} /> : <NewMoneyDialog />;
}

/** One debt, or, when it comes back, the rule that makes them. */
function NewMoneyDialog() {
  const { close, member, personId, today } = usePerson();
  const { workspaceId } = member;
  const { busy, problem, refuse, write } = useWrite();
  const [direction, setDirection] = useState<Debt["direction"]>("they_owe");
  const [regular, setRegular] = useState(false);
  const save = async (fields: FormData) => {
    const money = readMoney(fields, member.locale);
    if ("problem" in money) return refuse(money.problem);
    const rule = regular ? readRule(fields) : undefined;
    if (rule && "problem" in rule) return refuse(rule.problem);
    const input = { ...money, direction, ...filled(fields, ["reason"]) };
    const saved = await write<unknown>(
      (requestId) =>
        rule
          ? createRecurringDebt(personId, {
            ...input,
            dayOfMonth: rule.dayOfMonth,
            ...(rule.endsOn ? { endsOn: rule.endsOn } : {}),
            intervalMonths: rule.intervalMonths,
            requestId,
            startsOn: rule.startsOn,
          }, workspaceId)
          : createDebt(
            personId,
            { ...input, requestId, status: "open" },
            workspaceId,
          ),
      things,
    );
    if (saved) close("money");
  };
  return (
    <FormDialog
      busy={busy}
      dirty={direction !== "they_owe" || regular}
      onClose={() => close()}
      onSave={(fields) => void save(fields)}
      problem={problem}
      title="Money owed"
    >
      <MoneyFields direction={direction} onDirection={setDirection}>
        <div aria-label="How often" className="choices" role="group">
          <ChoiceChip on={!regular} onChoose={() => setRegular(false)}>
            Once
          </ChoiceChip>
          <ChoiceChip on={regular} onChoose={() => setRegular(true)}>
            Again and again
          </ChoiceChip>
        </div>
        {regular ? <RuleFields today={today} /> : null}
      </MoneyFields>
    </FormDialog>
  );
}

/** Every time a debt was settled; it may have been opened again since. */
async function readSettlements(
  personId: string,
  debtId: string,
  workspaceId: string,
): Promise<ApiResult<readonly DebtSettlement[]>> {
  const settlements: DebtSettlement[] = [];
  let cursor: string | undefined;
  do {
    const answer = await listDebtSettlements(
      personId,
      debtId,
      workspaceId,
      cursor ? { cursor } : {},
    );
    if (!answer.ok) return answer;
    settlements.push(...answer.value.settlements);
    cursor = answer.value.nextCursor;
  } while (cursor);
  return { ok: true, value: settlements };
}

/** Opens once it is known whether it was ever settled. */
function OwedDialog({ debt }: { readonly debt: Debt }) {
  const { close, member: { workspaceId }, personId } = usePerson();
  const { data, status } = useApi(
    useCallback(
      () => readSettlements(personId, debt.id, workspaceId),
      [debt.id, personId, workspaceId],
    ),
  );
  useClosing(status === "problem" || status === "unavailable", () => {
    toast("That didn’t open. Try again.", "error");
    close();
  });
  return data ? <OwedForm debt={debt} settlements={data} /> : null;
}

/** A debt there is. Once it was settled its amount stays as it was. */
function OwedForm(
  { debt, settlements }: {
    readonly debt: Debt;
    readonly settlements: readonly DebtSettlement[];
  },
) {
  const { archived, close, member, personId, today } = usePerson();
  const { workspaceId } = member;
  const { busy, problem, refuse, write } = useWrite();
  const [direction, setDirection] = useState(debt.direction);
  const locked = archived || debt.status !== "open" || settlements.length > 0;
  const save = async (fields: FormData) => {
    if (locked) return close();
    const money = readMoney(fields, member.locale);
    if ("problem" in money) return refuse(money.problem);
    const saved = await write(
      () =>
        changeDebt(personId, debt.id, {
          ...money,
          direction,
          expectedUpdatedAt: debt.updatedAt,
          reason: textOf(fields, "reason") || null,
        }, workspaceId),
      things,
    );
    if (saved) close("money");
  };
  const lost = [
    ...(settlements.length > 0 ? ["How it was settled goes with it."] : []),
    ...(debt.recurringDebtId
      ? ["The next ones are still added when they are due."]
      : []),
    "This can’t be undone.",
  ];
  return (
    <FormDialog
      busy={busy}
      dirty={direction !== debt.direction}
      onClose={() => close()}
      onSave={(fields) => void save(fields)}
      problem={problem}
      remove={archived ? undefined : {
        detail: lost.join(" "),
        label: "Delete",
        onRemove: () =>
          void write(
            () => deleteDebt(personId, debt.id, workspaceId),
            things,
          ).then((gone) => gone && close("money")),
        question: `Delete ${
          moneyWords(debt.amount, debt.currencyCode, member.locale)
        }${debt.reason ? ` for “${debt.reason}”` : ""}?`,
      }}
      saveLabel={locked ? "Done" : "Save"}
      title="Money owed"
    >
      {locked ? <Owed debt={debt} /> : (
        <MoneyFields
          direction={direction}
          onDirection={setDirection}
          record={debt}
        />
      )}
      {settlements.length > 0
        ? (
          <ul className="settlements">
            {settlements.map((one) => (
              <li key={one.id}>
                <b>
                  Settled {shortDate(
                    dayOf(one.settledAt, member.effectiveTimezone),
                    today,
                    member.locale,
                  )}
                </b>
                {one.reason ? <p>{one.reason}</p> : null}
                {one.photoFileId && one.photoAvailable
                  ? (
                    <a href={personFileContentUrl(personId, one.photoFileId)}>
                      {one.photoFilename ?? "Photo"}
                    </a>
                  )
                  : one.photoFilename
                  ? (
                    <p className="quiet">
                      The photo “{one.photoFilename}” isn’t here any more.
                    </p>
                  )
                  : null}
              </li>
            ))}
          </ul>
        )
        : null}
    </FormDialog>
  );
}

function Owed({ debt }: { readonly debt: Debt }) {
  const { firstName, member } = usePerson();
  const amount = moneyWords(debt.amount, debt.currencyCode, member.locale);
  const open = debt.status === "open";
  return (
    <p>
      {debt.direction === "i_owe"
        ? `You ${open ? "owe" : "owed"} ${firstName} ${amount}`
        : `${firstName} ${open ? "owes" : "owed"} you ${amount}`}
      {debt.reason ? ` for “${debt.reason}”` : ""}.
      {debt.status === "cancelled" ? " It is no longer owed." : ""}
    </p>
  );
}

/** Takes a gift out of what still matters, which has no way back. */
export function ArchiveGift({ gift }: { readonly gift: Gift }) {
  const { close, member: { workspaceId }, personId } = usePerson();
  const { busy, problem, write } = useWrite();
  return (
    <ConfirmDialog
      busy={busy}
      confirmLabel="Archive gift"
      onCancel={() => close()}
      onConfirm={() =>
        void write(
          () => changeGiftStatus(personId, gift.id, "archived", workspaceId),
          things,
        ).then((gone) => gone && close("money"))}
      open
      problem={problem}
      title={`Archive “${gift.name}”?`}
    >
      It goes to what is settled or archived, and can’t be brought back from
      there.
    </ConfirmDialog>
  );
}

/** The debt as the page has it now: it may have been read again meanwhile. */
function useDebt(opened: Debt): Debt {
  return useMoney()?.debts.find(({ id }) => id === opened.id) ?? opened;
}

/** Lets go of money nobody paid back, which has no way back either. */
export function CancelDebt({ debt: opened }: { readonly debt: Debt }) {
  const { close, member: { locale, workspaceId }, personId } = usePerson();
  const { busy, problem, write } = useWrite();
  const debt = useDebt(opened);
  return (
    <ConfirmDialog
      busy={busy}
      confirmLabel="No longer owed"
      onCancel={() => close()}
      onConfirm={() =>
        void write(
          () =>
            changeDebtStatus(
              personId,
              debt.id,
              { expectedUpdatedAt: debt.updatedAt, status: "cancelled" },
              workspaceId,
            ),
          things,
        ).then((gone) => gone && close("money"))}
      open
      problem={problem}
      title={`Is ${
        moneyWords(debt.amount, debt.currencyCode, locale)
      } no longer owed?`}
    >
      It goes to what is settled or archived, and can’t be opened again. If it
      was paid back, settle it instead.
    </ConfirmDialog>
  );
}

export function SettleDialog({ debt: opened }: { readonly debt: Debt }) {
  const { close, member, personId } = usePerson();
  const { workspaceId } = member;
  const { busy, problem, refuse, write } = useWrite();
  const debt = useDebt(opened);
  // The photo is kept once, also when the rest has to be tried again.
  const [chosen, setChosen] = useState<{ file: File; kept?: PersonFile }>();
  const save = async (fields: FormData) => {
    let photo = chosen?.kept;
    if (chosen && !photo) {
      const { file } = chosen;
      if (file.size > FILE_LIMIT) return refuse(TOO_LARGE);
      const sent = await write(
        () =>
          uploadPersonFile(
            personId,
            {
              file,
              kind: "photo",
              title: debt.reason?.slice(0, 200) ?? "Receipt",
            },
            workspaceId,
          ),
        { ...things, unkeyed: true },
      );
      if (!sent) return;
      photo = sent.file;
      setChosen({ file, kept: photo });
    }
    if (photo && photo.status !== "available") {
      return refuse(
        "The photo didn’t pass the safety check, so this isn’t settled yet. Choose another one, or settle it without.",
      );
    }
    const { note } = filled(fields, ["note"]);
    const saved = await write(
      () =>
        changeDebtStatus(personId, debt.id, {
          expectedUpdatedAt: debt.updatedAt,
          ...(photo ? { settlementPhotoFileId: photo.fileId } : {}),
          ...(note ? { settlementReason: note } : {}),
          status: "settled",
        }, workspaceId),
      things,
    );
    if (saved) close("money");
  };
  return (
    <FormDialog
      busy={busy}
      onClose={() => close()}
      onSave={(fields) => void save(fields)}
      problem={problem}
      saveLabel="Settle"
      title={`Settle ${
        moneyWords(debt.amount, debt.currencyCode, member.locale)
      }`}
    >
      <Owed debt={debt} />
      <label>
        How it was settled
        <input maxLength={10_000} name="note" placeholder="Paid back in cash" />
      </label>
      <label>
        Photo of a receipt
        <input
          accept={PICTURES}
          onChange={(event) => {
            const file = event.target.files?.[0];
            setChosen(file && { file });
          }}
          type="file"
        />
      </label>
    </FormDialog>
  );
}

interface RuleDays {
  readonly dayOfMonth: number;
  readonly endsOn: string;
  readonly intervalMonths: number;
  readonly startsOn: string;
}

function readRule(fields: FormData): RuleDays | { readonly problem: string } {
  const intervalMonths = Number(textOf(fields, "months"));
  const dayOfMonth = Number(textOf(fields, "dayOfMonth"));
  const startsOn = textOf(fields, "startsOn");
  const endsOn = textOf(fields, "endsOn");
  if (
    !Number.isInteger(intervalMonths) || intervalMonths < 1 ||
    intervalMonths > 120
  ) return { problem: "Choose how many months, from 1 to 120." };
  if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
    return { problem: "Choose a day of the month, from 1 to 31." };
  }
  if (!startsOn) return { problem: "Choose the day it starts." };
  if (endsOn && endsOn < startsOn) {
    return { problem: "It ends before it starts. Check the two days." };
  }
  return { dayOfMonth, endsOn, intervalMonths, startsOn };
}

function RuleFields(
  { rule, today }: {
    readonly rule?: RecurringDebt | undefined;
    readonly today: string;
  },
) {
  return (
    <>
      <div className="form-line">
        <label>
          Every how many months
          <input
            defaultValue={rule?.intervalMonths ?? 1}
            inputMode="numeric"
            maxLength={3}
            name="months"
          />
        </label>
        <label>
          On which day of the month
          <input
            defaultValue={rule?.dayOfMonth ?? Number(today.slice(8))}
            inputMode="numeric"
            maxLength={2}
            name="dayOfMonth"
          />
        </label>
      </div>
      <p className="hint">In a shorter month it is the last day.</p>
      <div className="form-line">
        <label>
          From
          <input
            defaultValue={rule?.startsOn ?? today}
            name="startsOn"
            type="date"
          />
        </label>
        <label>
          Until, if it ends
          <input defaultValue={rule?.endsOn} name="endsOn" type="date" />
        </label>
      </div>
    </>
  );
}

export function RuleDialog({ rule: opened }: { readonly rule: RecurringDebt }) {
  const { close, member, personId, today } = usePerson();
  const { workspaceId } = member;
  const { busy, problem, refuse, write } = useWrite();
  const rule = useMoney()?.recurringDebts.find(({ id }) => id === opened.id) ??
    opened;
  const [direction, setDirection] = useState(rule.direction);
  const save = async (fields: FormData, active = rule.active) => {
    const money = readMoney(fields, member.locale);
    if ("problem" in money) return refuse(money.problem);
    const days = readRule(fields);
    if ("problem" in days) return refuse(days.problem);
    const saved = await write(
      () =>
        updateRecurringDebt(personId, rule.id, {
          ...money,
          ...days,
          active,
          direction,
          endsOn: days.endsOn || null,
          expectedUpdatedAt: rule.updatedAt,
          reason: textOf(fields, "reason") || null,
        }, workspaceId),
      things,
    );
    if (saved) close("money");
  };
  return (
    <FormDialog
      busy={busy}
      dirty={direction !== rule.direction}
      onClose={() => close()}
      onSave={(fields) => void save(fields)}
      problem={problem}
      remove={{
        detail: "What it has added so far stays.",
        label: "Delete",
        onRemove: () =>
          void write(
            () => deleteRecurringDebt(personId, rule.id, workspaceId),
            things,
          ).then((gone) => gone && close("money")),
        question: "Stop this and delete it?",
      }}
      title="Money owed again and again"
    >
      <MoneyFields
        direction={direction}
        onDirection={setDirection}
        record={rule}
      >
        <RuleFields rule={rule} today={today} />
      </MoneyFields>
      <div>
        <button
          className="add-more"
          disabled={busy}
          onClick={(event) =>
            // What was typed is saved with it, not dropped.
            void save(new FormData(event.currentTarget.form!), !rule.active)}
          type="button"
        >
          <Icon path={clockIcon} />
          {rule.active ? "Pause it" : "Start it again"}
        </button>
      </div>
    </FormDialog>
  );
}
