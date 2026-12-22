/**
 * The settings pages, in the order the navigation and the overview list them.
 * `access` is the least role a page takes; the shell removes what the member
 * may not open. The danger zone is not listed: General links to it at its end.
 */

export type SettingsAccess = "admin" | "member" | "owner";

export interface SettingsDestination {
  readonly access: SettingsAccess;
  readonly href: string;
  readonly id: string;
  readonly label: string;
}

export interface SettingsGroup {
  readonly destinations: readonly SettingsDestination[];
  readonly id: "data" | "developers" | "workspace" | "you";
  /** The workspace's group carries the workspace's own name once it is known. */
  readonly label: string;
}

export const groups: readonly SettingsGroup[] = [
  {
    id: "you",
    label: "You",
    destinations: [
      {
        id: "settings.profile",
        label: "Profile",
        href: "/app/settings/profile",
        access: "member",
      },
      {
        id: "settings.preferences",
        label: "Preferences",
        href: "/app/settings/preferences",
        access: "member",
      },
      {
        id: "settings.security",
        label: "Security",
        href: "/app/settings/security",
        access: "member",
      },
    ],
  },
  {
    id: "workspace",
    label: "Workspace",
    destinations: [
      {
        id: "settings.workspace",
        label: "General",
        href: "/app/settings/workspace",
        access: "admin",
      },
      {
        id: "settings.members",
        label: "Members",
        href: "/app/settings/members",
        access: "admin",
      },
      {
        id: "settings.personalization",
        label: "Lists and labels",
        href: "/app/settings/personalization",
        access: "admin",
      },
    ],
  },
  {
    id: "data",
    label: "Data",
    destinations: [
      {
        id: "settings.import",
        label: "Import",
        href: "/app/settings/import",
        access: "admin",
      },
      {
        id: "settings.export",
        label: "Export",
        href: "/app/settings/export",
        access: "admin",
      },
      {
        id: "settings.storage",
        label: "Storage",
        href: "/app/settings/storage",
        access: "admin",
      },
      {
        id: "settings.audit",
        label: "History",
        href: "/app/settings/audit",
        access: "admin",
      },
    ],
  },
  {
    id: "developers",
    label: "For developers",
    destinations: [
      {
        id: "settings.integrations",
        label: "Integrations",
        href: "/app/settings/integrations",
        access: "admin",
      },
      {
        id: "settings.api-access",
        label: "API access",
        href: "/app/settings/api",
        access: "admin",
      },
    ],
  },
];

/** The owner's page for resetting or deleting the workspace. */
export const DANGER_ZONE: SettingsDestination = {
  id: "settings.workspace-danger",
  label: "Reset or delete this workspace",
  href: "/app/settings/workspace/danger-zone",
  access: "owner",
};

/** What the shell looks for on an element only some roles may see. */
export function requires(
  access: SettingsAccess,
): Readonly<Record<string, "true">> {
  if (access === "member") return {};
  return { [`data-requires-workspace-${access}`]: "true" };
}

/** The access a whole group needs: that of its most open page. */
export function groupAccess(group: SettingsGroup): SettingsAccess {
  return group.destinations.some(({ access }) => access === "member")
    ? "member"
    : "admin";
}
