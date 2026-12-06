import { describe, expect, it } from "vitest";
import {
  BLOCK_MS,
  GuessLimit,
  hashPassword,
  isPasswordHash,
  MAX_GUESSES,
  passwordMatches,
} from "./password.js";
import { withLogin } from "./setup.js";

const PASSWORD = "correct horse battery";
const yes = (): Promise<boolean> => Promise.resolve(true);
const no = (): Promise<boolean> => Promise.resolve(false);

it("matches only the right password, and hides it", async () => {
  const hash = await hashPassword(PASSWORD);
  expect(isPasswordHash(hash)).toBe(true);
  expect(hash).not.toContain(PASSWORD);
  expect(hash).not.toContain("$"); // Compose would read a variable
  expect(await passwordMatches(PASSWORD, hash)).toBe(true);
  for (const wrong of ["", "correct horse batter", PASSWORD.toUpperCase()])
    expect(await passwordMatches(wrong, hash)).toBe(false);
  expect(await passwordMatches("", "")).toBe(false);
  expect(await hashPassword(PASSWORD)).not.toBe(hash); // salted
});

describe("the limit on guesses (Q156)", () => {
  it("blocks for 15 minutes after 5 wrong passwords, even the right one", async () => {
    let now = 1_000_000;
    const limit = new GuessLimit(() => now);
    for (let i = 0; i < MAX_GUESSES; i++) expect(await limit.attempt(no)).toBe("wrong");
    expect(await limit.attempt(yes)).toBe("blocked");
    now += BLOCK_MS - 1;
    expect(await limit.attempt(yes)).toBe("blocked");
    now += 1;
    expect(await limit.attempt(yes)).toBe("ok");
  });

  it("forgets wrong passwords after a right one", async () => {
    const limit = new GuessLimit();
    for (let round = 0; round < 3; round++) {
      for (let i = 1; i < MAX_GUESSES; i++) expect(await limit.attempt(no)).toBe("wrong");
      expect(await limit.attempt(yes)).toBe("ok");
    }
  });

  it("checks no more than 5 of many sent at once", async () => {
    const limit = new GuessLimit();
    let checked = 0;
    const slow = async (): Promise<boolean> => {
      checked += 1;
      await new Promise((r) => setTimeout(r, 10));
      return false;
    };
    await Promise.all(Array.from({ length: 50 }, () => limit.attempt(slow)));
    expect(checked).toBe(MAX_GUESSES);
    expect(limit.blockedMs()).toBeGreaterThan(0);
  });
});

describe("auth:setup", () => {
  const value = (text: string, name: string): string | undefined =>
    new RegExp(`^${name}=(.*)$`, "m").exec(text)?.[1];

  it("fills in .env, and later changes only the password", async () => {
    const first = await withLogin("A=1\nSAGWAN_SIGNING_KEY=\n# note", PASSWORD);
    expect(first).toMatch(/^A=1\nSAGWAN_SIGNING_KEY=[\w-]{43}\n# note\n/);
    const second = await withLogin(first, "another long password");
    for (const n of ["SAGWAN_OAUTH_CLIENT_ID", "SAGWAN_OAUTH_CLIENT_SECRET", "SAGWAN_SIGNING_KEY"])
      expect(value(second, n)).toBe(value(first, n));
    const hash = value(second, "SAGWAN_LOGIN_PASSWORD_HASH") ?? "";
    expect(await passwordMatches("another long password", hash)).toBe(true);
    expect(second.split("\n")).toHaveLength(first.split("\n").length);
  });
});
