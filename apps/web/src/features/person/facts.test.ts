import { describe, expect, it } from "vitest";
import type {
  ProfileFactOption,
  ProfileFactRecord,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { callIcon, mailIcon, messageIcon } from "../../lib/icons.ts";
import {
  addressLine,
  contactLines,
  contactTypeFor,
  type Fact,
  factsOf,
  latestWorkFirst,
  petLine,
  workLine,
} from "./facts.ts";

const options: readonly ProfileFactOption[] = [
  { id: "mobile", kind: "contact-type", name: "Mobile" },
  { id: "email", kind: "contact-type", name: "Email" },
  { id: "signal", kind: "contact-type", name: "Signal" },
  { id: "work", kind: "contact-label", name: "Work" },
  { id: "dog", kind: "pet-category", name: "Dog" },
];

function fact<Section extends ProfileFactRecord["section"]>(
  value: Fact<Section>["value"],
  id = "1",
): Fact<Section> {
  return {
    id,
    section: value.section,
    updatedAt: "2026-01-01T00:00:00Z",
    value,
  } as unknown as Fact<Section>;
}
const contact = (value: string, typeId: string, labelIds: string[] = []) =>
  fact<"contact-methods">({
    isPrimary: false,
    labelIds,
    section: "contact-methods",
    typeId,
    value,
  }, value);

describe("ways to reach somebody", () => {
  it("leads to a call or a letter by how it is written", () => {
    expect(
      contactLines([
        contact("+1 555 0100", "mobile"),
        contact("john.doe@example.test", "email"),
        contact("johnny.42", "signal"),
      ], options),
    ).toEqual([
      { href: "tel:+15550100", icon: callIcon, text: "+1 555 0100" },
      {
        href: "mailto:john.doe@example.test",
        icon: mailIcon,
        text: "john.doe@example.test",
      },
      { icon: messageIcon, note: "Signal", text: "johnny.42" },
    ]);
  });

  it("says which is which only when two look the same", () => {
    const lines = contactLines([
      contact("+1 555 0100", "mobile"),
      contact("+1 555 0101", "mobile", ["work"]),
    ], options);
    expect(lines.map(({ note }) => note)).toEqual(["Mobile", "Work"]);
  });

  it("takes the link the server gave", () => {
    const lines = contactLines([contact("@johnny", "signal")], options, [{
      href: "https://signal.me/#johnny",
      id: "@johnny",
      kind: "im",
      label: "Signal",
      value: "@johnny",
    }]);
    expect(lines[0]?.href).toBe("https://signal.me/#johnny");
  });
});

it("says where somebody lives and what the place is", () => {
  const line = addressLine(
    fact<"addresses">({
      city: "Portland",
      displayName: "Home",
      isPrimary: true,
      labelIds: [],
      section: "addresses",
      street: "12 Alder Street",
    }),
    options,
  );
  expect(line).toMatchObject({
    note: "Home",
    text: "12 Alder Street, Portland",
  });
  expect(line.href).toContain("12%20Alder%20Street%2C%20Portland");
});

it("says what somebody does and since when, the present first", () => {
  const work = (id: string, value: Partial<Fact<"work">["value"]>) =>
    fact<"work">(
      { isCurrent: false, section: "work", title: "Designer", ...value },
      id,
    );
  const jobs = [
    work("old", { endOn: "2017-05-01", startOn: "2012-01-01" }),
    work("now", {
      isCurrent: true,
      organizationName: "Acme Studio",
      startOn: "2021-09-01",
    }),
    work("mid", { endOn: "2021-08-01" }),
  ];
  expect(latestWorkFirst(jobs).map(({ id }) => id))
    .toEqual(["now", "mid", "old"]);
  expect(latestWorkFirst(jobs).map((job) => workLine(job, "en"))).toMatchObject(
    [
      { note: "since 2021", text: "Designer at Acme Studio" },
      { note: "until 2021", text: "Designer" },
      { note: "2012–2017", text: "Designer" },
    ],
  );
});

it("names a pet, or its kind when it has no name", () => {
  const pet = (value: Partial<Fact<"pets">["value"]>) =>
    petLine(fact<"pets">({ section: "pets", ...value }), options);
  expect(pet({ categoryId: "dog", name: "Biscuit" })).toMatchObject({
    note: "Dog",
    text: "Biscuit",
  });
  expect(pet({ categoryId: "dog" })).toMatchObject({ text: "Dog" });
});

it("keeps only the records of the section asked for", () => {
  const pet = fact<"pets">({ name: "Biscuit", section: "pets" });
  expect(factsOf([pet, contact("a@b.test", "email")], "pets")).toEqual([pet]);
});

it("tells the kind of a contact by how it is written", () => {
  const types = [
    "Email",
    "Home phone",
    "Instagram",
    "Mobile",
    "Telegram",
    "Website",
  ].map((name) => ({ id: name, name }));
  const kinds = [
    "john.doe@example.test",
    "+1 (555) 010-0100",
    "https://www.instagram.com/johndoe",
    "t.me/johndoe",
    "johndoe.example",
    "@johndoe",
    "",
  ].map((value) => contactTypeFor(value, types));
  expect(kinds).toEqual([
    "Email",
    "Mobile",
    "Instagram",
    "Telegram",
    "Website",
    undefined,
    undefined,
  ]);
});
