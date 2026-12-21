# How Work Gets Done

Status: accepted repository workflow, revised 2026-12-21

These are all the process rules. Other documents link here and do not repeat
them. Accepted architecture, schema, authorization, and product contracts decide
what the application does; this page decides how much ceremony a change needs.

## The Loop

1. Take one outcome a person can notice, or one bug.
2. Decide its tier in the table below.
3. Build it. While you work, run only the test you are working on:
   - `deno task test:unit <file or folder>`, also under `apps/web`;
   - `deno task test:integration <part of a suite's name>`.
4. When it is ready, run `deno task verify` once, then commit.

`verify` runs what the change can have broken, side by side, in about a minute,
and says what it left out. The pre-push hook runs the same command and skips
what has already passed on the same files. CI runs everything. Do not run other
aggregate gates by hand, and do not repeat one that is green.

## Tiers

| Tier         | Changes                                                                                                                                                                  | New tests                                                                                                       | Review                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| **Light**    | Copy, styles, layout, docs, configuration, dependency updates, refactoring                                                                                               | None                                                                                                            | Read your own diff                |
| **Standard** | Features and bug fixes                                                                                                                                                   | A bug fix: one test that fails without it. A feature: one test for each behavior a person or caller can observe | Read your own diff                |
| **Guarded**  | Sign-in and sessions, permissions and workspace isolation, schema and migrations, deleting, merging or importing data, the public API and MCP contract, amounts of money | As Standard, and written first: see it fail for the reason you expect                                           | One independent, read-only review |

Choose the higher tier only when a mistake could leak or destroy someone's data,
lock them out, or break a published contract.

A reviewer gets the outcome, the diff, and the contracts it touches, not the
discussion that led to it. The author fixes what it finds, and the same reviewer
checks those fixes. A new reviewer is needed only when the design changed.

## Tests Worth Having

- One behavior, one test, at the lowest level that can see it. Rules are unit
  tests. SQL, transactions, and workspace isolation are integration tests. A
  path through several pages is one end-to-end test with its flow ID.
- Do not test one behavior again at another level, or with other values that
  take the same branch.
- Do not test wording, class names, page structure, configuration text, prose,
  or source code, nor what the type checker, the boundary checker, or a library
  already guarantees.
- Web tests find elements by role and label, as a person would.
- When a design changes, write its tests anew and delete the old ones. When a
  behavior goes, its tests go too.
- More test lines than production lines in a Light or Standard change usually
  means repetition. Look again before you commit.

Production code stays at or above 80% line, branch, and function coverage, over
the backend and over the web. CI measures it every night. It is a safety net: no
ticket measures it, and nobody writes a test for the number.

## Documents And Commits

- Change a document when the contract it describes changes: a route, a page or
  flow ID, the API, the schema, configuration. A finished ticket leaves the
  queue in [`active-delivery.md`](../planning/active-delivery.md).
- Do not record evidence, measurements, or a ticket's history in documents. Git
  has them.
- One commit per ticket. It says what changed for people and why.

## Keeping It Small

- Serialize writes and refresh once from the server. Before adding a third
  asynchronous owner, generation, or registry to one screen, simplify what it
  does or extract one small pure reducer.
- Do not keep transient state across navigation or restart unless a product
  contract asks for it.
- Add infrastructure, checks, or abstractions only when the current outcome
  needs them. A spike answers one question and ends.
- After two failed attempts at the same thing, stop and make the outcome smaller
  or ask.
- A failing gate your change did not cause gets one attempt to reproduce it and
  a ticket of its own. It does not grow your change.

## When To Ask

Ask when a missing decision would lead to clearly different results, when access
is missing, or before a destructive step outside the task. Decide the rest
yourself and say what you chose.
