// Named model snapshots in localStorage (single JSON blob, atomic writes
// like the autosave). Caps keep the worst case bounded: 50 snapshots of at
// most 256 Ki chars each; quota failures leave the previous blob intact.
// Safety snapshots (origin 'pre-*') may evict the oldest safety snapshot at
// the cap; manual snapshots are never evicted silently.

import { safeStorage } from './persistence';
import { parseDomainYaml } from './yaml-parser';

export const SNAPSHOTS_KEY = 'domaincraft-studio:snapshots:v1';
export const MAX_SNAPSHOTS = 50;
export const MAX_SNAPSHOT_CHARS = 256 * 1024;

export type SnapshotOrigin = 'manual' | 'pre-import' | 'pre-restore' | 'pre-file-import';

export interface Snapshot {
  id: string;
  name: string;
  createdAt: number;
  yamlText: string;
  origin: SnapshotOrigin;
}

interface SnapshotsBlob {
  v: 1;
  snapshots: Snapshot[];
}

export function loadSnapshots(storage: Storage | undefined = safeStorage()): Snapshot[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(SNAPSHOTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SnapshotsBlob;
    if (parsed.v !== 1 || !Array.isArray(parsed.snapshots)) return [];
    return parsed.snapshots.filter(isSnapshot);
  } catch {
    return [];
  }
}

function isSnapshot(v: unknown): v is Snapshot {
  if (typeof v !== 'object' || v === null) return false;
  const s = v as Record<string, unknown>;
  return (
    typeof s.id === 'string' &&
    typeof s.name === 'string' &&
    typeof s.createdAt === 'number' &&
    typeof s.yamlText === 'string'
  );
}

export type CreateSnapshotResult =
  | { ok: true; snapshot: Snapshot; snapshots: Snapshot[] }
  | { ok: false; reason: 'too-large' | 'count-full' | 'storage-full' | 'invalid-yaml' | 'name-too-long' };

const NAME_MAX = 80;

export function createSnapshot(
  input: { name?: string; yamlText: string; origin?: SnapshotOrigin },
  storage: Storage | undefined = safeStorage(),
): CreateSnapshotResult {
  const trimmedName = (input.name ?? '').trim();
  if (trimmedName.length > NAME_MAX) return { ok: false, reason: 'name-too-long' };
  if (input.yamlText.length > MAX_SNAPSHOT_CHARS) return { ok: false, reason: 'too-large' };
  try {
    parseDomainYaml(input.yamlText);
  } catch {
    return { ok: false, reason: 'invalid-yaml' };
  }

  const origin = input.origin ?? 'manual';
  const isSafety = origin.startsWith('pre-');
  let snapshots = loadSnapshots(storage);
  if (snapshots.length >= MAX_SNAPSHOTS) {
    if (!isSafety) return { ok: false, reason: 'count-full' };
    const evictIdx = snapshots.findIndex((s) => s.origin.startsWith('pre-'));
    if (evictIdx < 0) return { ok: false, reason: 'count-full' };
    snapshots = snapshots.filter((_, i) => i !== evictIdx);
  }

  const name = trimmedName || autoName(input.yamlText, snapshots);
  const snapshot: Snapshot = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    createdAt: Date.now(),
    yamlText: input.yamlText,
    origin,
  };
  const next = [snapshot, ...snapshots];
  if (!saveSnapshots(next, storage)) return { ok: false, reason: 'storage-full' };
  return { ok: true, snapshot, snapshots: next };
}

export function deleteSnapshot(id: string, storage: Storage | undefined = safeStorage()): Snapshot[] {
  const next = loadSnapshots(storage).filter((s) => s.id !== id);
  saveSnapshots(next, storage);
  return next;
}

function saveSnapshots(snapshots: Snapshot[], storage: Storage | undefined): boolean {
  if (!storage) return false;
  try {
    const blob: SnapshotsBlob = { v: 1, snapshots };
    storage.setItem(SNAPSHOTS_KEY, JSON.stringify(blob));
    return true;
  } catch {
    return false;
  }
}

function autoName(yamlText: string, existing: readonly Snapshot[]): string {
  let project = 'Snapshot';
  try {
    project = parseDomainYaml(yamlText).schema.project.name || project;
  } catch {
    // Validation already ran in createSnapshot; this is only for naming.
  }
  const stamp = new Date().toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const base = `${project} — ${stamp}`;
  let name = base;
  let suffix = 2;
  const names = new Set(existing.map((s) => s.name));
  while (names.has(name)) {
    name = `${base} (${suffix})`;
    suffix++;
  }
  return name;
}
