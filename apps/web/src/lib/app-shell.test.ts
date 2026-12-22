// @vitest-environment happy-dom
import { fireEvent } from "@testing-library/dom";
import { describe, expect, it } from "vitest";
import { drawShell, element } from "../testing/render.tsx";
import { mountSettingsSearch } from "./app-shell.ts";

const input = () => element<HTMLInputElement>("#settings-search");
const groups = () => element("[data-settings-groups]");
const said = () => element("[role=status]").textContent;
const search = (value: string) =>
  fireEvent.input(input(), { target: { value } });
/** The settings on offer. */
const found = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-search]"))
    .filter((entry) => !entry.hidden && !entry.closest("ul")!.hidden)
    .map((entry) => entry.textContent);

function draw(typed = ""): void {
  drawShell(`
    <input id="settings-search" value="${typed}">
    <div data-settings-groups></div>
    <ul data-settings-found hidden>
      <li data-search="Theme Preferences dark light" hidden>Theme</li>
      <li data-search="Time zone Preferences clock" hidden>Time zone</li>
      <li data-search="Members people" hidden>Members</li>
    </ul>
    <p role="status" data-settings-nothing></p>
  `);
  mountSettingsSearch();
}

describe("finding a setting", () => {
  it("swaps the groups for the settings that have every word", () => {
    draw();
    expect(found()).toEqual([]);
    search("preferences");
    expect(found()).toEqual(["Theme", "Time zone"]);
    expect(groups().hidden).toBe(true);
    search("  CLOCK prefer ");
    expect(found()).toEqual(["Time zone"]);
    search("");
    expect(found()).toEqual([]);
    expect(groups().hidden).toBe(false);
  });

  it("finds a word typed in the other keyboard layout", () => {
    draw();
    search("еруьу");
    expect(found()).toEqual(["Theme"]);
  });

  it("says when there is nothing, and only then", () => {
    draw();
    search("passkey");
    expect(found()).toEqual([]);
    expect(said()).toContain("passkey");
    search("theme");
    expect(said()).toBe("");
  });

  it("never offers what the shell took away for the member's role", () => {
    draw();
    element("[data-search^=Members]").remove();
    search("members");
    expect(found()).toEqual([]);
  });

  it("answers what was typed before it was ready", () => {
    draw("theme");
    expect(found()).toEqual(["Theme"]);
  });
});
