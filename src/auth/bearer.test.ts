import { expect, it } from "vitest";
import { bearerMatches } from "./bearer.js";

const TOKEN = "a-long-enough-token-for-the-tests-0123456789";

it.each([
  [`Bearer ${TOKEN}`, true],
  [`bearer ${TOKEN}`, true],
  [undefined, false],
  ["", false],
  ["Bearer", false],
  ["Bearer ", false],
  [TOKEN, false],
  [`Basic ${TOKEN}`, false],
  [`Bearer ${TOKEN}x`, false],
  [`Bearer ${TOKEN.slice(1)}`, false],
  [`Bearer ${TOKEN} ${TOKEN}`, false],
])("R-AUTH-01: %s → %s", (header, ok) => {
  expect(bearerMatches(header, TOKEN)).toBe(ok);
});
