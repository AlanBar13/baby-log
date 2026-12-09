import { expect, it } from "vitest";
import { uuidv7 } from "./uuid";

it("is a valid v7 uuid", () => {
  const u = uuidv7(1_700_000_000_000);
  expect(u).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(u.replace(/-/g, "").slice(0, 12)).toBe((1_700_000_000_000).toString(16).padStart(12, "0"));
});

it("sorts by time", () => {
  const ids = Array.from({ length: 50 }, (_, i) => uuidv7(1_700_000_000_000 + i * 7));
  expect([...ids].sort()).toEqual(ids);
});
