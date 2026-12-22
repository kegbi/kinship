/**
 * What "Find a setting" can find: every settings page, and the single settings
 * on it, so that "theme" or "time zone" leads to the control itself.
 * `pages/app/settings/index.astro` draws every entry once, hidden, and
 * `mountSettingsSearch` (`app-shell.ts`) shows the ones a query matches.
 */

import {
  LIST_SECTIONS,
  sectionHref,
} from "../features/settings/personalization/sections.ts";
import {
  DANGER_ZONE,
  groups,
  type SettingsAccess,
  type SettingsDestination,
} from "./settings-destinations.ts";

export interface SettingsSearchEntry {
  /** The least role it takes: that of its page. */
  readonly access: SettingsAccess;
  readonly href: string;
  readonly label: string;
  /** The page it is on; a page itself has none. */
  readonly page?: string;
  /** What else someone may call it. */
  readonly words: string;
}

/** A setting: its name on the page, what else it is called, and its control. */
type Setting = readonly [label: string, words: string, id: string];

const PAGES: Readonly<
  Record<
    string,
    { readonly settings?: readonly Setting[]; readonly words: string }
  >
> = {
  "settings.profile": {
    settings: [
      ["Name", "first last", "first-name"],
      ["Email", "address sign in log in", "email"],
      ["Leave this workspace", "quit membership", "leave-workspace"],
      ["Delete your account", "remove close erase", "delete-account"],
    ],
    words: "account",
  },
  "settings.preferences": {
    settings: [
      ["Theme", "appearance dark light mode colours colors night", "theme"],
      ["Page width", "wide full narrow layout fluid", "page-width"],
      ["Language", "locale region date format", "language"],
      ["Time zone", "timezone clock", "time-zone"],
      ["Temperature", "celsius fahrenheit weather", "temperature"],
      ["Measurements", "units metric imperial", "measurements"],
      ["Currency", "money", "currency"],
      ["Sort people by", "order sorting contacts", "sort-people"],
      ["Show names as", "order given family nickname display", "show-names"],
      ["Reminders", "email notifications delivery", "reminders"],
      ["Daily digest", "summary email time", "daily-digest"],
      [
        "Calendar feed",
        "ical ics subscribe subscription",
        "calendar-feed-heading",
      ],
    ],
    words: "display formats",
  },
  "settings.security": {
    words: "sessions devices browsers sign out log out",
  },
  "settings.workspace": {
    settings: [
      ["Workspace name", "rename title", "workspace-name"],
      ["Short name", "slug address url", "short-name"],
      ["Default language", "locale region", "default-language"],
      ["Default time zone", "timezone clock", "default-time-zone"],
      ["Default currency", "money", "default-currency"],
      ["Default reminder time", "notifications hour", "default-reminder-time"],
    ],
    words: "workspace defaults",
  },
  "settings.members": {
    settings: [
      ["Invite someone", "invitation add user member", "invite"],
    ],
    words: "people team roles owner admin permissions invitations suspend",
  },
  "settings.personalization": {
    words: "customize personalization options types",
  },
  "settings.import": {
    words: "upload monica sql vcard vcf csv google outlook contacts migrate",
  },
  "settings.export": { words: "download backup copy data" },
  "settings.storage": { words: "files photos documents usage space room" },
  "settings.audit": { words: "audit log changes activity who" },
  "settings.integrations": { words: "carddav caldav dav sync connect" },
  "settings.api-access": { words: "tokens mcp developer" },
  [DANGER_ZONE.id]: { words: "danger erase wipe clear remove data" },
};

/** Everything one page answers for: itself, then what is on it. */
function entriesOf(
  { access, href, id, label: page }: SettingsDestination,
): readonly SettingsSearchEntry[] {
  const { settings = [], words } = PAGES[id]!;
  return [
    { access, href, label: page, words },
    ...settings.map(([label, words, control]) => ({
      access,
      href: `${href}#${control}`,
      label,
      page,
      words,
    })),
    ...(id === "settings.personalization"
      ? LIST_SECTIONS.map((section) => ({
        access,
        href: sectionHref(section),
        label: section.label,
        page,
        words: section.id.replaceAll("-", " "),
      }))
      : []),
  ];
}

export const SETTINGS_SEARCH_INDEX: readonly SettingsSearchEntry[] = groups
  .flatMap(({ destinations }) => destinations)
  .flatMap((page) =>
    page.id === "settings.workspace"
      ? [...entriesOf(page), ...entriesOf(DANGER_ZONE)]
      : entriesOf(page)
  );
