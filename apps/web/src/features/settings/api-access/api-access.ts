/**
 * What a token may do, in words: every permission by area, the two ready-made
 * choices, what a token's row says about its own, and how an AI assistant is
 * set up to use one. The public API and assistant guides read the same list.
 */

import type { ApiTokenScope } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { sentence } from "../../../lib/when.ts";

/** The areas permissions are grouped by, in the order they are shown. */
export const API_TOKEN_SCOPE_GROUPS = [
  { id: "people", title: "People" },
  { id: "relationships", title: "Relationships" },
  { id: "interactions", title: "Notes and contact" },
  { id: "planning", title: "Tasks and reminders" },
  { id: "journal", title: "Journal" },
  { id: "gifts", title: "Gifts and debts" },
  { id: "files", title: "Files" },
  { id: "overview", title: "Search and Today" },
  { id: "vocabularies", title: "Lists and labels" },
] as const;

export type ScopeGroupId =
  | (typeof API_TOKEN_SCOPE_GROUPS)[number]["id"]
  | "other";

/** `unknown`: the server offers it, and this list does not describe it yet. */
export type ScopeAccess = "read" | "write" | "unknown";

/** Why a permission deserves a second look. */
export type ScopeCaution =
  | "destructive"
  | "broad"
  | "financial"
  | "administrative";

export interface ScopeChoice {
  readonly scope: string;
  readonly label: string;
  readonly detail: string;
  readonly group: ScopeGroupId;
  readonly access: ScopeAccess;
  readonly caution?: ScopeCaution;
}

interface KnownScope extends Omit<ScopeChoice, "scope" | "access"> {
  readonly access: "read" | "write";
}

/**
 * Keyed by scope, so the compiler refuses one without a description. No
 * permission implies another, and the words say where one stops. Within an
 * area, reading comes before changing.
 */
const SCOPES = {
  "people:read": {
    access: "read",
    detail: "The list of people, with their names and tags.",
    group: "people",
    label: "Read people",
  },
  "people:profile:read": {
    access: "read",
    detail:
      "What a person’s page says about them: contact details, work, dates, life events, and what can be chosen there.",
    group: "people",
    label: "Read person profiles",
  },
  "people:write": {
    access: "write",
    detail:
      "Add, rename, star, archive, and restore people, and change what their page says about them. Not delete or merge them.",
    group: "people",
    label: "Edit people",
  },
  "people:delete": {
    access: "write",
    caution: "destructive",
    detail: "Delete a person for good, with everything written about them.",
    group: "people",
    label: "Delete people",
  },
  "people:merge": {
    access: "write",
    caution: "destructive",
    detail: "Find people who are here twice, and make two into one for good.",
    group: "people",
    label: "Merge people",
  },
  "relationships:read": {
    access: "read",
    detail: "Who is whose partner, parent, or friend, and the kinds there are.",
    group: "relationships",
    label: "Read relationships",
  },
  "relationships:write": {
    access: "write",
    detail: "Add, change, and remove relationships between people.",
    group: "relationships",
    label: "Edit relationships",
  },
  "interactions:read": {
    access: "read",
    detail:
      "Notes, activities, calls, and conversations with a person, and the activity report.",
    group: "interactions",
    label: "Read interactions",
  },
  "interactions:create": {
    access: "write",
    detail:
      "Write down new notes, activities, calls, and conversations. Not read, change, or delete earlier ones.",
    group: "interactions",
    label: "Record interactions",
  },
  "interactions:write": {
    access: "write",
    detail:
      "Change and delete earlier notes, activities, calls, and conversations. Not add new ones.",
    group: "interactions",
    label: "Edit interactions",
  },
  "tasks:read": {
    access: "read",
    detail: "The list of tasks and the details of each.",
    group: "planning",
    label: "Read tasks",
  },
  "reminders:read": {
    access: "read",
    detail: "The reminders about a person.",
    group: "planning",
    label: "Read reminders",
  },
  "tasks:create": {
    access: "write",
    detail: "Add new tasks. Not read or change the ones that are there.",
    group: "planning",
    label: "Create tasks",
  },
  "tasks:write": {
    access: "write",
    detail:
      "Change, complete, reopen, and delete tasks that are there. Not read or add any.",
    group: "planning",
    label: "Edit and complete tasks",
  },
  "reminders:write": {
    access: "write",
    detail:
      "Add, pause, resume, change, and delete reminders, and set how often to keep in touch.",
    group: "planning",
    label: "Edit reminders",
  },
  "journal:read": {
    access: "read",
    detail: "Journal entries, how days were rated, and the activities on them.",
    group: "journal",
    label: "Read journal",
  },
  "journal:write": {
    access: "write",
    detail:
      "Write, change, and delete journal entries and day ratings, everyone’s and not only yours.",
    group: "journal",
    label: "Edit journal",
  },
  "gifts:read": {
    access: "read",
    caution: "financial",
    detail: "A person’s gifts and debts, and what was paid back.",
    group: "gifts",
    label: "Read gifts and debts",
  },
  "gifts:write": {
    access: "write",
    caution: "financial",
    detail:
      "Add, change, and delete gifts and debts, and record what was paid back.",
    group: "gifts",
    label: "Edit gifts and debts",
  },
  "files:read": {
    access: "read",
    detail: "See which files and photos a person has, and download them.",
    group: "files",
    label: "Read files",
  },
  "files:write": {
    access: "write",
    detail: "Upload files to a person, and delete them for good.",
    group: "files",
    label: "Edit files",
  },
  "search:read": {
    access: "read",
    caution: "broad",
    detail:
      "Search people, notes, activities, journal entries, and tasks, whatever else is allowed.",
    group: "overview",
    label: "Search the workspace",
  },
  "today:read": {
    access: "read",
    caution: "broad",
    detail:
      "All of Today: who is due for contact, reminders, dates, tasks, favorite notes, and what happened lately, whatever else is allowed.",
    group: "overview",
    label: "Read Today",
  },
  "vocabularies:read": {
    access: "read",
    detail:
      "The kinds of relationships, activities, contact details, and the other lists in settings.",
    group: "vocabularies",
    label: "Read lists and labels",
  },
  "vocabularies:write": {
    access: "write",
    caution: "administrative",
    detail: "Add, rename, and remove entries of those lists.",
    group: "vocabularies",
    label: "Edit lists and labels",
  },
} as const satisfies Record<ApiTokenScope, KnownScope>;

export const API_TOKEN_SCOPE_CHOICES: readonly (ScopeChoice & {
  readonly scope: ApiTokenScope;
})[] = Object.entries(SCOPES).map(([scope, choice]) => ({
  scope: scope as ApiTokenScope,
  ...choice,
}));

const KNOWN = new Map<string, ScopeChoice>(
  API_TOKEN_SCOPE_CHOICES.map((choice) => [choice.scope, choice]),
);

/** Shown by its own name, never hidden. */
function unknownScope(scope: string): ScopeChoice {
  return {
    access: "unknown",
    detail:
      "New, and not described here yet. Look it up in the API reference first.",
    group: "other",
    label: scope,
    scope,
  };
}

export function cautionText(caution: ScopeCaution): string {
  switch (caution) {
    case "destructive":
      return "Can’t be undone.";
    case "broad":
      return "Shows things from several areas.";
    case "financial":
      return "About money.";
    case "administrative":
      return "Owners and admins only.";
  }
}

export function scopeLabel(scope: string): string {
  return KNOWN.get(scope)?.label ?? scope;
}

export interface ScopeGroup {
  readonly id: ScopeGroupId;
  readonly title: string;
  readonly choices: readonly ScopeChoice[];
}

/**
 * The permissions the server offers, by area, without areas that have none.
 * The guides, which ask no server, pass nothing and get every one.
 */
export function scopeGroups(
  offered: readonly string[] | undefined,
): readonly ScopeGroup[] {
  const shown = offered === undefined
    ? API_TOKEN_SCOPE_CHOICES
    : API_TOKEN_SCOPE_CHOICES.filter(({ scope }) => offered.includes(scope));
  const groups: ScopeGroup[] = API_TOKEN_SCOPE_GROUPS.map(({ id, title }) => ({
    choices: shown.filter((choice) => choice.group === id),
    id,
    title,
  }));
  groups.push({
    choices: (offered ?? []).filter((scope) => !KNOWN.has(scope)).map(
      unknownScope,
    ),
    id: "other",
    title: "Other",
  });
  return groups.filter(({ choices }) => choices.length > 0);
}

export interface ScopePreset {
  readonly id: "read-only" | "full";
  readonly label: string;
  readonly detail: string;
  readonly scopes: readonly ApiTokenScope[];
}

/** No ready-made choice allows what cannot be undone or needs an admin. */
const deliberate = (choice: ScopeChoice) =>
  choice.caution === "destructive" || choice.caution === "administrative";

export const SCOPE_PRESETS: readonly ScopePreset[] = [
  {
    detail: "Sees everything in this workspace and changes nothing.",
    id: "read-only",
    label: "Read everything",
    scopes: API_TOKEN_SCOPE_CHOICES.filter(({ access }) => access === "read")
      .map(({ scope }) => scope),
  },
  {
    detail:
      "Also adds, changes, and deletes notes, tasks, and the rest. Can’t delete or merge people, or change lists and labels.",
    id: "full",
    label: "Read and change almost everything",
    scopes: API_TOKEN_SCOPE_CHOICES.filter((choice) => !deliberate(choice))
      .map(({ scope }) => scope),
  },
];

/**
 * What a token may do, in one line: the widest ready-made choice it covers,
 * then whatever it may do beyond that.
 */
export function mayDo(scopes: readonly string[]): string {
  const covered = SCOPE_PRESETS.findLast((preset) =>
    preset.scopes.every((scope) => scopes.includes(scope))
  );
  const beyond = scopes.filter((scope) =>
    !(covered?.scopes as readonly string[] | undefined)?.includes(scope)
  );
  const words = [
    ...(covered ? [covered.label] : []),
    ...beyond.map(scopeLabel),
  ].map((label) => label.charAt(0).toLowerCase() + label.slice(1));
  return sentence(
    new Intl.ListFormat("en", { type: "conjunction" }).format(words),
  );
}

/** Stands where the token goes until there is one. */
export const TOKEN_PLACEHOLDER = "<your-api-token>";

/** Where an assistant connects to the Kinship at `origin`. */
export function mcpEndpoint(origin: string): string {
  return `${origin}/api/v1/mcp`;
}

export interface AgentConfigurations {
  readonly claudeCode: string;
  readonly json: string;
}

/** Each way to set an assistant up, and what its text is called. */
export function configurationBlocks(
  configurations: AgentConfigurations,
): readonly {
  readonly heading: string;
  readonly name: string;
  readonly text: string;
}[] {
  return [
    {
      heading: "Claude Code",
      name: "Claude Code command",
      text: configurations.claudeCode,
    },
    {
      heading: "Other assistants",
      name: "JSON configuration",
      text: configurations.json,
    },
  ];
}

/** Ready to paste, with `token` in it when there is one. */
export function agentConfigurations(
  endpoint: string,
  token: string = TOKEN_PLACEHOLDER,
): AgentConfigurations {
  const authorization = `Bearer ${token}`;
  return {
    claudeCode:
      `claude mcp add --transport http kinship ${endpoint} --header "Authorization: ${authorization}"`,
    json: JSON.stringify(
      {
        mcpServers: {
          kinship: {
            type: "http",
            url: endpoint,
            headers: { Authorization: authorization },
          },
        },
      },
      null,
      2,
    ),
  };
}
