# Today And Settings Design Contract

## Decision

This document is the accepted UX and route contract for the authenticated home
page and settings. It fixes information hierarchy, layout behavior, stable page
routes, deep-link values, interaction rules, and required states. It does not
freeze brand colors, typography metrics, icon artwork, or package versions.

The design intentionally covers the breadth a Monica user expects, with its own
layout, hierarchy, and routes.

## Shared Authenticated Shell

The application shell contains:

- primary navigation: **Today**, **People**, **Tasks**, and **Journal**;
- a global people search that can expand into command/search behavior;
- one consistently placed **Add** control for quick capture;
- a member menu containing profile, settings, what's new/help, and sign out;
- a visible active-workspace switcher only when the member can access more than
  one workspace.

Settings is not a primary-navigation peer. It is opened from the member menu.
Product changes never consume permanent space on Today.

The shell must preserve the same semantic order on desktop and mobile. A mobile
sheet may expose navigation, but search, the current page, and the primary
action remain reachable without scrolling through a complete settings menu.

Time-zone fields in import choices, personal preferences, and workspace defaults
provide searchable IANA suggestions with keyboard and pointer selection.
Existing saved IANA aliases and field validation remain supported. Import
commits show a modal indeterminate progress indicator until the request settles,
then the shared dismissible notification stack announces completion counts or
the error. Focus returns to the report link on success or the retry action after
a failure.

## Today

### Route And Purpose

`/app` (`app.today`) is the authenticated landing page. Its job is to answer:

1. What requires my attention now?
2. Who should I reconnect with?
3. What did I work with recently?
4. What is the fastest way to record something new?

It is not an analytics dashboard, a product-news feed, or a compressed copy of
every module.

### Desktop Composition

```text
+-----------------------------------------------------------------------+
| Today · localized date                           [Add] [page actions]   |
| Short summary: overdue count, due today, next important date           |
+----------------------------------------------+------------------------+
| Needs attention                              | People to reconnect    |
| Overdue                                      | ordered by due cadence |
| Today                                        +------------------------+
| Next 7 days                                  | Recently viewed people |
|                                              +------------------------+
|                                              | Favorite notes         |
+----------------------------------------------+------------------------+
| Upcoming (next 30 days, compact preview)                               |
+-----------------------------------------------------------------------+
| Recent activity with type/person filters and progressive loading       |
+-----------------------------------------------------------------------+
```

The primary column uses roughly two-thirds of the available width; the secondary
rail uses one-third. The content width is bounded for readable scan lines. Cards
express a logical group, not every individual field.

### Mobile Composition

The semantic and focus order is:

1. page heading and quick capture;
2. needs attention;
3. people to reconnect;
4. upcoming;
5. recently viewed people;
6. favorite notes;
7. recent activity.

The page uses one column. Primary item actions remain visible or keyboard
reachable; they must not depend on hover. Secondary lists start compact and can
expand in place without changing route.

### Content Rules

- **Needs attention** unifies overdue and due tasks, reminder occurrences,
  important dates, and due stay-in-touch cadences. It groups first by `overdue`,
  `today`, and `next-seven-days`, then uses a deterministic due-time and person
  sort. It lists the reader's own in-app reminder occurrences, and an email one
  only once its delivery `failed` or needs `manual_attention`; that row says
  "Email reminder not delivered" or "Email reminder needs attention" and opens
  the person's reminders. An occurrence delivered both ways is listed once:
  `manual_attention` wins over `failed`, which wins over pending work, and
  in-app wins a tie. A reminder occurrence whose delivery `failed` or needs
  `manual_attention`, on either channel, offers an inline Dismiss that calls
  planning's acknowledgement use case: the reader's own undelivered copies of
  that occurrence become `skipped`, leave the queue, and are never resent or
  revived by a regenerated window (REL-088). Today's reminder panel reads its
  reminders again, and because the calendar feed leaves skipped occurrences out,
  a member whose only copy of that day was the dismissed one no longer sees the
  day in their calendar feed. A dismissal refused because the reminder already
  changed reads the queue again instead of offering a retry. Important dates and
  complete life events are calendar entries: Today is the member's local date,
  Next seven days is days 1–7, and Upcoming is days 8–30. Their actual
  occurrence date determines query bounds, grouping and sorting; rows show only
  "Important date" or "Event date", without a notification time or delivery
  status. Important dates recur annually when month and day are known (skipping
  February 29 in non-leap years, and never preceding a known original year).
  Life events appear once on their complete date; partial dates do not invent
  anniversaries. Calendar entries remain visible without a notification rule,
  with email-only delivery, and after an advance reminder is sent. Multiple
  leads and channels never duplicate an event. Failed event notifications remain
  separate reminder rows through today, with Dismiss and a link to reminders;
  they do not populate Next seven days or Upcoming. Ordinary reminders retain
  "Reminder due" and "Occurs on" metadata. Calendar dates never shift with
  display timezone. Each available person's name links independently of the
  title to the owning section of their canonical person workspace. An
  unavailable person's name remains plain text, and personless items do not gain
  a person link.
- **People to reconnect** shows people whose cadence is due or overdue, with
  last interaction context and direct log-interaction/open-person actions. A
  person was last in contact at their newest call, conversation, or activity so
  far, never at a note. With none recorded, the last contact their cadence
  holds, such as an imported one, stands in. The directory and their own page
  say the same.
- **Upcoming** previews the next 30 days. It does not initially render three
  full calendar months. A link or expansion can reveal later items.
- **Recently viewed people** retains Monica's useful return path but uses actual
  view recency, not a misleading generic "last updated" label.
- **Favorite notes** is secondary reference material. It disappears cleanly when
  empty and never displaces due work.
- **Recent activity** is one chronological projection with type and person
  filters. Calls, notes, debts, and tasks are not mixed as mutually exclusive
  tabs. A debt appears here only according to its normal activity semantics;
  sensitive aggregate debt totals are not shown by default. Every visible
  activity participant and note author links by name to their canonical
  `/app/people/:personId` workspace. Entries with no visible person retain their
  details without a profile link.
- Workspace lifetime counters and product changelog entries are excluded from
  Today. Future analytics require a separate product decision and route.

Completing a task, opening a person, or starting quick capture calls the owning
module's public use case or route. The `today` read model stays read-only.

### Today States

The initial empty state teaches a complete first-success loop:

1. add a person or start an import;
2. record the first interaction or note;
3. create a task, reminder, or stay-in-touch cadence.

A workspace with people but no due work receives a calm "all clear" state plus
recent people and quick capture; it is not treated as an empty account.

Each secondary region has an independent loading, empty, error, and retry state.
A failed favorite-notes or recent-activity query must not hide the attention
queue. Time calculations use the member's effective time zone and must be tested
across midnight and daylight-saving boundaries.

## Settings Information Architecture

### Settings Shell

Every ordinary settings page uses the authenticated shell and a settings-local
layout:

```text
+-----------------------------------------------------------------------+
| Settings                                               [Search settings]|
+--------------------------+--------------------------------------------+
| Personal                 | Breadcrumb / back context                  |
|   Profile                | Page title and concise scope description   |
|   Preferences            |                                            |
|   Security & sessions    | One readable content column                |
| Workspace                | (forms, lists, or a focused subnavigator)  |
|   General                |                                            |
|   Members                |                                            |
|   Personalization        |                                            |
| Data                     |                                            |
|   Storage / Import / ... |                                            |
| Developer                |                                            |
|   Integrations / API     |                                            |
+--------------------------+--------------------------------------------+
```

On desktop the grouped local navigation is sticky and approximately 240–280 px
wide. Form content is normally capped around 760–880 px. On mobile,
`/app/settings` is the category index; a category page shows a compact back
link/breadcrumb and current sibling selector instead of placing the complete
navigation above its content.

`/app/settings` reads the current values it shows in one request,
`GET /api/v1/settings/overview`. A value whose own page the member's role may
not open is absent from the answer.

The settings search indexes route titles, section titles, and accepted aliases.
It navigates to a route and optional `?section=` value; it does not mutate
settings from search results.

### Stable Settings Routes

| Page ID                     | Route                                       | Responsibility                                                               |
| --------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------- |
| `settings.index`            | `/app/settings`                             | Searchable grouped settings overview                                         |
| `settings.profile`          | `/app/settings/profile`                     | Name, email, self-person link, personal account lifecycle                    |
| `settings.preferences`      | `/app/settings/preferences`                 | Locale, time zone, regional formats, reminder timing, calendar feed, density |
| `settings.security`         | `/app/settings/security`                    | Password, MFA, passkeys, recovery codes, active sessions                     |
| `settings.workspace`        | `/app/settings/workspace`                   | Workspace identity and workspace-wide defaults                               |
| `settings.members`          | `/app/settings/members`                     | Members, roles, pending invitations                                          |
| `settings.personalization`  | `/app/settings/personalization?section=...` | Workspace profile modules and controlled vocabularies                        |
| `settings.workspace-danger` | `/app/settings/workspace/danger-zone`       | Owner-only workspace reset and deletion                                      |
| `settings.storage`          | `/app/settings/storage`                     | Usage, limits, missing/quarantined objects, file lookup                      |
| `settings.import`           | `/app/settings/import`                      | Import history and first-import empty state                                  |
| `settings.import-new`       | `/app/settings/import/new`                  | Upload, format detection, dry run, and confirmation                          |
| `settings.import-report`    | `/app/settings/import/:importId`            | Resumable progress and complete diagnostics                                  |
| `settings.export`           | `/app/settings/export`                      | Export creation, progress, history, and authorized download                  |
| `settings.audit`            | `/app/settings/audit`                       | Filterable workspace audit history                                           |
| `settings.integrations`     | `/app/settings/integrations`                | Optional adapters such as DAV and their health/conflicts                     |
| `settings.api-access`       | `/app/settings/api`                         | API tokens, OAuth clients, scopes, expiry, revocation, and agent connection  |
| `settings.billing`          | `/app/settings/billing`                     | Optional owner-only billing and invoices                                     |

The accepted personalization deep-link values are:

- `profile-modules`;
- `gender-options`;
- `contact-method-types`;
- `contact-labels`;
- `activity-types`;
- `emotion-options`;
- `life-event-types`;
- `relationship-types`;
- `pet-categories`;
- `reminder-rules`;
- `tags`.

A workspace starts with its own ordinary entries — renamable, reorderable, and
deletable — in contact method types, contact labels, activity types, life event
types, gender options, and reminder rules, so a first phone number can be saved
at once. A workspace whose list holds no entry gets them the first time that
list is read for use, with every reminder rule off so that its deliveries do not
change. The last entry of these six lists can be turned off but not deleted, so
a list is never refilled against the workspace's wish.

Only one personalization section is primary at a time. The section navigator
updates the URL and browser history. Create, rename, replace, reorder, set
default, disable, and delete actions use accessible dialogs, drawers, or inline
rows on that page; they do not create additional page routes.

### What Is Intentionally Standalone

- Import creation and each import report have routes because the work is
  long-running, resumable, and diagnostics-heavy.
- Export, storage, audit, integrations, API access, and billing have routes
  because they are workspace-wide operational surfaces.
- The workspace danger zone has its own owner-only route so destructive actions
  cannot be mistaken for ordinary preferences.
- Invitation creation stays on the members page as a dialog or drawer;
  invitation acceptance remains the external `/invite/:token` route.
- Password/MFA/passkey/session actions stay within the security page. Challenge
  steps can use dialogs or the static authentication transition pages without
  adding discoverable settings pages.
- A session that ends while any page is open, settings included, reopens sign-in
  as the shell's one in-place dialog (password, then the second factor when the
  account has one) and retries the failed request; see the information
  architecture's "Session ended under an open page".
- Personalization vocabularies share one route and stable section deep links;
  individual CRUD forms are not pages.
- Billing-provider callbacks, downloads, and API mutations are transport
  endpoints, not navigation destinations. Their exact API paths belong to the
  generated OpenAPI contract when implemented.

### Settings Interaction Rules

- Fields with several related edits use an explicit **Save changes** action and
  a visible dirty state. Navigating away with unsaved changes requires a clear
  choice.
- Independent toggles may save immediately only when success/failure is
  announced and the prior value can be restored. Do not mix implicit and
  explicit persistence inside one logical form.
- Validation appears beside the responsible field and an error summary focuses
  the first invalid control. A success toast never substitutes for persistent
  state on security, import, export, or billing work.
- Destructive vocabulary replacement shows impact counts and the replacement
  target before confirmation.
- Sensitive actions (creating an API token, exporting workspace data, leaving a
  workspace, deleting the account, resetting or deleting a workspace) follow one
  re-authentication rule: within three hours of signing in the form shows no
  password field; past that it shows "Current password", up front when the
  session says so and otherwise as soon as the server asks, keeping what the
  reader typed. A correct password also starts a fresh three hours, except where
  the action itself signs the reader out (reset, workspace or account deletion):
  they sign in again, which starts one.
- The security page's session list shows when each session was last active and
  until when it stays signed in, which moves for a "Keep me signed in" session.
- Personal account deletion requires reauthentication and explains membership
  consequences from `settings.profile`. Workspace reset/deletion additionally
  requires owner permission, impact counts, typed confirmation, and a final
  server-side invariant check.
- Navigation is derived from permissions and enabled modules. A direct request
  to a forbidden route still returns the canonical forbidden state; hiding a
  link is not authorization.
- Lists support search/filtering before pagination is needed. Narrow layouts use
  labeled rows or cards instead of horizontally clipped desktop tables.
- Every setting has a stable label, description, current value, ownership scope
  (`Personal` or `Workspace`), and predictable reset-to-default behavior.

## Component And Accessibility Contract

Use equivalent Kinship primitives for button, card, badge, breadcrumb, segmented
filter, dialog, sheet, menu, table, and skeleton interactions. These primitives
are built from shadcn/ui components per
[ADR 0006](../architecture/decisions/0006-ui-stack-shadcn-react-islands.md).

The component library does not determine information architecture. In
particular:

- do not use tabs to hide unrelated dashboard datasets;
- do not rely on an icon, color, placeholder, or toast as the only label;
- do not require hover for an action;
- preserve heading hierarchy, keyboard focus, browser history, and live-region
  announcements for island updates;
- meet a minimum 44-by-44 CSS-pixel touch target where actions are used on
  mobile;
- respect reduced motion and maintain usable focus/contrast in all themes.

### Stylesheet Ownership

Every style has one owner (GAP-032). Paths are under `apps/web/src/`.

- `styles/tokens.css`: the design tokens (colour, surface, line, space, radius,
  shadow, focus) for light and dark, and the shadcn/ui theme variables mapped
  onto them. It is the only application stylesheet allowed colour literals.
- `styles/islands.css`: the Tailwind theme and utilities layers, the `dark`
  variant, and the `@theme` mapping of the shadcn/ui variables. It has no
  hand-written selectors.
- `components/ui/variants.ts`: the one source of the shared primitives' classes
  (button, badge, card, field, form actions, breadcrumb, skeleton).
- The `legacy-defaults` layer: element defaults beneath the Tailwind utilities,
  declared in `styles/base.css` and `styles/person-chrome.css`, so a primitive's
  variant classes win over them.
- `styles/fonts.css`: the Inter Variable face, imported by every layout's
  stylesheet.
- `styles/application.css`: the authenticated layout's entry (FER-09). It
  declares the layer order and imports what every protected page shares: the
  fonts, tokens, base, and shell stylesheets.
- `styles/page-general.css`, `styles/page-people.css`, `styles/page-person.css`,
  and `styles/page-settings.css`: one entry per protected page group (FER-09).
  Every protected page imports its group's entry right after the layout, so
  Astro links it after `application.css`. An entry imports the stylesheets below
  that its pages draw, in the order this list gives them (`PROTECTED_CASCADE` in
  `lib/application-stylesheet.test-helper.ts`), and ends with `overrides.css`.
  The settings group is the settings pages and the import report; people is the
  directory, archived people, and add-a-person; person is the person workspace;
  general is every other protected page.
- `styles/base.css`: application element defaults, focus, forms, and access
  states.
- `styles/shell.css`: the application shell (header, primary navigation, search,
  member menu, page frame, toasts).
- `styles/sections.css`: the section stack, section headings, and success list
  Today and the settings pages share, and the spacing rules they follow.
- `styles/settings.css`: the settings index, personalization, members, API
  access, storage, imports, and lifecycle pages, with their phone layout.
- `styles/components.css`: the add-a-person and person page widths, the
  quick-capture dialog, interaction lists, the activity report filter, and the
  audit history page.
- `styles/status.css`: the status lines every protected page draws: a section's
  state line and its unavailable variant, and a form's error summary.
- `styles/person-chrome.css`: the person workspace's shared chrome (navigation,
  section directory, zone switcher, zone headings, section cards, and the rail
  editors' phone sheet).
- `styles/section-form.css`: the section form every person-workspace zone's
  editors use, which the journal and the tasks page reuse.
- `styles/person-hero.css`, `styles/person-rail.css`,
  `styles/person-timeline.css`, `styles/person-planning.css`,
  `styles/person-things.css`, and `styles/person-admin.css`: one person
  workspace zone each, as `features/person/sections.ts` names them.
- `styles/people.css`: the people directory and add-a-person pages.
- `styles/person-actions.css`: the person lifecycle buttons and the merge
  dialog, which the person workspace and the people directory share.
- `styles/task-board.css`: the task board the tasks page, Today, and the
  planning zone share.
- `styles/pages.css`: Today's attention groups, the journal, and the compliance
  page.
- `styles/overrides.css`: the select caret and reduced motion, which must follow
  every component stylesheet.
- `styles/public.css` and `styles/auth.css`: the public pages and the
  authentication pages; each is its layout's only stylesheet.
- `styles/api-reference.css`: the public API reference page, which imports it
  itself on top of the public layout's stylesheet. The public MCP guide imports
  it too, followed by `styles/mcp-guide.css` for the guide's own blocks.

New styles go, in order of preference, into Tailwind utilities written in the
island or Astro markup; into `components/ui/variants.ts` when they belong to a
shared primitive; and into a person zone stylesheet only for person-workspace
layout that utilities cannot express. Tokens change only in `tokens.css`. A
hand-written rule must style something a production source can draw
(`lib/stylesheet-liveness.test.ts`), and a Tailwind utility may not share a name
with a hand-written class (`tools/web_build_output_test.ts`). A rule moves
between stylesheets only when its cascade order against every rule that can meet
it on one element is kept.

## Change Control

The following are fixed and require synchronized updates to this document,
[`page-catalog.yaml`](page-catalog.yaml), affected flows, and E2E coverage:

- `/app` as the one Today route and its semantic content order;
- the settings route hierarchy above;
- personalization section IDs;
- which workflows are standalone versus local actions;
- permission-dependent navigation and destructive-action safeguards;
- loading, empty, error, forbidden, and responsive behavior.

Brand expression, exact spacing tokens, fonts, final icon set, illustration
style, and optional analytics remain open until the implementation/design-system
slice makes them concrete.
