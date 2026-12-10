import { describe, expect, it } from "vitest";
import { eventDataSchemas, type EventType } from "./events";

const uuid = "123e4567-e89b-42d3-a456-426614174000";
const cases: Record<string, { ok: unknown[]; bad: unknown[] }> = {
  feeding: {
    ok: [{ method: "breast" }, { method: "bottle", milk: "formula", ml: 90 }, { method: "breast", side: "both" }],
    bad: [{}, { method: "x" }, { method: "bottle", ml: 0 }, { method: "bottle", ml: 1001 }, { method: "breast", extra: 1 }],
  },
  diaper: {
    ok: [{ pee: true, poop: false }, { pee: false, poop: true, color: "mostaza", consistency: "blanda" }],
    bad: [{ pee: false, poop: false }, { pee: true, poop: false, color: "azul" }, { pee: true, poop: true, extra: 1 }],
  },
  sleep: { ok: [{}, { location: "cuna" }], bad: [{ location: "x".repeat(101) }, { extra: 1 }] },
  temperature: {
    ok: [{ celsius: 36.5, method: "axilar" }, { celsius: 30, method: "rectal" }, { celsius: 45, method: "oido" }],
    bad: [{ celsius: 29.9, method: "axilar" }, { celsius: 45.1, method: "axilar" }, { celsius: Infinity, method: "frente" }, { celsius: 37, method: "boca" }, { celsius: 37 }],
  },
  medication: {
    ok: [{ name: "Paracetamol", dose: "2.5", unit: "ml" }],
    bad: [{ name: "", dose: "1", unit: "ml" }, { name: "a", dose: "", unit: "ml" }, { name: "a", dose: "1", unit: "x".repeat(21) }, { name: "a", dose: "1", unit: "ml", extra: 1 }],
  },
  umbilical: { ok: [{ status: "ok" }, { status: "cayo" }], bad: [{ status: "mal" }, {}] },
  jaundice_check: {
    ok: [{ observation: "" }, { photo_id: uuid, observation: "tono amarillo" }],
    bad: [{ photo_id: "nope", observation: "x" }, { observation: "x".repeat(501) }, { photo_id: uuid }],
  },
};

describe("event data schemas", () => {
  for (const [type, { ok, bad }] of Object.entries(cases)) {
    it(`${type} accepts valid data`, () => {
      for (const d of ok) expect(eventDataSchemas[type as EventType].safeParse(d).success).toBe(true);
    });
    it(`${type} rejects invalid data`, () => {
      for (const d of bad) expect(eventDataSchemas[type as EventType].safeParse(d).success).toBe(false);
    });
  }
});
