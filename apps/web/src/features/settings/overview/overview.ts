/**
 * What each setting is now, said beside its name on the settings overview.
 * One read answers for every page. Without it the rows have no value and
 * still lead where they lead, so a failure says nothing. No React: the
 * overview is a static page.
 */

import {
  getSettingsOverview,
  type SettingsOverview,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { loadMember, type Member, todayOf } from "../../../lib/member.ts";
import { agoWords, clockTime, dayOf, sentence } from "../../../lib/when.ts";
import { languageName } from "../shared/language.ts";
import { fileCount, formatBytes } from "../storage/storage-settings.ts";

const COUNTS = ["", "One", "Two", "Three", "Four", "Five", "Six"];

/** "26 relationships", never parted by the end of a line. */
function count(number: number, one: string): string {
  return `${number}\u00a0${one}${number === 1 ? "" : "s"}`;
}

/** "US dollars". */
function currencyName(code: string): string {
  return new Intl.NumberFormat("en", {
    currency: code,
    currencyDisplay: "name",
    style: "currency",
  }).formatToParts(2).find(({ type }) => type === "currency")!.value;
}

/** "Buenos Aires time": a zone by its city, as people name it. */
function zoneName(zone: string): string {
  return zone.includes("/")
    ? `${zone.slice(zone.lastIndexOf("/") + 1).replaceAll("_", " ")} time`
    : zone;
}

/** Each page's value by its page ID; what the role may not read has none. */
export function overviewValues(
  overview: SettingsOverview,
  member: Member,
): Readonly<Record<string, string | undefined>> {
  const { files, lists, members, preferences, profile, workspace } = overview;
  const ago = (instant: string) =>
    agoWords(dayOf(instant, member.effectiveTimezone), todayOf(member));
  const reminders = `reminders at ${
    clockTime(`1970-01-01T${workspace.defaultReminderTime}Z`, {
      effectiveTimezone: "UTC",
      locale: member.locale,
    })
  }`;
  return {
    "settings.api-access": overview.apiTokens === undefined
      ? undefined
      : overview.apiTokens === 0
      ? "No tokens"
      : count(overview.apiTokens, "token"),
    "settings.export": members &&
      `Last export: ${
        overview.lastExportAt ? ago(overview.lastExportAt) : "never"
      }`,
    "settings.import": overview.lastImportAt &&
      `Last import: ${ago(overview.lastImportAt)}`,
    "settings.members": members && [
      members.active === 1 ? "Only you" : `${members.active} people`,
      members.invited > 0 && `${members.invited} invited`,
    ].filter(Boolean).join(", "),
    "settings.personalization": [
      count(lists.tags, "tag"),
      count(lists.contactMethodTypes, "contact type"),
      count(lists.relationshipTypes, "relationship"),
    ].join(", "),
    "settings.preferences": [
      languageName(preferences.locale) ?? preferences.locale,
      zoneName(preferences.timezone),
      preferences.measurementSystem,
    ].filter(Boolean).join(", "),
    "settings.profile": [profile.name, profile.email].filter(Boolean).join(
      ", ",
    ),
    "settings.security": `${COUNTS[overview.sessions] ?? overview.sessions} ${
      overview.sessions === 1 ? "session" : "sessions"
    }`,
    "settings.storage": files &&
      (files.count === 0
        ? "No files yet"
        : `${fileCount(files.count)}, ${
          formatBytes(files.bytes, member.locale)
        }`),
    "settings.workspace": sentence(
      workspace.defaultCurrency
        ? `${currencyName(workspace.defaultCurrency)}, ${reminders}`
        : reminders,
    ),
  };
}

/** Fills the rows `pages/app/settings/index.astro` drew. */
export async function mountSettingsOverview(): Promise<void> {
  const member = await loadMember();
  if (!member) return;
  const read = await getSettingsOverview(member.workspaceId)
    .catch(() => undefined);
  if (!read?.ok) return;
  const values = overviewValues(read.value, member);
  for (
    const place of document.querySelectorAll<HTMLElement>(
      "[data-settings-value]",
    )
  ) {
    const value = values[place.dataset.settingsValue!];
    if (value) place.textContent = value;
  }
}
