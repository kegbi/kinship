// @vitest-environment happy-dom

import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TOAST_REGION } from "../../../testing/shell.ts";
import { clearToasts, showToast, showToastOnce } from "./toasts.ts";

const SIX_SECONDS = 6_000;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `${TOAST_REGION}<button>Elsewhere</button>`;
});
afterEach(() => {
  clearToasts();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

const shown = () =>
  screen.queryAllByRole("listitem").map((item) =>
    item.querySelector("p")!.textContent
  );
const region = () => screen.getByRole("list", { name: "Messages" });
const dismiss = () =>
  screen.getAllByRole<HTMLButtonElement>("button", { name: "Dismiss" });

it("says something for a while, and an error until it is dismissed", () => {
  showToast({ message: "Task added.", tone: "success" });
  showToast({ message: "That didn’t save.", tone: "error" });
  vi.advanceTimersByTime(SIX_SECONDS - 1);
  expect(shown()).toEqual(["Task added.", "That didn’t save."]);
  vi.advanceTimersByTime(60_000);
  expect(shown()).toEqual(["That didn’t save."]);
  dismiss()[0]!.click();
  expect(shown()).toEqual([]);
});

it("offers one thing to do about it, and is gone once that is done", () => {
  const onSelect = vi.fn();
  showToast({ action: { label: "Undo", onSelect }, message: "Archived." });
  screen.getByRole("button", { name: "Undo" }).click();
  expect(onSelect).toHaveBeenCalledOnce();
  expect(shown()).toEqual([]);
});

it("shows three at most, the newest ones", () => {
  showToast({ message: "1", tone: "error" });
  for (const message of ["2", "3", "4"]) showToast({ message });
  expect(shown()).toEqual(["2", "3", "4"]);
});

it("waits while someone reads it, with the pointer or the focus on it", () => {
  showToast({ message: "Task added." });
  fireEvent.pointerEnter(region());
  dismiss()[0]!.focus();
  fireEvent.pointerLeave(region());
  vi.advanceTimersByTime(SIX_SECONDS * 2);
  expect(shown()).toEqual(["Task added."]);
  screen.getByRole("button", { name: "Elsewhere" }).focus();
  vi.advanceTimersByTime(SIX_SECONDS);
  expect(shown()).toEqual([]);
});

it("moves the focus to the next one when the one holding it goes", () => {
  showToast({ message: "First" });
  showToast({ message: "Second" });
  const [first, second] = dismiss();
  first!.focus();
  first!.click();
  expect(document.activeElement).toBe(second);
});

it("says a failure that every try repeats once, until it is dismissed", () => {
  const fail = () =>
    showToastOnce({ message: "That didn’t load.", tone: "error" });
  fail();
  fail();
  expect(shown()).toEqual(["That didn’t load."]);
  dismiss()[0]!.click();
  fail();
  expect(shown()).toEqual(["That didn’t load."]);
});

it("does nothing on a page without a place for messages", () => {
  document.body.innerHTML = "";
  expect(() => showToast({ message: "Task added." })).not.toThrow();
});
