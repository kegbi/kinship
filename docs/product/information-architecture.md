# Information Architecture

## Navigation Model

The authenticated application has four primary destinations:

1. **Today** for time-sensitive and recent information.
2. **People** for finding and working with a person.
3. **Tasks** for workspace-wide planning.
4. **Journal** for the user's chronological personal record.

Settings, import/export, account administration, and optional integrations are
utilities rather than primary CRM navigation.

```text
Public
  Home
  Features
  API reference
  MCP guide
  Privacy
  Terms
  Authentication and invitation acceptance

Application
  Today
  People
    People list
    Archived people
    Create person
    Person workspace
      Activity report
      Audit history
  Tasks
  Journal
    Journal item
  Settings
    Overview and settings search
    You
      Profile
      Preferences
      Security and sessions
    The workspace, by its name
      General
      Members
      Lists and labels
      Danger zone
    Data
      Storage
      Import and import reports
      Export
      Audit history
    For developers
      Integrations
      API access
    Billing when enabled
```

There is no required global relationship page, reminder page, or generic
timeline page in the initial information architecture. Relationships and
person-specific reminders belong to the person workspace. Upcoming reminders
belong on Today, account-wide planning belongs on Tasks, and the personal record
belongs in Journal. A later power-user view needs usage evidence and a product
decision rather than an anticipatory route.

## Today

`/app` is the only authenticated home route. It prioritizes one agenda by date,
people due for contact, recently opened people, pinned notes, and recent
activity in that order. It does not display product news, lifetime vanity
counters, or unrelated datasets hidden behind a single tab.

The agenda composes what is late, today, the next seven days, and the rest of
the next 30 days from tasks, reminders, important dates, and life events. Every
item links back to its canonical person section or global task surface; Today
does not create duplicate detail pages or write directly through its read model.

The accepted desktop and mobile composition, empty states, and interaction rules
are fixed in [`dashboard-settings-design.md`](dashboard-settings-design.md).

## Settings

`/app/settings` is a searchable category overview, not a long general-settings
form. Ordinary pages share a grouped local navigation on desktop and compact
category context on mobile. The stable category routes are:

- personal: `/app/settings/profile`, `/app/settings/preferences`, and
  `/app/settings/security`;
- workspace: `/app/settings/workspace`, `/app/settings/members`,
  `/app/settings/personalization`, and the owner-only
  `/app/settings/workspace/danger-zone`;
- data: `/app/settings/storage`, `/app/settings/import`,
  `/app/settings/import/new`, `/app/settings/import/:importId`,
  `/app/settings/export`, and `/app/settings/audit`;
- developer: `/app/settings/integrations` and `/app/settings/api`;
- optional owner billing: `/app/settings/billing`.

Related controlled vocabularies do not become a forest of CRUD routes.
`/app/settings/personalization?section=<section-id>` shows one focused
vocabulary/module view and preserves it in browser history. Dialogs, drawers, or
inline rows handle local create/edit/replace/delete actions. Imports and reports
remain standalone because they are long-running and resumable; member invitation
creation stays local to the members page.

It must always be visible whose setting is being changed. Permission-dependent
navigation never replaces server authorization. Destructive workspace actions
are isolated from ordinary preferences and require owner permission,
reauthentication when policy requires it (the current password, unless the
session was created less than three hours ago), impact disclosure, typed
confirmation, and invariant checks.

## Person Workspace

`/app/people/:personId` is the canonical person route. It is an information-rich
workspace composed from sections, not an overview that forces the user into a
route for every fact.

### Identity and orientation

- name, nickname, pronouns/gender vocabulary, avatar, description, and tags;
- favorite, archived, partial, self-person, and deceased states;
- important dates and partial-date precision;
- last interaction, next reminder, and stay-in-touch state;
- work summary and primary contact methods;
- quick actions for an interaction, note, task, reminder, and edit.

### Profile facts

- all contact methods and labels;
- addresses and location-derived information;
- first-meeting story, date, place, and introducer;
- organizations and occupation history;
- food preferences;
- pets;
- relationships, partner and family first, then friends, then work.

### History and communication

- life events;
- notes, including pinned notes;
- conversations and messages;
- calls and emotions;
- activities, participants, categories, and emotions;
- a compact chronological projection across relevant person events.

### Planning and practical details

- open and completed tasks;
- reminders and their next occurrence;
- stay-in-touch cadence;
- gifts and gift attachments;
- debts;
- documents and photos.

### Administrative actions

- vCard export;
- audit summary and link to full audit history;
- archive, restore, soft delete, and deletion confirmation.

Workspace profile-module settings may hide optional sections, but hidden modules
do not destroy data. The page must preserve section identity even when layout or
ordering changes.

## Person Workspace Interaction Rules

- Use local editors for person-owned data. The concrete presentation can be a
  dialog, drawer, expandable section, or inline editor; this contract does not
  prescribe visual UI.
- The URL query `section` is the stable deep-link mechanism for a profile
  section. Back/forward navigation and keyboard focus must continue to work.
- Load the identity summary and high-value due information first. Large history,
  files, photos, and reports may load lazily in focused islands.
- Each section owns independent loading, empty, error, forbidden, and retry
  states. A failed optional section must not blank the complete profile.
- Archived people remain readable. Mutating actions are disabled except restore,
  export, and deletion actions allowed by policy.
- Partial/imported placeholder people resolve to the canonical person or display
  an explicit reconciliation state; they are never shown as silently duplicated
  profiles.

## Adding And Finding From Any Page

Every authenticated page has one **Add** button. It opens a menu, and each entry
one dialog:

- log contact: a note, a call, a message, or a meeting;
- a person;
- a task;
- a reminder.

On a person's page the dialog opens with that person already in it, and the same
field to write in stands on top of their history. Each dialog invokes the same
application use cases and permission checks as the person workspace. It does not
introduce a second write path.

The header search palette (`SEARCH-001`) is how anything is found. It finds
people, notes, activities, journal posts, and tasks in the active workspace,
under one heading each, and opens each result where it lives: a person workspace
section through its `?section=` deep link, a journal item, or the tasks page. It
opens pages and settings by name as well, and starts an entry of the **Add**
menu. It has no route of its own, so `page-catalog.yaml` lists it under a
separate top-level `sharedSurfaces` key, beside `pages`, with its owner, read
model, flows, states, and groups.

The header notification bell (`TODAY-002`) is the second shared surface. It
reports what happened for the signed-in member — their delivered in-app
reminders, their email reminders that could not be delivered, their finished
exports and imports, and the invitations they sent that were accepted — newest
first, and opens each where it lives. Read state is one read-through watermark
per member, saved in their interface state; "Mark all read" moves it to the
newest shown notification. It is not a Today card: Today's agenda stays the
place for work that is due.

## Rendering Contract

| Page class                                   | Default strategy                  | Reason                                                                          |
| -------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------- |
| Marketing and API reference                  | Static                            | Public and stable content.                                                      |
| Legal documents                              | On-demand (ADR 0007)              | Request-time public data, readable without JavaScript.                          |
| Sign-in and simple recovery forms            | Static shell with an island       | Only the form and session result are dynamic.                                   |
| Token, invitation, MFA, and compliance pages | Static shell with an island       | Served `private, no-store`; the island reads the token or state in the browser. |
| Authenticated CRM pages                      | Static shell with focused islands | Preserves static-first delivery while loading private data safely.              |
| Exceptional personalized first paint         | On-demand by ADR                  | Allowed only after the page-level trade-off is demonstrated.                    |

Client rendering never weakens authorization: every API query and mutation
independently verifies the principal and active workspace.

### Session ended under an open page

Authenticated pages are static, so a fresh navigation without a session still
resolves in the shell to its sign-in state, and the on-demand legal pages never
need a session. A session that ends while a page is already open (expiry or
revocation) is handled in place and without a route: the first API answer of
`401 session_invalid` opens the page's one "Sign in again" dialog, which asks
for the email address and password, and for the second factor when the account
has one. The failed request, and every other one that failed the same way
meanwhile, is retried once after the same member signs in, so typed form state
is kept. Cancelling leaves each feature's own error state, and background reads
(such as the notification poll) then stay quiet until the member's own write
finds the session gone and asks again. If a different member signs in, nothing
is replayed and the page reloads. A `403`, and the step-up
`reauthentication_required` problem, are never treated as an ended session.

`public.api-reference` (`/docs/api`, flow `API-002`) is readable signed out and
without page-specific JavaScript. The public navigation uses the short label
"API"; API access settings also link to the reference. Its anchored quickstart,
grants, automation examples, conventions, errors, operations, and full schema
expanders use the generated bearer contract and offer a static OpenAPI download.
It accepts no credentials and performs no API requests on a visitor's behalf.

`public.mcp-guide` (`/docs/mcp`, flow `API-003`) is the signed-out, static guide
to the agent endpoint of ADR 0009. The public navigation labels it "MCP" beside
"API"; the API reference and the API access settings link to it, and it links
back. Its anchored overview, connection steps, grant-to-tool tables, tool
behaviour, and tool reference are generated from the agent tool catalog, ship no
page-specific JavaScript, and perform no API requests.

## Responsive And Accessible Composition

On wide screens, a person's facts stand beside what is coming up and their
history. On narrow screens the same semantic order becomes a single flow. DOM
order, heading hierarchy, focus restoration, keyboard operation, and
announcements for asynchronous state are contractual;
[`design-system.md`](design-system.md) fixes the arrangement.

Every cataloged page must define and test loading, empty, error, forbidden, and
not-found behavior where applicable. Representative states receive automated
accessibility and keyboard-only E2E assertions.
