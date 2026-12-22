# Today And Settings Design Contract

## Decision

This document is the accepted UX and route contract for the authenticated home
page and settings. It fixes information hierarchy, layout behavior, stable page
routes, deep-link values, interaction rules, and required states.
[`design-system.md`](design-system.md) says how every screen is drawn and how it
speaks.

The design intentionally covers the breadth a Monica user expects, with its own
layout, hierarchy, and routes.

## Shared Authenticated Shell

The application shell contains:

- primary navigation: **Today**, **People**, **Tasks**, and **Journal**;
- one search, which finds people, notes, activities, journal entries, tasks,
  pages, and settings, and can add a person who is not there yet;
- one **Add** button, which opens a menu: log contact, person, task, reminder;
- the bell, which holds what was announced to the member;
- the member's own portrait, which opens their profile, settings, the theme, and
  sign out, and the active-workspace switcher when they have more than one.

Settings is not a primary-navigation peer. Product changes never consume
permanent space on Today.

On a phone the four pages and **Add** form a bar at the bottom, and search, the
bell, and the portrait stay in a header of one row.

Time-zone fields in import choices, personal preferences, and workspace defaults
provide searchable IANA suggestions with keyboard and pointer selection.
Existing saved IANA aliases and field validation remain supported. While an
import runs, a dialog shows that it does. The page then says how many people
came in and leads to them and to the report; a refusal is said beside the button
that tries again.

## Today

### Route And Purpose

`/app` (`app.today`) is the authenticated landing page. Its job is to answer:

1. What requires my attention now?
2. Who should I reconnect with?
3. What did I work with recently?
4. What is the fastest way to record something new?

It is not an analytics dashboard, a product-news feed, or a compressed copy of
every module.

### Composition

```text
+-----------------------------------------------------------------------+
| Tuesday, December 22                                                  |
| Two things are late, one is due today. Grace has a birthday tomorrow. |
+----------------------------------------------+------------------------+
| Late        [ ] Return Joe's ladder    2 days | Time to reach out      |
| Today       [ ] Send Jane the recipe          |   Rosa Sample    [Log] |
| Tomorrow     o  Ask about the trip      9:00  +------------------------+
| Thu 24       *  John Doe turns 38             | Recently opened        |
| Later       Renew passport by Jan 2 · 2 more  +------------------------+
|                                               | Pinned notes           |
+----------------------------------------------+------------------------+
| Lately                                                                |
+-----------------------------------------------------------------------+
```

The agenda uses roughly two-thirds of the available width and the rail one
third. On a phone the page is one column. Its semantic and focus order is, on
every screen:

1. the date and the day in a sentence;
2. the agenda;
3. people to reach out to;
4. recently opened people;
5. pinned notes;
6. recent activity.

Nothing depends on hover.

### Content Rules

- **The agenda** is one list by date: what is late, then today and the next
  seven days, each day under its name, and the rest of the next 30 days in one
  line that opens. It joins tasks, reminders, important dates, and life events,
  each day in a deterministic order of due time and person. Late means before
  today; a time that has passed earlier today turns red where it stands. A task
  has a box that finishes it, everything else an icon.
- **Reminders** are the reader's own in-app occurrences. One that was shown
  stays on its day until the day is over, under the title it has now, unless it
  does not repeat and was moved to another day; in a day too full to list, it
  gives way to what still waits. An advance notice does not stay, because the
  day it announces lists the reminder again. An occurrence whose delivery
  `failed` or needs `manual_attention`, on either channel, says that it did not
  reach the member or that the email did not go out, and offers Dismiss. An
  occurrence delivered both ways is listed once: `manual_attention` wins over
  `failed`, which wins over pending work, and in-app wins a tie. Dismiss calls
  planning's acknowledgement use case: the reader's own undelivered copies of
  that occurrence become `skipped` and are never resent or revived by a
  regenerated window (REL-088), and the occurrence leaves the agenda, a copy
  that was shown included. The calendar feed leaves skipped occurrences out as
  well. A dismissal refused because the reminder already changed reads the
  agenda again instead of offering a retry.
- **Important dates and complete life events** are calendar entries. Their
  actual occurrence date decides the day they stand on, never a notification
  time, a delivery state, or the display time zone. Important dates recur
  annually when month and day are known (skipping February 29 in non-leap years,
  and never preceding a known original year) and say for how many years. Life
  events appear once on their complete date; partial dates do not invent
  anniversaries. Entries stay without a notification rule, with email-only
  delivery, and after an advance reminder is sent, and several leads and
  channels never duplicate one. A failed event notification remains a separate
  reminder row through today.
- **Links**: a title leads to the owning section of the person's page, a name to
  the person. A deleted person is "Someone deleted" and no link.
- **Time to reach out** shows the people whose rhythm is due today or within
  seven days, and otherwise whose turn comes next, each with a Log button. While
  nobody's turn has come it is headed "Next to reach out". A person was last in
  contact at their newest call, conversation, or activity so far, never at a
  note. With none recorded, the last contact their cadence holds, such as an
  imported one, stands in. The directory and their own page say the same.
- **Recently opened** uses actual view recency, not a "last updated" time.
- **Pinned notes** are secondary reference material. They disappear when there
  are none and never displace due work.
- **Lately** is one chronological list of notes, activities, calls, and
  conversations. Debts and tasks are not in it, and aggregate debt totals are
  not shown. Every participant leads to their own page.
- Workspace lifetime counters and product changelog entries are excluded from
  Today. Future analytics require a separate product decision and route.

Completing a task, opening a person, or logging contact calls the owning
module's public use case or route. The `today` read model stays read-only.

### Today States

A workspace without people is asked one thing: who do you want to keep up with?
Three names and how often are enough to make Today useful; importing a file is
the other way in.

A workspace with people and nothing due says so in the sentence under the date
and still shows whose turn comes next; it is not treated as an empty account.

Each secondary region has an independent loading, empty, error, and retry state.
A failed pinned-notes or recent-activity query must not hide the agenda. Time
calculations use the member's effective time zone and must be tested across
midnight and daylight-saving boundaries.

## Settings Information Architecture

### Settings Shell

Every ordinary settings page uses the authenticated shell and a settings-local
layout: beside the page stand its groups, **You**, the workspace by its own
name, **Data**, and **For developers**, so it is always visible whose setting is
being changed.

On desktop this navigation is sticky. On a phone `/app/settings` is the index,
and a category page starts with the way back to it instead of the navigation.

`/app/settings` shows each setting's current value, so it often does not have to
be opened, and finds settings by name.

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
| `settings.security`         | `/app/settings/security`                    | Where the member is signed in; password, MFA, and passkeys once managed here |
| `settings.workspace`        | `/app/settings/workspace`                   | Workspace identity and workspace-wide defaults                               |
| `settings.members`          | `/app/settings/members`                     | Members, roles, pending invitations                                          |
| `settings.personalization`  | `/app/settings/personalization?section=...` | "Lists and labels": person sections and controlled vocabularies              |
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

The page is called **Lists and labels**, and shows one list at a time. Choosing
one updates the URL and browser history. An entry is one line: it is dragged to
reorder, and its menu edits it in place, moves it, turns it off, or deletes it.
None of this creates a page route.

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

- Fields with several related edits are saved together with **Save**, which says
  when there is something unsaved. Leaving the page then asks first.
- A choice that stands alone, such as the theme, is saved at once, and is put
  back and said when it was not.
- A field that was refused is marked, says why beside it, and gets the focus,
  and what was typed stays.
- Deleting an entry that is in use says how often and asks what takes its place.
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
  consequences on `settings.profile`. Workspace reset/deletion additionally
  requires owner permission, impact counts, typed confirmation, and a final
  server-side invariant check.
- Navigation is derived from permissions and enabled modules. A direct request
  to a forbidden route still returns the canonical forbidden state; hiding a
  link is not authorization.
- A label says what a setting does. A hint stands under it only where the label
  cannot.

## Components And Styles

[`design-system.md`](design-system.md) fixes the parts, the words, the measures,
and where each style lives. The primitives are source-owned shadcn/ui components
per [ADR 0006](../architecture/decisions/0006-ui-stack-shadcn-react-islands.md).

## Change Control

The following are fixed and require synchronized updates to this document,
[`page-catalog.yaml`](page-catalog.yaml), affected flows, and E2E coverage:

- `/app` as the one Today route and its semantic content order;
- the settings route hierarchy above;
- personalization section IDs;
- which workflows are standalone versus local actions;
- permission-dependent navigation and destructive-action safeguards;
- loading, empty, error, forbidden, and responsive behavior.
