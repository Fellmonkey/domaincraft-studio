import { useEffect, useState, useMemo } from 'react';
import { useDomainStore, exportYamlText } from '@/stores/domain-store';
import { validateYamlText, type ValidationError } from '@/lib/validator';

export function useValidationErrors() {
  const schemaVersion = useDomainStore((s) => s.schemaVersion);
  const yamlText = useDomainStore((s) => s.yamlText);
  const [errors, setErrors] = useState<ValidationError[]>([]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      // Validate the freshest text (pending editor text wins over the
      // serialized schema), so syntax/strict-key errors surface while
      // typing instead of after the 500ms schema sync — or never, when
      // the text fails to parse into a schema at all.
      const result = validateYamlText(exportYamlText(useDomainStore.getState()));
      if (!cancelled) setErrors(result);
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [schemaVersion, yamlText]);

  const { hardErrors, warnings } = useMemo(() => {
    const hard: ValidationError[] = [];
    const warn: ValidationError[] = [];
    for (const e of errors) {
      if (e.warning) warn.push(e); else hard.push(e);
    }
    return { hardErrors: hard, warnings: warn };
  }, [errors]);

  return { hardErrors, warnings, errors };
}
