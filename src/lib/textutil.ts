// Port of the core's database-column naming (pkg/textutil:
// ToDatabaseColumnName + SplitIdentifier). Enum wire values are computed by
// exactly this algorithm in the core IR, so the Studio preview must match
// it — including acronym+digit gluing ("IPv4Address" -> "i_pv4address"),
// which deliberately differs from the template `snakecase`.

const UPPER = /\p{Lu}/u;
const LOWER = /\p{Ll}/u;

function isSimpleIdentifier(value: string): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0)!;
    if (code >= 128 || ch === '-' || ch === ' ' || ch === '_' || (code >= 65 && code <= 90)) {
      return false;
    }
  }
  return true;
}

export function splitIdentifier(value: string): string[] {
  if (isSimpleIdentifier(value)) return [value];
  const runes = [...value];
  const parts: string[] = [];
  let cur = '';
  const flush = () => {
    if (cur.length > 0) {
      parts.push(cur);
      cur = '';
    }
  };
  for (let i = 0; i < runes.length; i++) {
    const r = runes[i]!;
    if (r === '-' || r === ' ' || r === '_') {
      flush();
      continue;
    }
    if (i > 0) {
      const prev = runes[i - 1]!;
      if (UPPER.test(r) && LOWER.test(prev)) flush();
      if (i + 1 < runes.length && UPPER.test(r) && UPPER.test(prev) && LOWER.test(runes[i + 1]!)) {
        flush();
      }
    }
    cur += r;
  }
  flush();
  return parts.length === 0 ? [value] : parts;
}

export function toDatabaseColumnName(fieldName: string): string {
  if (isSimpleIdentifier(fieldName)) return fieldName;
  return splitIdentifier(fieldName).join('_').toLowerCase();
}
