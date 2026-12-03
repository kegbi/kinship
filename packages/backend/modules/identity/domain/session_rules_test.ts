import { assertEquals } from "../../../testing/assert.ts";
import {
  MFA_CHALLENGE_MILLISECONDS,
  MFA_CHALLENGE_SECONDS,
} from "./session_rules.ts";

Deno.test("[REL-139] a proved password waits fifteen minutes for its second factor", () => {
  assertEquals(MFA_CHALLENGE_MILLISECONDS, 15 * 60_000);
  assertEquals(MFA_CHALLENGE_SECONDS, 15 * 60);
});
