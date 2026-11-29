// Type-aware seed value coercion/formatting mirroring core seed validation
// (DomainCraft/internal/validator seed rules): enum members must stay
// strings, integral fields accept int64 strings (precision!), date/uuid/
// datetime require exact-format strings, json accepts anything (string seed
// must be valid JSON), arrays accept lists or JSON-array strings.

import type { ParsedField } from '@/types/domain';

export function formatSeedValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return JSON.stringify(val);
}

function parseJsonArrayOrRaw(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : text;
  } catch {
    return text;
  }
}

function parseJsonOrRaw(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export function coerceSeedValue(
  text: string,
  parsed: ParsedField | undefined,
  enumValues?: readonly string[],
): unknown {
  if (!parsed) {
    // Unknown field (no longer in fields): lossless JSON round-trip.
    const trimmed = text.trim();
    if (trimmed === 'true') return true;
    if (trimmed === 'false') return false;
    if (/^-?\d+$/.test(trimmed) && Number.isSafeInteger(Number(trimmed))) return Number(trimmed);
    return text;
  }
  switch (parsed.type) {
    case 'enum':
      return text;
    case 'boolean':
      if (text === 'true') return true;
      if (text === 'false') return false;
      return text;
    case 'int':
    case 'bigint':
      // Keep numeric-looking strings that exceed safe integers as strings:
      // the core accepts int64 strings, a JS number would lose precision.
      return /^-?\d+$/.test(text.trim()) && Number.isSafeInteger(Number(text)) ? Number(text) : text;
    case 'float':
    case 'decimal': {
      const n = Number(text);
      return text.trim() !== '' && Number.isFinite(n) ? n : text;
    }
    case 'json':
    case 'jsonb':
      return parseJsonOrRaw(text);
    case 'relation':
      return parsed.isArray ? parseJsonArrayOrRaw(text) : text;
    default:
      if (parsed.isArray) return parseJsonArrayOrRaw(text);
      void enumValues;
      return text;
  }
}
