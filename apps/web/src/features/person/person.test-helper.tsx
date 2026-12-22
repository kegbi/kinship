/** Test support: the page of one person, with an API that answers for them. */

import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  ImportantDate,
  PersonProfileIdentity,
  PersonProfileSummary,
  PersonRail,
  PersonReady,
  PersonTimelineItem,
  ProfileFactOption,
  ProfileFactRecord,
  ProfileFactSection,
  ProfileFactValueBySection,
  RelationshipWithDisplay,
  SessionContext,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { memberOf } from "../../lib/member.ts";
import { type ApiRoutes, jsonResponse, stubApi } from "../../testing/api.ts";
import {
  ids,
  personIdentity,
  revision,
  workspaceSession,
} from "../../testing/fixtures.ts";
import { drawShell, element, renderIsland } from "../../testing/render.tsx";
import { TOAST_REGION } from "../../testing/shell.ts";
// The page fetches these at the first click; no test has to wait for that.
import "../../components/ui/action-menu.tsx";
import "./composer.tsx";
import "./dialogs/person-dialogs.tsx";
import "./filter-menu.tsx";
import { PersonPage } from "./person-page.tsx";

/** A part of the page that came. */
export const ready = <Value,>(value: Value) => ({
  status: "ready" as const,
  value,
});

/** The records of one kind of detail, as the page reads them. */
export function facts(
  ...records: readonly ProfileFactRecord[]
): { readonly status: "ready"; readonly value: ProfileFactSection } {
  return ready({
    options: [],
    personUpdatedAt: revision,
    records,
    status: "ready",
  });
}

/** One detail, saved before; `selectedOptions` names what it points to. */
export function fact<Section extends keyof ProfileFactValueBySection>(
  section: Section,
  id: string,
  value: Omit<ProfileFactValueBySection[Section], "section">,
  selectedOptions?: readonly ProfileFactOption[],
): ProfileFactRecord {
  return {
    id,
    section,
    ...(selectedOptions ? { selectedOptions } : {}),
    updatedAt: revision,
    value: { ...value, section },
  } as ProfileFactRecord;
}

/** A day of hers; what `known` leaves out is not known. */
export function dated(
  id: string,
  kind: ImportantDate["kind"],
  known: Partial<ImportantDate>,
): ImportantDate {
  return {
    createdAt: revision,
    id,
    isAgeBased: false,
    isYearApproximate: false,
    kind,
    personId: ids.person,
    precision: "unknown",
    scheduling: "not-schedulable",
    updatedAt: revision,
    ...known,
  };
}

/** Somebody who is `label` to Ada; `reversed` when it was written from them. */
export function relative(
  id: string,
  name: string,
  label: string,
  { reversed = false, typeId = id }: {
    readonly reversed?: boolean;
    readonly typeId?: string;
  } = {},
): RelationshipWithDisplay {
  return {
    createdAt: revision,
    display: { label, name, personId: id, relationshipId: id },
    forwardLabel: label,
    fromPersonId: reversed ? id : ids.person,
    id,
    relationshipTypeArchived: false,
    relationshipTypeId: typeId,
    reverseLabel: label,
    status: "active",
    toPersonId: reversed ? ids.person : id,
    updatedAt: revision,
  };
}

/** Everything the page knows, with nothing written in it yet. */
export function personRail(overrides: Partial<PersonRail> = {}): PersonRail {
  return {
    "contact-methods": facts(),
    addresses: facts(),
    "first-meeting": facts(),
    "food-preferences": facts(),
    "important-dates": ready({ dates: [], status: "ready" }),
    notes: ready({ items: [], status: "ready" }),
    pets: facts(),
    relationships: ready({
      list: { relationships: [], status: "ready" },
      types: { options: [], selected: [], status: "ready" },
    }),
    reminders: ready({ cadences: [], reminders: [], status: "ready" }),
    tags: facts(),
    tasks: ready({ items: [], status: "ready" }),
    work: facts(),
    ...overrides,
  };
}

/** Ada, whom nothing is written about yet. */
export function personReady(
  overrides: {
    readonly archived?: boolean;
    readonly genderOptions?: PersonReady["genderOptions"];
    readonly person?: Partial<PersonProfileIdentity>;
    readonly rail?: Partial<PersonRail>;
    readonly summary?: Partial<PersonProfileSummary>;
  } = {},
): PersonReady {
  return {
    dueInformation: { detail: "", openTaskCount: 0, status: "ready" },
    ...(overrides.genderOptions
      ? { genderOptions: overrides.genderOptions }
      : {}),
    person: personIdentity(overrides.person),
    rail: personRail(overrides.rail),
    status: overrides.archived ? "archived" : "ready",
    summary: {
      primaryContactMethods: [],
      recordCounts: { debts: 0, files: 0, gifts: 0 },
      relationshipCounts: [],
      sectionCounts: [],
      ...overrides.summary,
    },
  };
}

/** Where the API keeps everything about her. */
export const PATH = `/api/v1/people/${ids.person}`;
/** What the page asks for: the person, their history, and that it was seen. */
export const PERSON = `GET ${PATH}`;
export const TIMELINE = `GET ${PATH}/timeline`;

/**
 * Opens the page and waits until all of it is there. `answer` is asked again
 * for every read, so a test can change what the server knows in between.
 */
export async function openPerson(
  options: {
    readonly answer?: () => PersonReady;
    readonly history?: () => readonly PersonTimelineItem[];
    readonly role?: SessionContext["member"]["role"];
    readonly routes?: ApiRoutes;
    readonly section?: string;
  } = {},
) {
  const { answer = () => personReady(), history = () => [] } = options;
  const api = stubApi({
    ...options.routes,
    [PERSON]: () => jsonResponse(answer()),
    [TIMELINE]: () => jsonResponse({ items: history(), status: "ready" }),
    [`POST /api/v1/people/${ids.person}/view`]: jsonResponse({
      status: "recorded",
    }),
  });
  const member = memberOf(
    workspaceSession({
      member: { id: ids.member, role: options.role ?? "owner" },
    }),
  );
  drawShell(TOAST_REGION);
  await renderIsland(
    <PersonPage
      member={member}
      personId={ids.person}
      section={options.section}
    />,
  );
  await waitFor(() => element("[data-person-ready][data-settled]"));
  const user = userEvent.setup();
  return {
    api,
    /** Opens the menu called `menu` and chooses `item` in it. */
    choose: async (menu: string | RegExp, item: string | RegExp) => {
      await user.click(screen.getByRole("button", { name: menu }));
      await user.click(await screen.findByRole("menuitem", { name: item }));
    },
    /** Writes `text` into `field` at once, in place of what is there. */
    fill: async (field: HTMLElement, text: string) => {
      await user.clear(field);
      await user.click(field);
      await user.paste(text);
    },
    /** The bodies sent as `"METHOD /path"`, in order. */
    sent: (line: string) =>
      api.requests()
        .filter(({ method, url }) => `${method} ${url.pathname}` === line)
        .map(({ body }) => body as Record<string, unknown>),
    user,
  };
}
