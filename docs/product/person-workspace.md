# Person Workspace

## Scope

This document fixes how the application groups information and workflows around
one person. [`information-architecture.md`](information-architecture.md) defines
the navigation and section composition; this document records the rule that
decides whether something is a section of the person workspace or a page of its
own.

## What Belongs On One Person Screen

A relationship manager is used one person at a time. Everything whose meaning
depends on the current person stays on that person's screen.

The header says who they are and how things stand:

- portrait, display name, nickname, star, and whether it is the member;
- the short description;
- when they last spoke, how often they mean to, and by when;
- **Log contact**, and a menu for everything else: name and picture, rhythm,
  merge, vCard, history of changes, archive, delete.

Beside the main column stand the facts, one line each:

- what is good to know: food and the pinned notes;
- contact methods and addresses;
- family and friends, partner and family first, then friends, then work;
- important dates with the age (shown whenever the birth year is known, "about
  N" when the year is approximate or a month or day is missing, and omitted for
  an unknown year or a recorded date of death; the stored `is_age_based` flag is
  kept for import compatibility and does not drive display);
- work, how and when you met and through whom, pets;
- files and photos;
- tags.

A fact without anything in it is not shown. **Add a detail** lists everything
that can be added.

The main column holds what changes:

- **Coming up**: tasks, reminders, and dates, by day;
- **History**: a field to write down what happened, and under it notes, calls,
  messages, meetings, and life events in one list, filtered to one kind when
  asked;
- **Gifts and money**: gift ideas, gifts, and debts, with what is owed in all.

These are sections of one person's workspace, not tabs that hide unrelated
datasets from each other. Section visibility for a workspace is kept in
`workspace_profile_modules`. Every `?section=` address leads to the section's
place; one for notes, calls, conversations, or activities opens the history
filtered to it.

## What Deserves A Separate Surface

A separate route is used when the operation is not just another piece of the
profile:

- people list, archived people, search, and person creation;
- activity reports by year;
- full audit history and vCard/file delivery;
- journal and workspace-wide tasks;
- import/export and other long-running jobs;
- workspace personalization, members, security, API, DAV, storage, and billing.

A focused edit or create form does not need a page. A dialog implements a local
person action while preserving one canonical profile route.

## Accepted Rule

The application has one canonical person workspace at `/app/people/:personId`.
It owns the user's navigation context for virtually all person-specific
information. Sections may be lazy, independently refreshable, and deep-linkable
through `?section=<section-id>`, but they do not become a tree of mandatory
subpages.

A separate page is justified only when at least one of these is true:

1. The workflow spans multiple people or the whole workspace.
2. It is a report or history view whose scale would overwhelm the profile.
3. It is long-running, resumable, or job-oriented.
4. It changes workspace, identity, security, or integration configuration.
5. It needs a stable external/document URL, such as an export or file stream.

This keeps a strong person-centered mental model while allowing modern section
navigation, responsive layouts, accessibility, and incremental data loading.

## Architectural Consequence

The person profile is a read composition, not a new mega-module. Its query may
combine approved read models from people, relationships, interactions, journal,
planning, files, and gifts/debts. Every mutation still enters the public use
case of the module that owns the data. The profile must never gain write access
to other modules' tables merely because it displays their information.
