import { expect, it } from "vitest";
import { deviceName, sessionAddress } from "./security-sessions.ts";

const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";
const WEBKIT = "AppleWebKit/537.36 (KHTML, like Gecko)";

it.each([
  ["Chrome on Windows", `${WINDOWS} ${WEBKIT} Chrome/140.0 Safari/537.36`],
  [
    "Edge on Windows",
    `${WINDOWS} ${WEBKIT} Chrome/140.0 Safari/537.36 Edg/140.0`,
  ],
  [
    "Firefox on Linux",
    "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
  ],
  [
    "Safari on Mac",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  ],
  [
    "Safari on iPhone",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  ],
  [
    "Chrome on Android",
    `Mozilla/5.0 (Linux; Android 15; Pixel 9) ${WEBKIT} Chrome/140.0 Mobile Safari/537.36`,
  ],
  ["Windows", WINDOWS],
  ["Unknown browser", "curl/8.9"],
  ["Unknown browser", undefined],
])("calls a session %s", (name, userAgent) => {
  expect(deviceName(userAgent)).toBe(name);
});

it("says an address without the mask of a single host", () => {
  const from = (ipAddress: string) =>
    sessionAddress({ ipAddress } as Parameters<typeof sessionAddress>[0]);
  expect(from("192.0.2.1/32")).toBe("192.0.2.1");
  expect(from("2001:db8::1/128")).toBe("2001:db8::1");
  expect(from("192.0.2.1")).toBe("192.0.2.1");
});
