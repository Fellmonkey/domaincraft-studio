// Pure validation-vocabulary helpers for field editing. The core lexer
// accepts min/max on both strings (length) and numerics (value bounds), so
// switching a field's type must not silently drop bounds that remain valid
// at the destination type.

const STRING_ONLY_MODIFIERS = ['email', 'url', 'ipv4', 'regex'] as const;
const NUMERIC_ONLY_MODIFIERS = ['gte', 'gt', 'lte', 'lt'] as const;
const RELATION_ONLY_MODIFIERS = ['many', 'on_delete'] as const;

export function pruneValidationsOnTypeChange(
  validations: Record<string, string>,
  newType: string,
  stringFieldTypes: readonly string[],
  numericFieldTypes: readonly string[],
): Record<string, string> {
  const next = { ...validations };
  const isString = stringFieldTypes.includes(newType);
  const isNumeric = numericFieldTypes.includes(newType);
  if (!isString && !isNumeric) {
    delete next.min;
    delete next.max;
  }
  if (!isString) {
    for (const mod of STRING_ONLY_MODIFIERS) delete next[mod];
  }
  if (!isNumeric) {
    for (const mod of NUMERIC_ONLY_MODIFIERS) delete next[mod];
  }
  if (newType !== 'relation') {
    for (const mod of RELATION_ONLY_MODIFIERS) delete next[mod];
  }
  return next;
}

// Format flags (email/url/ipv4) are independent in the core lexer — toggling
// one must never delete a sibling that was loaded with both.
export function toggleFormatValidator(
  validations: Record<string, string>,
  key: string,
): Record<string, string> {
  const next = { ...validations };
  if (next[key] === 'true') {
    delete next[key];
  } else {
    next[key] = 'true';
  }
  return next;
}
