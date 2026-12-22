// @vitest-environment happy-dom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import {
  jsonResponse,
  problemResponse,
  stubApi,
} from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { CalendarFeedSettings } from "./calendar-feed.tsx";

const SESSION = "GET /api/v1/session";
const READ = "GET /api/v1/settings/calendar-feed";
const CREATE = "POST /api/v1/settings/calendar-feed";
const ROTATE = "POST /api/v1/settings/calendar-feed/rotation";
const REVOKE = "DELETE /api/v1/settings/calendar-feed";

const session = jsonResponse(workspaceSession());
const yesterday = new Date(Date.now() - 86_400_000).toISOString();
const feed = { createdAt: yesterday };
const address = (name: string) => `https://kinship.example.test/${name}.ics`;
const issued = (status: "created" | "rotated", url: string) =>
  jsonResponse({ feed, status, url }, 201);

async function open(): Promise<UserEvent> {
  await renderIsland(<CalendarFeedSettings />);
  await screen.findByRole("button", { name: /Turn on|New address/ });
  return userEvent.setup();
}

const button = (name: string) => screen.getByRole("button", { name });
const shown = () => screen.findByLabelText<HTMLInputElement>("Address");

/** Presses `name`, and again in the question that follows. */
async function confirm(user: UserEvent, name: string): Promise<HTMLElement> {
  await user.click(button(name));
  const question = await screen.findByRole("alertdialog");
  await user.click(within(question).getByRole("button", { name }));
  return question;
}

describe("the calendar feed", () => {
  it("shows its address once, when it is turned on", async () => {
    stubApi({
      [CREATE]: issued("created", address("first")),
      [READ]: jsonResponse({ status: "ready" }),
      [SESSION]: session,
    });
    const user = await open();
    await user.click(button("Turn on"));
    const field = await shown();
    expect(field.value).toBe(address("first"));
    expect(document.activeElement).toBe(field);
    await expectNoAxeViolations();
    await user.click(button("I’ve saved it"));
    expect(document.body.innerHTML).not.toContain(address("first"));
    expect(document.activeElement).toBe(button("New address"));
  });

  it("says when a calendar app read it last, and gives a new address", async () => {
    stubApi({
      [READ]: jsonResponse({
        feed: { ...feed, lastUsedAt: yesterday },
        status: "ready",
      }),
      [ROTATE]: issued("rotated", address("second")),
      [SESSION]: session,
    });
    const user = await open();
    expect(screen.getByText("yesterday")).toBeTruthy();
    await confirm(user, "New address");
    expect((await shown()).value).toBe(address("second"));
  });

  it("turns off once that is confirmed, and stays on when it failed", async () => {
    stubApi({
      [READ]: jsonResponse({ feed, status: "ready" }),
      [REVOKE]: [
        problemResponse(503, { detail: "Try again in a minute." }),
        jsonResponse({ status: "revoked" }),
      ],
      [SESSION]: session,
    });
    const user = await open();
    const question = await confirm(user, "Turn off");
    expect((await within(question).findByRole("alert")).textContent)
      .toBe("Try again in a minute.");
    await user.click(
      within(question).getByRole("button", { name: "Turn off" }),
    );
    await waitFor(() => expect(document.activeElement).toBe(button("Turn on")));
  });

  it("shows how it is when another window changed it first", async () => {
    stubApi({
      [CREATE]: problemResponse(409, { detail: "It exists." }),
      [READ]: [
        jsonResponse({ status: "ready" }),
        jsonResponse({ feed, status: "ready" }),
      ],
      [SESSION]: session,
    });
    const user = await open();
    await user.click(button("Turn on"));
    expect((await screen.findByRole("alert")).textContent)
      .toMatch(/another window/);
    expect(button("Turn off")).toBeTruthy();
  });
});
