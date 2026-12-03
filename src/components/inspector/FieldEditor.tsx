import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { useDomainStore } from '@/stores/domain-store';
import { SPECMETA } from '@/lib/specmeta';
import { pruneValidationsOnTypeChange } from '@/lib/field-def-helpers';
import { useFieldEditor } from '@/hooks/useFieldEditor';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Checkbox from '@/components/ui/Checkbox';
import FormSection from '@/components/ui/FormSection';
import NumericBoundEditor from './NumericBoundEditor';
import FormatValidator from './FormatValidator';
import DefaultValueEditor from './DefaultValueEditor';
import RelationConfig from './RelationConfig';
import EnumConfig from './EnumConfig';

export default function FieldEditor({ entityName, fieldName }: { entityName: string; fieldName: string }) {
  const enums = useDomainStore((s) => s.schema.enums);
  const allEntities = useDomainStore((s) => s.schema.entities);
  const { localParsed, applyUpdate, updateValidation, setFormatValidator, flushPending } = useFieldEditor(entityName, fieldName);
  const renameField = useDomainStore((s) => s.renameField);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(fieldName);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [typeEpoch, setTypeEpoch] = useState(0);
  const prevTypeRef = useRef(localParsed.type);
  useEffect(() => {
    if (prevTypeRef.current !== localParsed.type) {
      prevTypeRef.current = localParsed.type;
      setTypeEpoch((epoch) => epoch + 1);
    }
  }, [localParsed.type]);

  const commitRename = useCallback(() => {
    // Guard against a blur firing after a successful rename already applied:
    // if the old key is gone from the store, this commit already happened.
    const fresh = useDomainStore.getState();
    if (fresh.schema.entities[entityName]?.fields[fieldName] === undefined) {
      setRenaming(false);
      return;
    }
    const next = draftName.trim();
    if (next === fieldName) {
      setRenaming(false);
      setRenameError(null);
      return;
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(next)) {
      setRenameError('Invalid identifier (letters, digits, underscore; must not start with a digit)');
      return;
    }
    if (fresh.schema.entities[entityName]?.fields[next] !== undefined) {
      setRenameError(`Field ${next} already exists`);
      return;
    }
    flushPending();
    if (renameField(entityName, fieldName, next)) {
      setRenaming(false);
      setRenameError(null);
    } else {
      setRenameError('Rename rejected');
    }
  }, [draftName, entityName, fieldName, flushPending, renameField]);

  const handleTypeChange = useCallback((newType: string) => {
    const next = {
      ...localParsed,
      type: newType,
      target: ['relation', 'enum'].includes(newType) ? localParsed.target : undefined,
      isArray: newType === 'relation' ? undefined : localParsed.isArray,
      validations: pruneValidationsOnTypeChange(
        localParsed.validations,
        newType,
        SPECMETA.stringFieldTypes,
        SPECMETA.numericFieldTypes,
      ),
    };
    applyUpdate(next);
  }, [localParsed, applyUpdate]);

  const isRelation = localParsed.type === 'relation';
  const isEnum = localParsed.type === 'enum';
  const isString = SPECMETA.stringFieldTypes.includes(localParsed.type);
  const isNumeric = SPECMETA.numericFieldTypes.includes(localParsed.type);
  const canBeArray = !isRelation;

  const flagItems: { key: string; disabledReason?: string }[] = [
    { key: 'required', disabledReason: localParsed.validations['optional'] === 'true' ? 'Required and optional are mutually exclusive' : undefined },
    { key: 'optional', disabledReason: localParsed.validations['required'] === 'true' ? 'Optional and required are mutually exclusive' : localParsed.validations['primary'] === 'true' ? 'Primary cannot be optional' : undefined },
    { key: 'unique' },
    { key: 'hidden' },
    { key: 'readonly' },
    { key: 'primary', disabledReason: localParsed.validations['optional'] === 'true' ? 'Primary cannot be optional' : undefined },
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5">
        {renaming ? (
          <>
            <Input
              className="rename-field"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename();
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setRenaming(false);
                  setRenameError(null);
                }
              }}
              onBlur={commitRename}
              autoFocus
            />
            <Button variant="ghost" size="icon" onMouseDown={(e) => e.preventDefault()} onClick={commitRename} title="Confirm rename">
              <Check size={12} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setRenaming(false);
                setRenameError(null);
              }}
              title="Cancel"
            >
              <X size={12} />
            </Button>
          </>
        ) : (
          <>
            <span className="text-xs font-semibold uppercase text-muted-foreground">Field: {fieldName}</span>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setDraftName(fieldName);
                setRenameError(null);
                setRenaming(true);
              }}
              title="Rename field (keeps data via old_name)"
            >
              <Pencil size={12} />
            </Button>
          </>
        )}
      </div>
      {renameError && <p className="text-xs text-red-400">{renameError}</p>}
      {!renaming && localParsed.validations['old_name'] && (
        <p className="text-xs text-muted-foreground" title="old_name migration hint">
          Renamed from <span className="font-mono">{localParsed.validations['old_name']}</span> — data-preserving migration
        </p>
      )}

      <FormSection label="Type & relation" collapsible defaultOpen>
        <Select
          label="Type"
          value={localParsed.type}
          onChange={(e) => handleTypeChange(e.target.value)}
        >
          {SPECMETA.primitiveFieldTypes.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
          <option value="relation">relation</option>
          <option value="enum">enum</option>
        </Select>

        {canBeArray && (
          <Checkbox
            checked={localParsed.isArray || false}
            onChange={(checked) => applyUpdate({ ...localParsed, isArray: checked })}
            label="Array (list of values)"
          />
        )}

        {isRelation && (
          <div key={`epoch-${typeEpoch}-relation`} className={`space-y-3 ${typeEpoch > 0 ? 'motion-expand' : ''}`}>
            <RelationConfig
              parsed={localParsed}
              entities={allEntities}
              onUpdate={(field) => applyUpdate({ ...localParsed, ...field })}
            />
          </div>
        )}

        {isEnum && (
          <div key={`epoch-${typeEpoch}-enum`} className={typeEpoch > 0 ? 'motion-expand' : ''}>
            <EnumConfig
              parsed={localParsed}
              enums={enums}
              onUpdate={(field) => applyUpdate({ ...localParsed, ...field })}
            />
          </div>
        )}

        {isRelation && (
          <div key={`epoch-${typeEpoch}-ondelete`} className={typeEpoch > 0 ? 'motion-expand' : ''}>
          <Select
            label="on_delete"
            value={localParsed.validations['on_delete'] || ''}
            onChange={(e) => updateValidation('on_delete', e.target.value || null)}
          >
            <option value="">None</option>
            {SPECMETA.onDeleteValues.map((val) => {
              const disabledSetNull = val === 'set_null' && localParsed.validations['optional'] !== 'true';
              return (
                <option key={val} value={val} disabled={disabledSetNull} title={disabledSetNull ? `on_delete:set_null only works on optional relation fields` : undefined}>
                  {val}{disabledSetNull ? ' (requires optional)' : ''}
                </option>
              );
            })}
          </Select>
          </div>
        )}
      </FormSection>

      <FormSection label="Constraints" collapsible defaultOpen>
        <div className="grid grid-cols-2 gap-1.5">
          {flagItems.map(({ key, disabledReason }) => (
            <Checkbox
              key={key}
              checked={localParsed.validations[key] === 'true'}
              onChange={(checked) => {
                updateValidation(key, checked ? 'true' : null);
                if (key === 'optional' && !checked && localParsed.validations['on_delete'] === 'set_null') {
                  updateValidation('on_delete', null);
                }
              }}
              label={key}
              disabled={!!disabledReason}
              hint={disabledReason}
            />
          ))}
        </div>

        {isString && (
          <div key={`epoch-${typeEpoch}-format`} className={typeEpoch > 0 ? 'motion-expand' : ''}>
            <FormatValidator validations={localParsed.validations} onToggle={setFormatValidator} />
          </div>
        )}

        {isString && (
          <div key={`epoch-${typeEpoch}-strbounds`} className={`grid grid-cols-2 gap-1.5 ${typeEpoch > 0 ? 'motion-expand' : ''}`}>
            <Input
              label="min length"
              type="number"
              value={localParsed.validations['min'] || ''}
              onChange={(e) => updateValidation('min', e.target.value || null)}
              placeholder="0"
            />
            <Input
              label="max length"
              type="number"
              value={localParsed.validations['max'] || ''}
              onChange={(e) => updateValidation('max', e.target.value || null)}
              placeholder="255"
            />
          </div>
        )}

        {isNumeric && (
          <div key={`epoch-${typeEpoch}-numbounds`} className={`space-y-3 ${typeEpoch > 0 ? 'motion-expand' : ''}`}>
            <NumericBoundEditor
              validations={localParsed.validations}
              onValidationChange={updateValidation}
            />
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                label="min value"
                type="number"
                value={localParsed.validations['min'] || ''}
                onChange={(e) => updateValidation('min', e.target.value || null)}
                placeholder="0"
              />
              <Input
                label="max value"
                type="number"
                value={localParsed.validations['max'] || ''}
                onChange={(e) => updateValidation('max', e.target.value || null)}
                placeholder="255"
              />
            </div>
          </div>
        )}

        {isString && (
          <div key={`epoch-${typeEpoch}-regex`} className={typeEpoch > 0 ? 'motion-expand' : ''}>
          <Input
            label="regex"
            value={localParsed.validations['regex'] || ''}
            onChange={(e) => updateValidation('regex', e.target.value || null)}
            placeholder="^[A-Za-z]+$"
          />
          </div>
        )}
      </FormSection>

      <FormSection label="Default" collapsible defaultOpen={false}>
        <div key={`epoch-${typeEpoch}-default`} className={typeEpoch > 0 ? 'motion-expand' : ''}>
          <DefaultValueEditor
            parsed={localParsed}
            enums={enums}
            onValidationChange={updateValidation}
          />
        </div>
      </FormSection>
    </div>
  );
}
