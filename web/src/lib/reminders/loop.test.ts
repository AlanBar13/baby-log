import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../db/memory';
import { createRepo } from '../repo/repo';
import { checkReminders } from './loop.svelte';

const H = 3_600_000;
const T0 = 1_700_000_000_000;
async function setup() {
  const repo = await createRepo(await openMemoryDb(), { now: () => T0 });
  await repo.onboard({
    householdName: 'Casa', memberName: 'Ana', role: 'parent', color: '#aabbcc',
    baby: { name: 'Bebé', due_date: '2026-12-01', sex: null, birth_at: null }
  });
  return repo;
}
const run = async (repo: Awaited<ReturnType<typeof setup>>, now: number) => {
  const fired: string[] = [];
  await checkReminders(repo, now, (r) => fired.push(r.id));
  return fired;
};

describe('checkReminders', () => {
  it('fires once when due, not again for the same instance, again after a new feeding', async () => {
    const repo = await setup();
    const r = await repo.createReminder({ kind: 'feeding', rule: { after_min: 180 } });
    expect(await run(repo, T0)).toEqual([]); // no feeding yet
    const f = await repo.startEvent('feeding', { method: 'breast' }, T0);
    await repo.endEvent(f.id, T0 + 1);
    expect(await run(repo, T0 + 2 * H)).toEqual([]); // not due
    expect(await run(repo, T0 + 3 * H)).toEqual([r.id]);
    expect(await run(repo, T0 + 4 * H)).toEqual([]); // same instance
    await repo.startEvent('feeding', { method: 'breast' }, T0 + 5 * H);
    expect(await run(repo, T0 + 7 * H)).toEqual([]);
    expect(await run(repo, T0 + 8 * H)).toEqual([r.id]);
  });

  it('does not fire when disabled or deleted', async () => {
    const repo = await setup();
    await repo.startEvent('feeding', { method: 'breast' }, T0);
    const a = await repo.createReminder({ kind: 'feeding', rule: { after_min: 60 }, enabled: false });
    const b = await repo.createReminder({ kind: 'feeding', rule: { after_min: 60 } });
    await repo.deleteReminder(b.id);
    const soon = T0 + H + 5 * 60_000; // within the 15 min window
    expect(await run(repo, soon)).toEqual([]);
    await repo.updateReminder(a.id, { enabled: true });
    expect(await run(repo, soon)).toEqual([a.id]);
  });

  it('skips instances more than 15 min late', async () => {
    const repo = await setup();
    await repo.startEvent('feeding', { method: 'breast' }, T0);
    await repo.createReminder({ kind: 'feeding', rule: { after_min: 60 } });
    expect(await run(repo, T0 + H + 15 * 60_000 + 1)).toEqual([]);
  });
});

describe('vaccine reminders', () => {
  it('fires for unapplied catalog entries only, based on birth_at + age days', async () => {
    const repo = await setup();
    const DAY = 24 * H;
    await repo.recordBirth({ birth_at: T0 - 100 * DAY });
    await repo.createCatalogEntry({ name: 'A', dose_label: '1', recommended_age_days: 101 });
    const b = await repo.createCatalogEntry({ name: 'B', dose_label: '1', recommended_age_days: 101 });
    await repo.createCatalogEntry({ name: 'C', dose_label: '1', recommended_age_days: null });
    await repo.createDose({ catalog_id: b.id, applied_at: T0 });
    const r = await repo.createReminder({ kind: 'vaccine', rule: { before_min: 60 } });
    expect(await run(repo, T0 + 22 * H)).toEqual([]); // window opens at T0 + 23 h
    expect(await run(repo, T0 + 23 * H)).toEqual([r.id]);
    expect(await run(repo, T0 + 23 * H + 1000)).toEqual([]);
  });
});
