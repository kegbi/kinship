/**
 * The member's own name, the same in every workspace they are in, and the
 * address they sign in with, which cannot be changed here.
 */

import {
  getSettingsProfile,
  type ProfileSettings,
  updateSettingsProfile,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { mountIsland } from "../../../islands/core/index.ts";
import { clearSessionCache } from "../../../lib/workspace-context.ts";
import { Field, noted, SettingsForm } from "../form/settings-form.tsx";

export const PROFILE_SETTINGS_ISLAND = "settings-profile";

function text(form: HTMLFormElement, name: string): string {
  return (new FormData(form).get(name) as string).trim();
}

export function ProfileSettingsForm() {
  return (
    <SettingsForm<ProfileSettings>
      fields={({ errors, values }) => (
        <>
          <div className="form-line">
            <Field
              error={errors.firstName}
              id="first-name"
              label="First name"
            >
              <input
                autoComplete="given-name"
                defaultValue={values.firstName}
                maxLength={100}
                name="firstName"
                required
                {...noted("first-name")}
              />
            </Field>
            <Field error={errors.lastName} id="last-name" label="Last name">
              <input
                autoComplete="family-name"
                defaultValue={values.lastName}
                maxLength={100}
                name="lastName"
                {...noted("last-name")}
              />
            </Field>
          </div>
          <Field
            hint="You sign in with this address. It can’t be changed here."
            id="email"
            label="Email"
          >
            <input
              defaultValue={values.email}
              disabled
              type="email"
              {...noted("email")}
            />
          </Field>
        </>
      )}
      lines={4}
      load={async (workspaceId) => {
        const loaded = await getSettingsProfile(workspaceId);
        return loaded.ok ? { ok: true, value: loaded.value.profile } : loaded;
      }}
      loadFailed="Your profile could not be loaded."
      // The session carries the name the header draws the portrait from.
      onSaved={clearSessionCache}
      save={(form, workspaceId) =>
        updateSettingsProfile({
          firstName: text(form, "firstName"),
          lastName: text(form, "lastName"),
        }, workspaceId)}
      saveFailed="Your profile was not saved. Check your connection and try again."
    />
  );
}

/** Mounts the profile over the lines `profile.astro` drew. */
export function mountProfileSettings(
  root: ParentNode = document,
): () => void {
  const container = root.querySelector<HTMLElement>("[data-settings-profile]");
  if (!container) return () => undefined;
  return mountIsland(
    container,
    PROFILE_SETTINGS_ISLAND,
    <ProfileSettingsForm />,
  );
}
