/**
 * The workspace's name and what it starts its members with. New debts and
 * gifts take its currency unless the member chose their own; reminders without
 * a time of their own come at its time.
 */

import {
  getWorkspaceSettings,
  updateWorkspaceSettings,
  type WorkspaceSettings as Workspace,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { TimezoneSelect } from "@/components/ui/timezone-select.tsx";
import { mountIsland } from "../../../islands/core/index.ts";
import { clearSessionCache } from "../../../lib/workspace-context.ts";
import { CurrencyOptions } from "../form/currency-select.tsx";
import { LanguageField } from "../form/language-field.tsx";
import {
  Field,
  type FieldsProps,
  NO_SUCH_ZONE,
  noted,
  SettingsForm,
} from "../form/settings-form.tsx";

export const WORKSPACE_SETTINGS_ISLAND = "settings-workspace";

const TAKEN = "Another workspace has this short name. Choose another one.";

/** The settings as loaded, with the currencies on offer. */
type WorkspaceValues = Workspace & {
  readonly currencyChoices: readonly string[];
};

function workspaceInput(
  form: HTMLFormElement,
): Parameters<typeof updateWorkspaceSettings>[0] {
  const data = new FormData(form);
  const text = (name: string) => (data.get(name) as string).trim();
  const slug = text("slug");
  const defaultTimezone = text("defaultTimezone");
  const defaultCurrencyCode = text("defaultCurrencyCode");
  return {
    name: text("name"),
    ...(slug ? { slug } : {}),
    defaultLocale: text("defaultLocale"),
    ...(defaultTimezone ? { defaultTimezone } : {}),
    ...(defaultCurrencyCode ? { defaultCurrencyCode } : {}),
    defaultReminderTime: text("defaultReminderTime").slice(0, 5),
  };
}

function Fields({ errors, values }: FieldsProps<WorkspaceValues>) {
  return (
    <>
      <div className="form-line">
        <Field error={errors.name} id="workspace-name" label="Name">
          <input
            autoComplete="off"
            defaultValue={values.name}
            maxLength={200}
            name="name"
            required
            {...noted("workspace-name")}
          />
        </Field>
        <Field
          error={errors.slug}
          hint="Small letters, numbers, and dashes."
          id="short-name"
          label="Short name"
        >
          <input
            autoComplete="off"
            defaultValue={values.slug ?? ""}
            maxLength={100}
            name="slug"
            pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
            title="Small letters, numbers, and dashes"
            {...noted("short-name")}
          />
        </Field>
      </div>
      <section aria-labelledby="defaults" className="settings-group">
        <h2 id="defaults">Defaults</h2>
        <p className="hint">Members can choose their own in Preferences.</p>
        <div className="form-line">
          <LanguageField
            error={errors.defaultLocale}
            id="default-language"
            name="defaultLocale"
            value={values.defaultLocale}
          />
          <Field
            error={errors.defaultTimezone}
            hint="Leave it empty for UTC."
            id="default-time-zone"
            label="Time zone"
          >
            <TimezoneSelect
              defaultValue={values.defaultTimezone ?? ""}
              name="defaultTimezone"
              {...noted("default-time-zone")}
            />
          </Field>
        </div>
        <div className="form-line">
          <Field
            error={errors.defaultCurrencyCode}
            id="default-currency"
            label="Currency"
          >
            <select
              defaultValue={values.defaultCurrencyCode ?? ""}
              name="defaultCurrencyCode"
              {...noted("default-currency")}
            >
              <CurrencyOptions
                choices={values.currencyChoices}
                empty="None (US dollars)"
                value={values.defaultCurrencyCode}
              />
            </select>
          </Field>
          <Field
            error={errors.defaultReminderTime}
            hint="For every reminder without a time of its own."
            id="default-reminder-time"
            label="Reminder time"
          >
            <input
              defaultValue={values.defaultReminderTime}
              name="defaultReminderTime"
              required
              type="time"
              {...noted("default-reminder-time")}
            />
          </Field>
        </div>
      </section>
    </>
  );
}

export function WorkspaceSettings() {
  return (
    <SettingsForm<WorkspaceValues>
      explain={({ code, errors }) => ({
        ...(code === "workspace_slug_conflict" ? { slug: TAKEN } : {}),
        ...(errors?.defaultTimezone ? { defaultTimezone: NO_SUCH_ZONE } : {}),
      })}
      fields={(fields) => <Fields {...fields} />}
      lines={6}
      load={async (workspaceId) => {
        const loaded = await getWorkspaceSettings(workspaceId);
        return loaded.ok
          ? {
            ok: true,
            value: {
              ...loaded.value.workspace,
              currencyChoices: loaded.value.supportedCurrencyCodes,
            },
          }
          : loaded;
      }}
      loadFailed="The workspace’s settings could not be loaded."
      // The session carries the workspace's name and, for a member without a
      // time zone of their own, its time zone; the next page reads it again.
      onSaved={clearSessionCache}
      save={(form, workspaceId) =>
        updateWorkspaceSettings(workspaceInput(form), workspaceId)}
      saveFailed="The workspace’s settings were not saved. Check your connection and try again."
    />
  );
}

/** Mounts the settings over the lines `workspace.astro` drew. */
export function mountWorkspaceSettings(
  root: ParentNode = document,
): () => void {
  const container = root.querySelector<HTMLElement>(
    "[data-settings-workspace]",
  );
  if (!container) return () => undefined;
  return mountIsland(
    container,
    WORKSPACE_SETTINGS_ISLAND,
    <WorkspaceSettings />,
  );
}
