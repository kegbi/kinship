import { describe, expect, it } from "vitest";
import type { ImportReport } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { reportLines, reportSummary } from "./report.ts";

type Diagnostic = ImportReport["diagnostics"][number];

const report = (
  contacts: number,
  ...diagnostics: readonly [
    Diagnostic["severity"],
    Diagnostic["code"],
    Diagnostic["message"],
  ][]
): ImportReport => ({
  counts: {
    contacts,
    legacyCredentialsDiscarded: 0,
    missingFiles: 0,
    orphans: 0,
    unsupported: 0,
  },
  diagnostics: diagnostics.map(([severity, code, message]) => ({
    code,
    message,
    severity,
  })),
});

// The sentences are the ones the API writes.
const contacts = report(
  6,
  [
    "skipped",
    "skipped-properties",
    "3 vCard properties will be skipped: PHOTO (2), X-MOOD (1). Photos are not imported.",
  ],
  [
    "warning",
    "contact-without-name",
    "1 card with no name, email, or phone will be skipped.",
  ],
  [
    "warning",
    "identity-conflict-in-file",
    "Cards 1 (John) and 4 (Johnny) share the UID urn:uuid:9d1f but differ; card 1 is imported and card 4 is skipped.",
  ],
  [
    "info",
    "already-imported",
    "2 contacts were imported before and will be reused.",
  ],
  [
    "skipped",
    "deleted-person-skipped",
    "1 contact was imported before and its person was deleted since; it will be skipped and stay deleted.",
  ],
);

describe("an import's report", () => {
  it("says what comes in, what is worth a look, and what stays out", () => {
    expect(reportLines(contacts, false)).toEqual({
      came: ["3 people"],
      left: [
        "Photos (2), X-MOOD (1)",
        "1 card without a name, email, or phone",
        "2 people who are here already",
        "1 person deleted here, who stays deleted",
      ],
      look: [
        "Two different cards for one person, John and Johnny: the first comes in",
      ],
      named: [],
    });
    expect(reportSummary(contacts)).toBe("3 people, 1 to look at");
  });

  it("adds up what Monica had, and keeps its own names apart", () => {
    const monica = report(
      2,
      [
        "warning",
        "excluded-table",
        "users: 1 source row(s) excluded; credentials, cached counters and historical deliveries are not activated.",
      ],
      [
        "skipped",
        "unsupported-field",
        "contacts.vcard: 2 field value(s) are not imported.",
      ],
      [
        "info",
        "business-records",
        "calls: 1 business record(s) staged for import.",
      ],
      [
        "info",
        "business-records",
        "contact_tag: 9 business record(s) staged for import.",
      ],
      [
        "info",
        "business-records",
        "notes: 12 business record(s) staged for import.",
      ],
      [
        "warning",
        "contact-type-decisions",
        "3 contact method(s) across 3 type(s) need a choice below.",
      ],
    );
    expect(reportLines(monica, true)).toEqual({
      came: ["12 notes, 1 call"],
      left: [],
      look: [],
      named: ["users (1)", "contacts.vcard (2)"],
    });
  });

  it("shows what it has no words for as it came", () => {
    const later = report(1, ["warning", "something-new", "Look at this."]);
    expect(reportLines(later, true).look).toEqual(["Look at this."]);
  });
});
