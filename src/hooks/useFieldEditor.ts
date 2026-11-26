import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useDomainStore } from '@/stores/domain-store';
import { getFormatValidators } from '@/lib/specmeta';
import { parseFieldDefinition, serializeFieldDefinition } from '@/lib/yaml-parser';
import type { ParsedField } from '@/types/domain';
import { useDebouncedCallback } from './useDebouncedCallback';

export function useFieldEditor(entityName: string, fieldName: string) {
  const entity = useDomainStore((s) => s.schema.entities[entityName]);
  const updateField = useDomainStore((s) => s.updateField);
  const definition = entity?.fields[fieldName] || '';

  const parsed = useMemo(() => parseFieldDefinition(fieldName, definition), [fieldName, definition]);
  const [localParsed, setLocalParsed] = useState<ParsedField>(parsed);

  const target = `${entityName}:${fieldName}:${definition}`;
  const [prevTarget, setPrevTarget] = useState(target);
  if (prevTarget !== target) {
    setPrevTarget(target);
    setLocalParsed(parsed);
  }

  // Epoch captured at schedule time: if undo/redo/restore happened while
  // this debounce was pending, the queued value is stale and must not land.
  const scheduledEpochRef = useRef(useDomainStore.getState().historyEpoch);

  const debouncedUpdateField = useDebouncedCallback((next: ParsedField) => {
    if (useDomainStore.getState().historyEpoch !== scheduledEpochRef.current) return;
    updateField(entityName, fieldName, serializeFieldDefinition(next));
  }, 200);

  // Switching fields must cancel a pending write for the previous field:
  // the callback resolves through the latest props, so a late fire would
  // write this field's value into the newly selected one.
  useEffect(() => {
    return () => debouncedUpdateField.cancel();
  }, [entityName, fieldName, debouncedUpdateField]);

  const latestParsedRef = useRef(localParsed);
  useEffect(() => {
    latestParsedRef.current = localParsed;
  }, [localParsed]);

  // Synchronously persist pending edits and cancel the debounce, so a
  // subsequent renameField cannot be overwritten by a stale pending call.
  const flushPending = useCallback(() => {
    debouncedUpdateField.cancel();
    updateField(entityName, fieldName, serializeFieldDefinition(latestParsedRef.current));
  }, [debouncedUpdateField, entityName, fieldName, updateField]);

  const scheduleUpdate = useCallback((next: ParsedField) => {
    scheduledEpochRef.current = useDomainStore.getState().historyEpoch;
    debouncedUpdateField(next);
  }, [debouncedUpdateField]);

  const applyUpdate = useCallback((next: ParsedField) => {
    setLocalParsed(next);
    scheduleUpdate(next);
  }, [scheduleUpdate]);

  const updateValidation = useCallback((key: string, value: string | null) => {
    setLocalParsed(prev => {
      const next = { ...prev };
      if (value === null) {
        delete next.validations[key];
      } else {
        next.validations[key] = value;
      }
      scheduleUpdate(next);
      return next;
    });
  }, [scheduleUpdate]);

  const setFormatValidator = useCallback((key: string) => {
    setLocalParsed(prev => {
      const next = { ...prev };
      if (next.validations[key] === 'true') {
        delete next.validations[key];
      } else {
        getFormatValidators().forEach((fv) => delete next.validations[fv]);
        next.validations[key] = 'true';
      }
      scheduleUpdate(next);
      return next;
    });
  }, [scheduleUpdate]);

  return {
    localParsed,
    applyUpdate,
    updateValidation,
    setFormatValidator,
    flushPending,
  };
}
