import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useDomainStore } from '@/stores/domain-store';
import { toggleFormatValidator } from '@/lib/field-def-helpers';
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
  const pendingRef = useRef(false);

  const debouncedUpdateField = useDebouncedCallback((next: ParsedField) => {
    pendingRef.current = false;
    if (useDomainStore.getState().historyEpoch !== scheduledEpochRef.current) return;
    updateField(entityName, fieldName, serializeFieldDefinition(next));
  }, 200);

  const latestParsedRef = useRef(localParsed);
  useEffect(() => {
    latestParsedRef.current = localParsed;
  }, [localParsed]);

  // Synchronously persist pending edits and cancel the debounce, so a
  // subsequent renameField cannot be overwritten by a stale pending call.
  const flushPending = useCallback(() => {
    if (!pendingRef.current) return;
    debouncedUpdateField.cancel();
    updateField(entityName, fieldName, serializeFieldDefinition(latestParsedRef.current));
    pendingRef.current = false;
  }, [debouncedUpdateField, entityName, fieldName, updateField]);

  // Mirror the latest flushPending: it changes identity with the target
  // field, and the cleanup below must flush the *previous* field's pending
  // edit through the previous closure, not the newly selected field's.
  const flushRef = useRef(flushPending);
  useEffect(() => {
    flushRef.current = flushPending;
  }, [flushPending]);

  // Switching fields (or unmounting) flushes a pending write for the
  // previous field instead of dropping it: the edit belongs to that field,
  // and cancelling would silently lose it.
  useEffect(() => {
    return () => {
      if (pendingRef.current) flushRef.current();
    };
  }, [entityName, fieldName, flushPending]);

  const scheduleUpdate = useCallback((next: ParsedField) => {
    pendingRef.current = true;
    scheduledEpochRef.current = useDomainStore.getState().historyEpoch;
    debouncedUpdateField(next);
  }, [debouncedUpdateField]);

  const applyUpdate = useCallback((next: ParsedField) => {
    setLocalParsed(next);
    scheduleUpdate(next);
  }, [scheduleUpdate]);

  const updateValidation = useCallback((key: string, value: string | null) => {
    setLocalParsed(prev => {
      const validations = { ...prev.validations };
      if (value === null) {
        delete validations[key];
      } else {
        validations[key] = value;
      }
      const next = { ...prev, validations };
      scheduleUpdate(next);
      return next;
    });
  }, [scheduleUpdate]);

  const setFormatValidator = useCallback((key: string) => {
    setLocalParsed(prev => {
      const next = { ...prev, validations: toggleFormatValidator(prev.validations, key) };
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
