import { assert, assertEquals } from "../../../testing/assert.ts";
import { tagKey } from "./tag_key.ts";

Deno.test("a tag's key keeps the letters of every script", () => {
  assertEquals(tagKey("  College Friends! "), "college-friends");
  assert(tagKey("Друзья") !== tagKey("Семья"), "two tags");
  assertEquals(tagKey("Школа № 5"), "школа-5");
  assertEquals(tagKey("Cafe\u0301"), tagKey("Café"));
  assertEquals(tagKey("★"), "★");
  assert(tagKey("❤\uFE0F") !== tagKey("☀\uFE0F"), "two emoji");
  assert(tagKey("#\uFE0F\u20E3") !== tagKey("*\uFE0F\u20E3"), "two keycaps");
  assertEquals(tagKey("❤\uFE0F Family"), tagKey("Family"));
});
