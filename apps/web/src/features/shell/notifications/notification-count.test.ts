// @vitest-environment happy-dom

import { screen } from "@testing-library/react";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import {
  type ApiAnswer,
  deferred,
  jsonResponse,
  problemResponse,
  stubApi,
} from "../../../testing/api.ts";
import { drawShell, element } from "../../../testing/render.tsx";
import { shellMarkup } from "../../../testing/shell.ts";
import {
  mountNotificationCount,
  type NotificationPanelModule,
} from "./notification-count.ts";

// The faked interval is also what Testing Library polls with.
const { waitFor } = vi;
const MINUTE = 60_000;
const page = (unreadCount: number) => ({
  items: [],
  status: "ready",
  unreadCount,
});
const unread = (count: number) => jsonResponse(page(count));

function start(answers: ApiAnswer | readonly ApiAnswer[]) {
  const api = stubApi({ "GET /api/v1/notifications": answers });
  drawShell(shellMarkup());
  element("#protected-shell").hidden = false;
  const mountNotificationBell = vi.fn(() => () => undefined);
  const load = vi.fn<() => Promise<NotificationPanelModule>>()
    .mockResolvedValue({ mountNotificationBell });
  onTestFinished(mountNotificationCount("circle", load));
  return { api, load, mountNotificationBell };
}

const bell = () => screen.getByRole("button", { name: /^Notifications/ });
const says = (name: string) =>
  waitFor(() => expect(bell().getAttribute("aria-label")).toBe(name));
const minutes = (count: number) => vi.advanceTimersByTimeAsync(count * MINUTE);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
});

it("counts what is unread each minute, but not while nobody looks", async () => {
  const { api } = start([unread(3), unread(100)]);
  await says("Notifications, 3 unread");
  expect(bell().textContent).toBe("3");
  await minutes(1);
  await says("Notifications, more than 99 unread");
  expect(bell().textContent).toBe("99+");
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: "hidden",
  });
  onTestFinished(() =>
    void Reflect.deleteProperty(document, "visibilityState")
  );
  await minutes(3);
  expect(api.calls()).toHaveLength(2);
});

it("keeps the last count when it cannot be read", async () => {
  const { api } = start([unread(2), problemResponse(503)]);
  await says("Notifications, 2 unread");
  await minutes(1);
  await waitFor(() => expect(api.calls()).toHaveLength(2));
  await says("Notifications, 2 unread");
});

it("hands the bell over on the first press, with what it last read", async () => {
  const late = deferred<Response>();
  const { api, load, mountNotificationBell } = start([unread(4), late.promise]);
  await says("Notifications, 4 unread");
  await minutes(1);
  bell().click();
  bell().click();
  await waitFor(() => expect(mountNotificationBell).toHaveBeenCalled());
  expect(mountNotificationBell.mock.calls).toEqual([
    [document, { initialPage: page(4), openOnReady: true }],
  ]);
  expect(load).toHaveBeenCalledOnce();
  // From here the panel reads; an answer still on its way changes nothing.
  late.resolve(unread(9));
  await minutes(3);
  expect(api.calls()).toHaveLength(2);
  await says("Notifications, 4 unread");
});

it("says so when the panel did not load, and tries again on the next press", async () => {
  const { load, mountNotificationBell } = start(unread(0));
  load.mockRejectedValueOnce(new Error("offline"));
  bell().click();
  await waitFor(() =>
    expect(screen.getAllByRole("button", { name: "Dismiss" })).toHaveLength(1)
  );
  bell().click();
  await waitFor(() => expect(mountNotificationBell).toHaveBeenCalled());
});
