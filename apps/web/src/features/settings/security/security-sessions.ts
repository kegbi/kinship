/** A session, told apart from the others the way its owner would. */

import type { MemberSession } from "../../../../../../packages/contracts/generated/auth-client.ts";

/** The first that matches names it: Edge also says Chrome, Chrome also Safari. */
const BROWSERS: readonly (readonly [RegExp, string])[] = [
  [/Edg/, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser/, "Samsung Internet"],
  [/Firefox|FxiOS/, "Firefox"],
  [/Chrome|CriOS/, "Chrome"],
  [/Safari/, "Safari"],
];
const DEVICES: readonly (readonly [RegExp, string])[] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/CrOS/, "ChromeOS"],
  [/Windows/, "Windows"],
  [/Mac OS X|Macintosh/, "Mac"],
  [/Linux|X11/, "Linux"],
];

/** "Chrome on Windows", as far as the browser said what it is. */
export function deviceName(userAgent: string | undefined): string {
  const named = (names: typeof BROWSERS) =>
    names.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1];
  const browser = named(BROWSERS);
  const device = named(DEVICES);
  if (browser && device) return `${browser} on ${device}`;
  return browser ?? device ?? "Unknown browser";
}

/** The address it was last used from, without the mask of a single host. */
export function sessionAddress(session: MemberSession): string | undefined {
  return session.ipAddress?.replace(/\/(?:32|128)$/, "");
}
