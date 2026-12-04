// R-PRV-03, Q109, Q111: receipt ids and line markers, and the `ulid` edge cases we rely on.
import { describe, expect, it } from "vitest";
import {
  createIdFactory,
  LINE_MARKER,
  lineMarker,
  newReceiptId,
  parseLineMarker,
  RECEIPT_ID,
} from "./ids.js";

const T = Date.UTC(2026, 11, 4, 12, 0, 0);

describe("receipt ids", () => {
  it("are 26 lowercase Crockford base32 characters", () => {
    const id = newReceiptId();
    expect(id).toMatch(RECEIPT_ID);
    expect(id).toBe(id.toLowerCase());
  });

  it("sort by time", () => {
    const next = createIdFactory();
    expect(next(T) < next(T + 1)).toBe(true);
  });

  it("increase within the same millisecond", () => {
    const next = createIdFactory();
    const ids = Array.from({ length: 1000 }, () => next(T));
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("carry across the random part instead of losing precision", () => {
    // The package fills the random part from right to left, one PRNG call per character.
    // Fifteen calls just under 1 then one 0 give "0zzz…z", so the next id must carry all
    // the way into the first character.
    let calls = 0;
    const next = createIdFactory(() => (++calls === 16 ? 0 : 0.999));
    const a = next(T);
    const b = next(T);
    expect(a.slice(10)).toBe("0zzzzzzzzzzzzzzz");
    expect(b.slice(10)).toBe("1000000000000000");
    expect(b.slice(0, 10)).toBe(a.slice(0, 10));
  });

  it("throw rather than wrap when the random part overflows", () => {
    const next = createIdFactory(() => 0.999);
    next(T);
    expect(() => next(T)).toThrow();
  });

  it("keep the last time when the clock goes back", () => {
    const next = createIdFactory();
    const a = next(T);
    const b = next(T - 5000);
    expect(b > a).toBe(true);
    expect(b.slice(0, 10)).toBe(a.slice(0, 10));
  });
});

describe("line markers", () => {
  const id = "01jfz8k3m2q7r5t9v4w6x8y0za";

  it("are ^sg-<receipt id>-<n>", () => {
    expect(lineMarker(id, 1)).toBe(`^sg-${id}-1`);
    expect(lineMarker(id, 12)).toMatch(LINE_MARKER);
    expect(parseLineMarker(`^sg-${id}-12`)).toEqual({ receiptId: id, n: 12 });
  });

  it("refuse bad parts", () => {
    expect(() => lineMarker("01JFZ8K3M2Q7R5T9V4W6X8Y0ZA", 1)).toThrow();
    expect(() => lineMarker(id, 0)).toThrow();
    expect(parseLineMarker(`^sg-${id}`)).toBeUndefined();
    expect(parseLineMarker(`^sg-${id}-01`)).toBeUndefined();
  });
});
