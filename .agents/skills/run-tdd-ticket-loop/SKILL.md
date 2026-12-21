---
name: run-tdd-ticket-loop
description: Deliver one bounded feature or bug fix with the lightest process that is safe for it. Use for application features, fixes, and the platform work they directly need.
---

# Deliver a ticket

Read `AGENTS.md` and `docs/development/autonomous-delivery.md` first. The second
holds every process rule: the tiers, which tests are worth having, and when to
ask. This skill adds only who does what.

1. Take one outcome and name its tier in one line. If the outcome is too large
   to describe in a sentence or two, split it.
2. **Light or Standard:** one implementer does all of it. It builds the change,
   adds the tests its tier asks for, runs `deno task verify` once, and reads its
   own diff. There is no separate reviewer and no handoff.
3. **Guarded:** the implementer writes the test first and sees it fail for the
   expected reason. When `verify` is green, one read-only reviewer in a clean
   context gets the outcome, the contracts it touches, and the diff. The
   implementer fixes the findings, and the same reviewer checks the fixes.
4. Commit once per ticket, and take the finished item out of
   `docs/planning/active-delivery.md` in that commit. Where the implementer
   cannot write `.git`, the controller commits.

Only one agent writes to a worktree at a time. Report what changed for the
person using the application, whether `verify` passed, and any known risk. Write
no packets, state files, evidence documents, or status commits.
