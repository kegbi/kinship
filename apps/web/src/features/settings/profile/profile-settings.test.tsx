// @vitest-environment happy-dom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { expectNoAxeViolations } from "../../../testing/a11y.ts";
import { jsonResponse, stubApi } from "../../../testing/api.ts";
import { workspaceSession } from "../../../testing/fixtures.ts";
import { renderIsland } from "../../../testing/render.tsx";
import { ProfileSettingsForm } from "./profile-settings.tsx";

it("saves the member's name; the address they sign in with stays", async () => {
  const profile = {
    email: "john@example.test",
    firstName: "John",
    lastName: "Doe",
  };
  const api = stubApi({
    "GET /api/v1/session": jsonResponse(workspaceSession()),
    "* /api/v1/settings/profile": jsonResponse({ profile, status: "ready" }),
  });
  await renderIsland(<ProfileSettingsForm />);
  const user = userEvent.setup();
  const first = await screen.findByLabelText<HTMLInputElement>("First name");
  expect(screen.getByLabelText("Email")).toHaveProperty("disabled", true);
  await user.clear(first);
  await user.type(first, " Jane ");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(api.bodies()).toEqual([{ firstName: "Jane", lastName: "Doe" }])
  );
  await expectNoAxeViolations();
});
