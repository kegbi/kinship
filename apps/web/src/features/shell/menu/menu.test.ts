// @vitest-environment happy-dom

import { beforeEach, expect, it } from "vitest";
import { mountMenu } from "./menu.ts";

let toggle: HTMLButtonElement;
let menu: HTMLElement;
let elsewhere: HTMLButtonElement;

beforeEach(() => {
  document.body.innerHTML =
    '<button aria-expanded="false">Add</button><div hidden><input><button class="menu-item">Task</button></div><button>Elsewhere</button>';
  toggle = document.querySelector("button")!;
  menu = document.querySelector("div")!;
  elsewhere = document.querySelector("div ~ button")!;
  mountMenu(toggle, menu);
  toggle.click();
});

const open = () => {
  expect(toggle.getAttribute("aria-expanded")).toBe(String(!menu.hidden));
  return !menu.hidden;
};

it("opens and closes from its button", () => {
  expect(open()).toBe(true);
  toggle.click();
  expect(open()).toBe(false);
});

it("closes once something is chosen, but not for a control inside it", () => {
  menu.querySelector("input")!.click();
  expect(open()).toBe(true);
  menu.querySelector("button")!.click();
  expect(open()).toBe(false);
});

it("closes on Escape and hands the focus back", () => {
  menu.querySelector("input")!.focus();
  document.activeElement!.dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }),
  );
  expect(open()).toBe(false);
  expect(document.activeElement).toBe(toggle);
});

it("closes on a press or a focus elsewhere", () => {
  elsewhere.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect(open()).toBe(false);
  toggle.click();
  menu.querySelector("input")!.focus();
  elsewhere.focus();
  expect(open()).toBe(false);
});
