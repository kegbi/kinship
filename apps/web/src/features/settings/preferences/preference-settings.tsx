/**
 * What the member chose for themself in this workspace: how it looks, how
 * dates and names are written, and how reminders reach them. The theme is
 * saved the moment it is chosen, through the page's one theme saver; the rest
 * waits for Save. A saved page width is announced to the shell, which follows
 * at once.
 */

import { useEffect, useState } from "react";
import {
  getMemberPreferences,
  type ResolvedMemberPreferences,
  updateMemberPreferences,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { TimezoneSelect } from "@/components/ui/timezone-select.tsx";
import { mountIsland } from "../../../islands/core/index.ts";
import {
  MEMBER_LAYOUT_SAVED_EVENT,
  type MemberLayoutSavedDetail,
} from "../../../lib/app-shell.ts";
import { type Theme, type ThemeSaver, themeSaver } from "../../../lib/theme.ts";
import { updateCachedSessionPreferences } from "../../../lib/workspace-context.ts";
import { CurrencyOptions } from "../form/currency-select.tsx";
import { LanguageField } from "../form/language-field.tsx";
import { Segments } from "../form/segments.tsx";
import {
  Field,
  type FieldsProps,
  NO_SUCH_ZONE,
  noted,
  SettingsForm,
} from "../form/settings-form.tsx";

export const PREFERENCE_SETTINGS_ISLAND = "settings-preferences";

type Preferences = ResolvedMemberPreferences;
type PreferencesInput = Parameters<typeof updateMemberPreferences>[0];
/** The preferences as loaded, with the currencies on offer. */
type PreferenceValues = Preferences & {
  readonly currencyChoices: readonly string[];
};

function preferencesInput(form: HTMLFormElement): PreferencesInput {
  const data = new FormData(form);
  const text = (name: string) => (data.get(name) as string).trim();
  const chosen = <K extends keyof Preferences>(name: K) =>
    text(name) as NonNullable<Preferences[K]>;
  const timezone = text("timezone");
  const currencyCode = text("currencyCode");
  const digestTime = text("digestTime");
  return {
    contactNameOrder: chosen("contactNameOrder"),
    contactSortOrder: chosen("contactSortOrder"),
    ...(currencyCode ? { currencyCode } : {}),
    // An empty time stops the digest rather than keeping the old one.
    digestTime: digestTime ? digestTime.slice(0, 5) : null,
    fluidLayout: text("fluidLayout") === "true",
    locale: text("locale"),
    measurementSystem: chosen("measurementSystem"),
    reminderDelivery: chosen("reminderDelivery"),
    temperatureScale: chosen("temperatureScale"),
    ...(timezone ? { timezone } : {}),
  };
}

/**
 * The theme belongs to a form of its own, which is never sent: it is saved as
 * it is chosen, so it is no unsaved change of the form it stands in.
 */
const THEME_FORM = "theme-form";

function ThemeChoice() {
  const [saver, setSaver] = useState<ThemeSaver | undefined>();
  const [theme, setTheme] = useState<Theme | undefined>();
  useEffect(() => {
    void themeSaver().then((found) => {
      if (!found) return;
      setSaver(found);
      setTheme(found.current());
      // The shell says it when a theme was not saved.
      found.subscribe((event) => setTheme(event.theme));
    });
  }, []);
  return (
    <Segments<Theme>
      id="theme"
      input={(value) => ({
        checked: theme === value,
        disabled: !saver,
        form: THEME_FORM,
        name: "preferred-theme",
        onChange: () => saver?.choose(value),
      })}
      label="Theme"
      options={[["system", "System"], ["light", "Light"], ["dark", "Dark"]]}
    />
  );
}

function Fields({ errors, values }: FieldsProps<PreferenceValues>) {
  return (
    <>
      <section aria-labelledby="appearance" className="settings-group">
        <h2 id="appearance">Appearance</h2>
        <div className="form-line">
          <ThemeChoice />
          <Segments
            id="page-width"
            input={(value) => ({
              defaultChecked: values.fluidLayout === (value === "true"),
              name: "fluidLayout",
            })}
            label="Page width"
            options={[["false", "Normal"], ["true", "Full"]]}
          />
        </div>
      </section>
      <section aria-labelledby="language-and-time" className="settings-group">
        <h2 id="language-and-time">Language and time</h2>
        <div className="form-line">
          <LanguageField
            error={errors.locale}
            id="language"
            name="locale"
            value={values.locale}
          />
          <Field
            error={errors.timezone}
            hint="Leave it empty to use the workspace’s."
            id="time-zone"
            label="Time zone"
          >
            <TimezoneSelect
              defaultValue={values.timezone ?? ""}
              name="timezone"
              {...noted("time-zone")}
            />
          </Field>
        </div>
        <div className="form-line">
          <Field id="temperature" label="Temperature">
            <select
              defaultValue={values.temperatureScale}
              name="temperatureScale"
              {...noted("temperature")}
            >
              <option value="celsius">Celsius</option>
              <option value="fahrenheit">Fahrenheit</option>
            </select>
          </Field>
          <Field id="measurements" label="Measurements">
            <select
              defaultValue={values.measurementSystem}
              name="measurementSystem"
              {...noted("measurements")}
            >
              <option value="metric">Metric</option>
              <option value="imperial">Imperial</option>
            </select>
          </Field>
          <Field error={errors.currencyCode} id="currency" label="Currency">
            <select
              defaultValue={values.currencyCode ?? ""}
              name="currencyCode"
              {...noted("currency")}
            >
              <CurrencyOptions
                choices={values.currencyChoices}
                empty="The workspace’s"
                value={values.currencyCode}
              />
            </select>
          </Field>
        </div>
      </section>
      <section aria-labelledby="names-and-order" className="settings-group">
        <h2 id="names-and-order">Names and order</h2>
        <div className="form-line">
          <Field id="show-names" label="Show names as">
            <select
              defaultValue={values.contactNameOrder}
              name="contactNameOrder"
              {...noted("show-names")}
            >
              <option value="given_family_nickname">
                First name first: John Doe
              </option>
              <option value="family_given_nickname">
                Last name first: Doe John
              </option>
            </select>
          </Field>
          <Field id="sort-people" label="Sort people by">
            <select
              defaultValue={values.contactSortOrder}
              name="contactSortOrder"
              {...noted("sort-people")}
            >
              <option value="given_name_asc">First name</option>
              <option value="family_name_asc">Last name</option>
            </select>
          </Field>
        </div>
      </section>
      <section aria-labelledby="your-reminders" className="settings-group">
        <h2 id="your-reminders">Reminders</h2>
        <div className="form-line">
          <Field
            error={errors.reminderDelivery}
            hint="Email needs a confirmed address; without one, reminders stay in the app."
            id="reminders"
            label="Remind me"
          >
            <select
              defaultValue={values.reminderDelivery}
              name="reminderDelivery"
              {...noted("reminders")}
            >
              <option value="in_app">In the app</option>
              <option value="email">By email</option>
              <option value="both">In the app and by email</option>
            </select>
          </Field>
          <Field
            error={errors.digestTime}
            hint="All emailed reminders at once, at this time. Leave it empty to get each when it is due."
            id="daily-digest"
            label="Daily digest"
          >
            <input
              defaultValue={values.digestTime ?? ""}
              name="digestTime"
              type="time"
              {...noted("daily-digest")}
            />
          </Field>
        </div>
      </section>
    </>
  );
}

export function PreferenceSettings() {
  return (
    <>
      <form hidden id={THEME_FORM} method="post" />
      <SettingsForm<PreferenceValues>
        explain={({ errors }) =>
          errors?.timezone ? { timezone: NO_SUCH_ZONE } : {}}
        fields={(fields) => <Fields {...fields} />}
        lines={9}
        load={async (workspaceId) => {
          const loaded = await getMemberPreferences(workspaceId);
          return loaded.ok
            ? {
              ok: true,
              value: {
                ...loaded.value.preferences,
                currencyChoices: loaded.value.supportedCurrencyCodes,
              },
            }
            : loaded;
        }}
        loadFailed="Your preferences could not be loaded."
        onSaved={(form, value, workspaceId) => {
          const { preferences } = value as {
            readonly preferences: Preferences;
          };
          // The session carries the preferences every island reads.
          updateCachedSessionPreferences(workspaceId, preferences);
          form.dispatchEvent(
            new CustomEvent<MemberLayoutSavedDetail>(
              MEMBER_LAYOUT_SAVED_EVENT,
              {
                bubbles: true,
                detail: { fluidLayout: preferences.fluidLayout, workspaceId },
              },
            ),
          );
        }}
        save={(form, workspaceId) =>
          updateMemberPreferences(preferencesInput(form), workspaceId)}
        saveFailed="Your preferences were not saved. Check your connection and try again."
      />
    </>
  );
}

/** Mounts the preferences over the lines `preferences.astro` drew. */
export function mountPreferenceSettings(
  root: ParentNode = document,
): () => void {
  const container = root.querySelector<HTMLElement>(
    "[data-settings-preferences]",
  );
  if (!container) return () => undefined;
  return mountIsland(
    container,
    PREFERENCE_SETTINGS_ISLAND,
    <PreferenceSettings />,
  );
}
