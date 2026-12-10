import { z } from "zod";

// TODO(medical): rojo/negro have no alert; PLAN §7 only defines pale colors — ask before adding.
export const STOOL_COLORS = [
  "amarillo", "mostaza", "verde", "cafe", "naranja", "negro", "rojo", "amarillo_claro", "blanco", "gris",
] as const;
export type StoolColor = (typeof STOOL_COLORS)[number];

// Event types from PLAN.md §4.3 are added in their phase.
export const eventDataSchemas = {
  contraction: z.strictObject({}),
  fetal_movement_session: z.strictObject({ count: z.number().int().min(0) }),
  feeding: z.strictObject({
    method: z.enum(["breast", "bottle"]),
    side: z.enum(["L", "R", "both"]).optional(),
    milk: z.enum(["breast", "formula"]).optional(),
    ml: z.number().int().min(1).max(1000).optional(),
  }),
  diaper: z
    .strictObject({
      pee: z.boolean(),
      poop: z.boolean(),
      color: z.enum(STOOL_COLORS).optional(),
      consistency: z.string().max(100).optional(),
    })
    .refine((d) => d.pee || d.poop, { message: "pee or poop must be true" }),
  sleep: z.strictObject({ location: z.string().max(100).optional() }),
  temperature: z.strictObject({
    celsius: z.number().finite().min(30).max(45),
    method: z.enum(["axilar", "rectal", "oido", "frente"]),
  }),
  medication: z.strictObject({
    name: z.string().min(1).max(100),
    dose: z.string().min(1).max(50),
    unit: z.string().min(1).max(20),
  }),
  umbilical: z.strictObject({ status: z.enum(["ok", "secrecion", "enrojecido", "cayo"]) }),
  jaundice_check: z.strictObject({ photo_id: z.uuid().optional(), observation: z.string().max(500) }),
} as const;

export type EventType = keyof typeof eventDataSchemas;
export type EventData<T extends EventType> = z.infer<(typeof eventDataSchemas)[T]>;

export function parseEventData<T extends EventType>(type: T, data: unknown): EventData<T> {
  return eventDataSchemas[type].parse(data) as EventData<T>;
}
