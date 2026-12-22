// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import { jsonResponse, stubApi } from "../../../testing/api.ts";
import { ids, revision } from "../../../testing/fixtures.ts";
import {
  keepContact,
  looksLikeContact,
  personInput,
  splitName,
} from "./create.ts";

const FACTS = "GET /api/v1/people/:personId/facts/contact-methods";
const KEEP = "POST /api/v1/people/:personId/facts/contact-methods";

const contactType = (id: string, name: string) => ({
  id: id.repeat(8) + "-0000-4000-8000-000000000000",
  kind: "contact-type",
  name,
});
const telegram = contactType("a", "Telegram");
const phone = contactType("b", "Home phone");
const mobile = contactType("c", "Mobile");
const email = contactType("d", "E-mail");

const facts = (options: readonly unknown[], records: readonly unknown[] = []) =>
  jsonResponse({
    options,
    personUpdatedAt: revision,
    records,
    status: "ready",
  });

describe("the names of a new person", () => {
  it("splits what was typed into a first and a last name", () => {
    expect(splitName(" John  Doe ")).toEqual({
      familyName: "Doe",
      givenName: "John",
    });
    expect(splitName("Nana")).toEqual({ familyName: "", givenName: "Nana" });
  });

  it("marks somebody without a first name as not fully known", () => {
    expect(personInput({ givenName: " ", nickname: " Johnny " })).toEqual({
      givenName: "",
      isPartial: true,
      nickname: "Johnny",
    });
    expect(personInput({ familyName: "Doe", givenName: "John" })).toEqual({
      familyName: "Doe",
      givenName: "John",
      isPartial: false,
    });
  });

  it("does not take a middle name alone for a person", () => {
    expect(personInput({ middleName: "Maria" })).toBeUndefined();
  });
});

describe("a phone number or an email", () => {
  it.each([
    ["+1 (555) 0100", true],
    ["555 0100 ext. 12", true],
    ["john.doe@example.test", true],
    ["ask Jane", false],
    ["john doe@example.test", false],
  ])("reads %s", (value, expected) => {
    expect(looksLikeContact(value)).toBe(expected);
  });

  it.each([
    ["+1 555 0100", [telegram, phone, mobile, email], mobile.id],
    ["+1 555 0100", [telegram, phone, email], phone.id],
    ["john.doe@example.test", [telegram, phone, email], email.id],
  ])("keeps %s under the contact type that fits", async (value, types, id) => {
    const api = stubApi({
      [FACTS]: facts(types),
      [KEEP]: jsonResponse({}, 201),
    });
    expect((await keepContact(ids.person, value, ids.workspace)).ok).toBe(true);
    expect(api.bodies()).toEqual([
      expect.objectContaining({
        expectedPersonUpdatedAt: revision,
        typeId: id,
        value,
      }),
    ]);
  });

  it("does not save one that is already there", async () => {
    const value = "+1 555 0100";
    const api = stubApi({
      [FACTS]: facts([mobile], [{
        section: "contact-methods",
        value: { section: "contact-methods", value },
      }]),
    });
    expect((await keepContact(ids.person, value, ids.workspace)).ok).toBe(true);
    expect(api.bodies()).toEqual([]);
  });

  it("says when no contact type fits", async () => {
    stubApi({ [FACTS]: facts([telegram]) });
    const answer = await keepContact(ids.person, "+1 555 0100", ids.workspace);
    expect(answer.ok).toBe(false);
  });
});
