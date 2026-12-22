import { expect, it } from "vitest";
import { type Counts, whatGoes } from "./workspace-danger.ts";

it("names only what is there, counted, before what always goes", () => {
  const counts = {
    integrations: 2,
    journalPosts: 1,
    members: 4,
    notes: 0,
    people: 1_234,
    relationships: 1,
  } as Counts;
  const words = whatGoes(counts).replaceAll("\u00a0", " ");
  expect(words).toMatch(
    /^1,234 people, 1 relationship, 1 journal entry, connected services, /,
  );
  expect(words).not.toMatch(/member|note/);
});
