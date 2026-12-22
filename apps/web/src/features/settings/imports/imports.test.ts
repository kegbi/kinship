import { describe, expect, it } from "vitest";
import type { ImportSummary } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { importHref, pastImports, readImportFile } from "./imports.ts";

const file = (content: BlobPart, name: string, type = "") =>
  new File([content], name, { type });

describe("a file to import", () => {
  it.each([
    ["contacts.vcf", "BEGIN:VCARD\nFN:Jane Doe\nEND:VCARD", "vcard"],
    ["contacts.csv", "Name;Email\nJane;jane@example.test", "csv"],
    ["numbers.csv", "#;Name\n1;Jane", "csv"],
    ["dump.txt", "# Monica\nSET FOREIGN_KEY_CHECKS=0;", "monica-sql"],
    ["dump.sql", "INSERT INTO notes VALUES ('\nBEGIN:VCARD');", "monica-sql"],
    [
      "monica.json",
      JSON.stringify({ format: "monica-json", tables: {}, version: 1 }),
      "monica-json",
    ],
  ])("is known by what is in it: %s", async (name, content, format) => {
    await expect(readImportFile(file(content, name))).resolves.toMatchObject({
      source: { format },
    });
  });

  it("is refused before it is sent when it cannot be read", async () => {
    const latin1 = new Uint8Array([0x4e, 0x61, 0x6d, 0x65, 0x0a, 0xe9]);
    const refused = [
      file("", "empty.csv"),
      file(latin1, "latin1.csv"),
      file('{"format":"monica-json","version":2}', "newer.json"),
      file("holiday photo", "photo.jpg"),
      file("x".repeat(1_500_001), "large.csv"),
    ];
    for (const one of refused) {
      expect(await readImportFile(one)).toEqual({
        problem: expect.any(String),
      });
    }
  });
});

it("sets aside a file that was given up for one that came in", () => {
  const run = (importId: string, status: ImportSummary["status"]) =>
    ({ importId, status }) as ImportSummary;
  const { aside, shown } = pastImports([
    run("a", "pending"),
    run("b", "completed"),
    run("c", "dry_run"),
    run("d", "failed"),
  ]);
  expect(shown.map(importHref)).toEqual([
    "/app/settings/import/new?import=a",
    "/app/settings/import/b",
    "/app/settings/import/d",
  ]);
  expect(aside.map(importHref)).toEqual(["/app/settings/import/new?import=c"]);
});
