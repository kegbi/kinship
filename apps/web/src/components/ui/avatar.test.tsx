// @vitest-environment happy-dom
import { act, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Avatar } from "./avatar.tsx";

afterEach(() => vi.unstubAllGlobals());

/** An `Image` that loads, or fails, as soon as it is given a source. */
function stubImages(loads: boolean): void {
  vi.stubGlobal(
    "Image",
    class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      complete = false;
      naturalWidth = 0;
      crossOrigin: string | null = null;
      set src(_value: string) {
        queueMicrotask(() => loads ? this.onload?.() : this.onerror?.());
      }
    },
  );
}

it.each([
  ["shows the picture once it is there", true],
  ["keeps the initials when the picture cannot be shown", false],
])("%s", async (_, loads) => {
  stubImages(loads);
  const { container } = render(
    <Avatar
      avatar={{ color: "#1f6f5c", imageUrl: "/api/v1/people/p/files/f" }}
      initials="AL"
    />,
  );
  expect(container.textContent).toBe("AL");
  await act(() => Promise.resolve());
  expect(container.querySelector("img") !== null).toBe(loads);
  expect(container.textContent).toBe(loads ? "" : "AL");
});
