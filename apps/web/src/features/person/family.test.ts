import { expect, it } from "vitest";
import type { RelationshipWithDisplay } from "../../../../../packages/contracts/generated/auth-client.ts";
import { closestFirst, kinWords } from "./family.ts";

it("puts a partner before family, family before friends, and the rest last", () => {
  const labels = [
    "neighbour",
    "friend",
    "ex-partner",
    "grandparent",
    "best friend",
    "sister",
    "wife",
    "sister-in-law",
  ];
  const rows = labels.map((label) => ({
    display: { label },
  } as RelationshipWithDisplay));
  expect(closestFirst(rows).map(({ display }) => display.label)).toEqual([
    "wife",
    "sister",
    "grandparent",
    "sister-in-law",
    "best friend",
    "friend",
    "neighbour",
    "ex-partner",
  ]);
});

it("offers both ends of a kind of relationship, and each word once", () => {
  const type = (forwardLabel: string, reverseLabel: string) => ({
    archived: false,
    forwardLabel,
    id: forwardLabel,
    reverseLabel,
  });
  const words = kinWords([
    type("friend", "friend"),
    type("mentor", "protégé"),
    type("parent", "child"),
    type("child", "parent"),
  ]);
  expect(
    words.map(({ label, reversed, typeId }) => [label, typeId, reversed]),
  ).toEqual([
    ["friend", "friend", false],
    ["mentor", "mentor", false],
    ["protégé", "mentor", true],
    ["parent", "parent", false],
    ["child", "child", false],
  ]);
});
