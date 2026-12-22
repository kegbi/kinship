// @vitest-environment happy-dom

import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, onTestFinished, vi } from "vitest";
import { memberOf } from "../../lib/member.ts";
import { jsonResponse, stubApi } from "../../testing/api.ts";
import { ids, workspaceSession } from "../../testing/fixtures.ts";
import { renderIsland } from "../../testing/render.tsx";
import { ReminderForm } from "./reminder-form.tsx";

async function open() {
  vi.useFakeTimers({
    now: new Date("2026-12-21T16:05:00Z"),
    toFake: ["Date"],
  });
  onTestFinished(() => void vi.useRealTimers());
  const api = stubApi({
    "POST /api/v1/reminders": jsonResponse(
      { reminder: {}, status: "created" },
      201,
    ),
  });
  const saved = vi.fn();
  await renderIsland(
    <ReminderForm
      member={memberOf(workspaceSession())!}
      onCancel={() => undefined}
      onSaved={saved}
      person={{ id: ids.person, name: "Ada" }}
    />,
  );
  const user = userEvent.setup();
  return {
    add: () => user.click(screen.getByRole("button", { name: "Add reminder" })),
    api,
    fill: async (label: string, text: string) => {
      const field = screen.getByLabelText(label);
      await user.clear(field);
      await user.click(field);
      await user.paste(text);
    },
    saved,
    user,
  };
}

it("does not take a reminder for earlier today", async () => {
  const form = await open();
  await form.fill("Remind me to", "Call Ada");
  await form.fill("On", "2026-12-21");
  await form.fill("At", "16:00");
  await form.add();
  screen.getByText(/still to come/u);
  expect(document.activeElement).toBe(screen.getByLabelText("On"));
  await form.fill("At", "16:30");
  await form.add();
  await waitFor(() => expect(form.saved).toHaveBeenCalledOnce());
  expect(form.api.bodies()).toEqual([
    expect.objectContaining({ anchorOn: "2026-12-21", sendTime: "16:30" }),
  ]);
});

it("reminds again after any number of weeks", async () => {
  const form = await open();
  await form.fill("Remind me to", "Water the plants");
  await form.user.selectOptions(
    screen.getByRole("combobox", { name: "Repeat" }),
    "Another",
  );
  await form.user.selectOptions(
    screen.getByLabelText("Days, weeks, months, or years"),
    "weeks",
  );
  await form.fill("How many", "500");
  await form.add();
  screen.getByText(/from 1 to 100/u);
  await form.fill("How many", "10");
  await form.add();
  await waitFor(() => expect(form.saved).toHaveBeenCalledOnce());
  expect(form.api.bodies()).toEqual([
    expect.objectContaining({
      personId: ids.person,
      recurrenceInterval: 10,
      recurrenceUnit: "week",
      title: "Water the plants",
    }),
  ]);
});
