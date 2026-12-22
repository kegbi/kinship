// @vitest-environment happy-dom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { renderIsland } from "../../testing/render.tsx";
import { TimezoneSelect } from "./timezone-select.tsx";

const user = userEvent.setup();

async function open() {
  await renderIsland(
    <form>
      <label htmlFor="zone">Time zone</label>
      <TimezoneSelect defaultValue="UTC" id="zone" name="zone" />
      <button type="button">Save</button>
    </form>,
  );
  const input = screen.getByRole<HTMLInputElement>("combobox", {
    name: "Time zone",
  });
  return { input, sent: () => new FormData(input.form!).getAll("zone") };
}

it("finds a time zone by a part of its name, with the keyboard", async () => {
  const { input, sent } = await open();
  await user.clear(input);
  await user.type(input, "moscow");
  await screen.findByRole("option", { name: "Europe/Moscow" });
  await user.keyboard("{ArrowDown}{Enter}");
  await waitFor(() => expect(sent()).toEqual(["Europe/Moscow"]));
});

// An older name, such as one an import brought, is a time zone too, and only
// the form can tell a mistake from it.
it.each(["US/Eastern", "Not/AZone"])(
  "leaves %s as it was typed for the form to judge",
  async (typed) => {
    const { input, sent } = await open();
    await user.clear(input);
    await user.type(input, typed);
    await user.tab();
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(sent()).toEqual([typed]);
  },
);
