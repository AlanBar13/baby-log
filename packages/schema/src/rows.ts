import { z } from "zod";
import { eventDataSchemas } from "./events";

const ms = z.number().int();
const nInt = ms.nullable();
const nNum = z.number().nullable();
const nStr = z.string().nullable();

export const SyncColumns = z.object({
  id: z.uuid(),
  household_id: z.string(),
  hlc: z.string(),
  device_id: z.string(),
  deleted: z.boolean(),
  server_seq: nInt,
});

export const Household = SyncColumns.extend({ name: z.string(), created_at: ms });
export type Household = z.infer<typeof Household>;

export const Member = SyncColumns.extend({
  display_name: z.string(),
  role: z.enum(["parent", "caregiver"]),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});
export type Member = z.infer<typeof Member>;

export const Baby = SyncColumns.extend({
  name: z.string(),
  sex: z.enum(["F", "M"]).nullable(),
  birth_at: nInt,
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  birth_weight_g: nNum,
  birth_length_cm: nNum,
  birth_head_cm: nNum,
  gestational_weeks: nNum,
  apgar_1: nNum,
  apgar_5: nNum,
  blood_type: nStr,
  notes: nStr,
});
export type Baby = z.infer<typeof Baby>;

const eventBase = SyncColumns.extend({
  baby_id: nStr,
  member_id: z.string(),
  started_at: ms,
  ended_at: nInt,
  note: nStr,
});

// One variant per event type so `type` and `data` stay linked.
export const Event = z.discriminatedUnion("type", [
  eventBase.extend({ type: z.literal("contraction"), data: eventDataSchemas.contraction }),
  eventBase.extend({ type: z.literal("fetal_movement_session"), data: eventDataSchemas.fetal_movement_session }),
  eventBase.extend({ type: z.literal("feeding"), data: eventDataSchemas.feeding }),
  eventBase.extend({ type: z.literal("diaper"), data: eventDataSchemas.diaper }),
  eventBase.extend({ type: z.literal("sleep"), data: eventDataSchemas.sleep }),
  eventBase.extend({ type: z.literal("temperature"), data: eventDataSchemas.temperature }),
  eventBase.extend({ type: z.literal("medication"), data: eventDataSchemas.medication }),
  eventBase.extend({ type: z.literal("umbilical"), data: eventDataSchemas.umbilical }),
  eventBase.extend({ type: z.literal("jaundice_check"), data: eventDataSchemas.jaundice_check }),
]);
export type Event = z.infer<typeof Event>;

export const Appointment = SyncColumns.extend({
  baby_id: nStr,
  kind: z.enum(["prenatal", "pediatra", "otro"]),
  scheduled_at: ms,
  doctor: nStr,
  location: nStr,
  summary: nStr,
  questions: z.array(z.object({ id: z.string(), text: z.string(), answered: z.boolean() })),
});
export type Appointment = z.infer<typeof Appointment>;

const reminderBase = SyncColumns.extend({ enabled: z.boolean() });

/** PLAN.md §8.1: `rule` depends on `kind`. */
export const Reminder = z.discriminatedUnion("kind", [
  reminderBase.extend({ kind: z.literal("feeding"), rule: z.object({ after_min: z.number().int().min(15).max(1440) }) }),
  reminderBase.extend({
    kind: z.literal("medication"),
    rule: z.object({ name: z.string(), every_min: z.number().int().min(15), start_at: ms, until: nInt }),
  }),
  reminderBase.extend({ kind: z.literal("appointment"), rule: z.object({ before_min: z.number().int().min(0).max(10080) }) }),
  reminderBase.extend({ kind: z.literal("vaccine"), rule: z.object({ before_min: z.number().int().min(0).max(10080) }) }),
]);
export type Reminder = z.infer<typeof Reminder>;
/** `kind` + `rule` as a correlated union (what the schedule and create need). */
export type ReminderRule = { [K in Reminder["kind"]]: Pick<Extract<Reminder, { kind: K }>, "kind" | "rule"> }[Reminder["kind"]];

export const Measurement = SyncColumns.extend({
  baby_id: z.string(),
  measured_at: ms,
  weight_g: z.number().positive().nullable(),
  length_cm: z.number().positive().nullable(),
  head_cm: z.number().positive().nullable(),
  source: z.enum(["home", "doctor"]),
});
export type Measurement = z.infer<typeof Measurement>;

export const VaccineCatalog = SyncColumns.extend({
  name: z.string(),
  dose_label: z.string(),
  recommended_age_days: z.number().int().min(0).nullable(),
  source: z.enum(["cartilla_mx", "custom"]),
});
export type VaccineCatalog = z.infer<typeof VaccineCatalog>;

export const VaccineDose = SyncColumns.extend({
  baby_id: z.string(),
  catalog_id: z.string(),
  applied_at: ms,
  lot: nStr,
  place: nStr,
  reaction_note: nStr,
});
export type VaccineDose = z.infer<typeof VaccineDose>;

export const SCREENING_KINDS = ["metabolico", "auditivo", "cardiaco", "visual", "cadera"] as const;
export const Screening = SyncColumns.extend({
  baby_id: z.string(),
  kind: z.enum(SCREENING_KINDS),
  done_at: nInt,
  result: z.enum(["normal", "repetir", "referido", "pendiente"]),
  note: nStr,
});
export type Screening = z.infer<typeof Screening>;

export const TABLES = {
  households: Household,
  members: Member,
  babies: Baby,
  events: Event,
  appointments: Appointment,
  reminders: Reminder,
  measurements: Measurement,
  vaccine_catalog: VaccineCatalog,
  vaccine_doses: VaccineDose,
  screenings: Screening,
} as const;
export type TableName = keyof typeof TABLES;
