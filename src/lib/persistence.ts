// Autosave of the in-progress model to localStorage. A corrupt, foreign or
// quota-blocked entry must never break boot: load returns null and save
// swallows the error, so the editor always starts with a usable schema.

export const AUTOSAVE_KEY = 'domaincraft-studio:autosave:v1';

export interface Autosave {
  v: 1;
  yamlText: string;
  fieldOrder: Record<string, string[]>;
  savedAt: number;
}

export function loadAutosave(storage: Storage | undefined = safeStorage()): Autosave | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Autosave;
    if (parsed.v !== 1 || typeof parsed.yamlText !== 'string') return null;
    return {
      v: 1,
      yamlText: parsed.yamlText,
      fieldOrder: parsed.fieldOrder && typeof parsed.fieldOrder === 'object' ? parsed.fieldOrder : {},
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : 0,
    };
  } catch {
    return null;
  }
}

export function saveAutosave(
  entry: Autosave,
  storage: Storage | undefined = safeStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(AUTOSAVE_KEY, JSON.stringify(entry));
    return true;
  } catch {
    return false;
  }
}

export function clearAutosave(storage: Storage | undefined = safeStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(AUTOSAVE_KEY);
  } catch {
    // Storage unavailable (private mode etc.) — nothing to clear.
  }
}

export function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined;
  }
}
