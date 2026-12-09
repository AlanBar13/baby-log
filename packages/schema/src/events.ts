import { z } from "zod";

// Phase 1 event types only. The remaining types from PLAN.md §4.3 are added in their phase.
export const eventDataSchemas = {
  contraction: z.strictObject({}),
  fetal_movement_session: z.strictObject({ count: z.number().int().min(0) }),
} as const;

export type EventType = keyof typeof eventDataSchemas;
export type EventData<T extends EventType> = z.infer<(typeof eventDataSchemas)[T]>;

export function parseEventData<T extends EventType>(type: T, data: unknown): EventData<T> {
  return eventDataSchemas[type].parse(data) as EventData<T>;
}
