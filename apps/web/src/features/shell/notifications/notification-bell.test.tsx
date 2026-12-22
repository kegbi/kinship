// @vitest-environment happy-dom

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import type { NotificationsPage } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  type ApiAnswer,
  type ApiRoutes,
  deferred,
  jsonResponse,
  problemResponse,
  stubApi,
} from "../../../testing/api.ts";
import { ids, workspaceSession } from "../../../testing/fixtures.ts";
import { drawShell, element, mountSettled } from "../../../testing/render.tsx";
import { shellMarkup } from "../../../testing/shell.ts";
import {
  mountNotificationBell,
  type NotificationBellProps,
} from "./notification-bell.tsx";

const SESSION = "GET /api/v1/session";
const FEED = "GET /api/v1/notifications";
const READ = "PATCH /api/v1/member/ui-state";

const reminder = (hour: number, unread: boolean) => ({
  href: `/app/people/${ids.person}?section=reminders`,
  id: `00000000-0000-4000-8000-0000000000${hour}`,
  kind: "reminder",
  occurredAt: `2026-09-28T${hour}:00:00.000Z`,
  person: { archived: false, id: ids.person, name: "Ada Lovelace" },
  title: `Call Ada at ${hour}`,
  unread,
});
const page = (items: readonly unknown[], unreadCount: number) => ({
  items,
  status: "ready",
  unreadCount,
});
const feed = (...of: Parameters<typeof page>) => jsonResponse(page(...of));

async function mount(
  answers: ApiAnswer | readonly ApiAnswer[],
  options: {
    readonly props?: NotificationBellProps;
    readonly routes?: ApiRoutes;
  } = {},
) {
  const api = stubApi({
    [FEED]: answers,
    [SESSION]: jsonResponse(workspaceSession()),
    ...options.routes,
  });
  drawShell(shellMarkup());
  element("#protected-shell").hidden = false;
  await mountSettled(() =>
    Promise.resolve(mountNotificationBell(document, options.props))
  );
  return api;
}

const user = userEvent.setup();
const bell = () => screen.getByRole("button", { name: /^Notifications/ });
const says = (name: string) =>
  waitFor(() => expect(bell().getAttribute("aria-label")).toBe(name));
const panel = () => screen.findByRole("dialog", { name: "Notifications" });

beforeEach(() => sessionStorage.clear());

it("shows what is new, and marks it read", async () => {
  const unread = feed([reminder(12, true), reminder(11, false)], 1);
  const api = await mount([unread, unread, feed([reminder(12, false)], 0)], {
    routes: { [READ]: jsonResponse({ status: "ready", uiState: {} }) },
  });
  await says("Notifications, 1 unread");
  await user.click(bell());
  const list = within(await panel());
  const [newest, older] = await list.findAllByRole("link");
  expect(newest!.textContent).toMatch(/^Unread:Call Ada at 12/);
  expect(newest!.getAttribute("href"))
    .toBe(`/app/people/${ids.person}?section=reminders`);
  expect(older!.textContent).toMatch(/^Call Ada at 11/);
  await expectNoAxeViolations(await panel());
  await user.click(list.getByRole("button", { name: "Mark all read" }));
  await says("Notifications");
  expect(api.bodies()).toEqual([
    { notificationsReadThrough: "2026-09-28T12:00:00.000Z" },
  ]);
  // The button is gone, so the focus moves to the heading above the list.
  expect(list.queryByRole("button", { name: "Mark all read" })).toBeNull();
  expect(document.activeElement).toBe(list.getByRole("heading"));
  // One more read, so that an older answer cannot bring them back.
  await waitFor(() =>
    expect(api.calls().filter((call) => call === FEED)).toHaveLength(3)
  );
});

it("closes with Escape and gives the focus back to the bell", async () => {
  await mount(feed([], 0));
  await user.click(bell());
  await panel();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(bell());
});

it("offers to try again, and leaves them unread when marking failed", async () => {
  const unread = feed([reminder(12, true)], 1);
  await mount([problemResponse(503), problemResponse(503), unread], {
    routes: { [READ]: problemResponse(503, { detail: "Not now." }) },
  });
  await user.click(bell());
  const list = within(await panel());
  await user.click(await list.findByRole("button", { name: "Try again" }));
  await user.click(await list.findByRole("button", { name: "Mark all read" }));
  await waitFor(() =>
    expect(list.getByRole("status").textContent).toBe("Not now.")
  );
  await says("Notifications, 1 unread");
});

it("reads again at intervals, but not while nobody looks", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const api = await mount([feed([], 0), feed([reminder(12, true)], 1)], {
    props: { refreshMs: 40 },
  });
  await act(() => vi.advanceTimersByTimeAsync(40));
  await says("Notifications, 1 unread");
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: "hidden",
  });
  onTestFinished(() =>
    void Reflect.deleteProperty(document, "visibilityState")
  );
  const read = api.calls().length;
  await act(() => vi.advanceTimersByTimeAsync(200));
  expect(api.calls()).toHaveLength(read);
});

it("opens by itself for the press that loaded it, once the session is known", async () => {
  const session = deferred<Response>();
  await mount(feed([reminder(12, true)], 1), {
    props: {
      initialPage: page([reminder(12, true)], 1) as NotificationsPage,
      openOnReady: true,
    },
    routes: { [SESSION]: session.promise },
  });
  await says("Notifications, 1 unread");
  expect(screen.queryByRole("dialog")).toBeNull();
  session.resolve(jsonResponse(workspaceSession()));
  await act(() => session.promise);
  expect(within(await panel()).getAllByRole("link")).toHaveLength(1);
});

it("leaves a page whose session has ended", async () => {
  const api = await mount([], {
    routes: {
      "POST /api/v1/application-entry": problemResponse(409),
      [SESSION]: problemResponse(401, { code: "authentication_required" }),
    },
  });
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: /^Notifications/ })).toBeNull()
  );
  expect(api.calls()).not.toContain(FEED);
});
