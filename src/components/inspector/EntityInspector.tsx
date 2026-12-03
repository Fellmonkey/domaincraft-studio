import { useEffect, useRef, useState, useCallback } from 'react';
import { useDomainStore, isModelDirty } from '@/stores/domain-store';
import FieldEditor from './FieldEditor';
import PermissionMatrix from '@/components/permissions/PermissionMatrix';
import SeedEditor from '@/components/seed/SeedEditor';
import IndexEditor from '@/components/explorer/IndexEditor';
import { Check, Pencil } from 'lucide-react';
import { featureInjectedFields, getFeatureOptions, type FeatureId, type InjectedField } from '@/lib/features';
import { featureIcons } from '@/lib/feature-icons';
import { parseFieldDefinition } from '@/lib/yaml-parser';
import { getTypeIcon } from '@/lib/type-icons';
import TabBar from '@/components/ui/TabBar';
import AddItem from '@/components/ui/AddItem';
import SelectableListItem from '@/components/ui/SelectableListItem';
import Button from '@/components/ui/Button';
import FormSection from '@/components/ui/FormSection';
import EmptyState from '@/components/ui/EmptyState';

function InjectedRow({ field, animateIn }: { field: InjectedField; animateIn: boolean }) {
  const animateInRef = useRef<boolean | undefined>(undefined);
  if (animateInRef.current === undefined) {
    animateInRef.current = animateIn;
  }
  // eslint-disable-next-line react-hooks/refs
  const fresh = animateInRef.current;

  return (
    <div
      className={`flex items-center gap-2 px-2 py-1 text-xs text-muted-foreground ${fresh ? 'motion-fade-in' : ''}`}
      title={`Injected by ${field.feature} — managed by the generator, not editable`}
    >
      <span className="font-medium">{field.name}</span>
      <span>{field.type} · {field.dbColumn}</span>
      <span className="ml-auto text-[10px]">via {field.feature}</span>
    </div>
  );
}

export default function EntityInspector({ entityName }: { entityName: string }) {
  const entity = useDomainStore((s) => s.schema.entities[entityName]);
  const updateEntity = useDomainStore((s) => s.updateEntity);
  const renameEntity = useDomainStore((s) => s.renameEntity);
  const addField = useDomainStore((s) => s.addField);
  const removeField = useDomainStore((s) => s.removeField);
  const selectedField = useDomainStore((s) => s.selectedField);
  const selectField = useDomainStore((s) => s.selectField);
  const isDirty = useDomainStore((s) => isModelDirty(s));
  const savedAt = useDomainStore((s) => s.savedAt);

  const [activeTab, setActiveTab] = useState('fields');
  const [editingName, setEditingName] = useState(false);
  const [renameValue, setRenameValue] = useState(entityName);
  const [justAddedField, setJustAddedField] = useState<string | null>(null);
  const injectedNames = entity ? featureInjectedFields(entity).map((f) => f.name) : [];
  const injectedKey = injectedNames.join(',');
  const prevInjectedRef = useRef<Set<string>>(new Set(injectedNames));
  const [prevEntityName, setPrevEntityName] = useState(entityName);
  useEffect(() => {
    prevInjectedRef.current = new Set(injectedKey ? injectedKey.split(',') : []);
  }, [injectedKey]);
  const featureOptions = getFeatureOptions();

  const hasConflict = useDomainStore(
    useCallback(
      (s) => {
        const trimmed = renameValue.trim();
        return trimmed !== entityName && trimmed in s.schema.entities;
      },
      [renameValue, entityName]
    )
  );

  if (!entity) return null;

  if (entityName !== prevEntityName) {
    setPrevEntityName(entityName);
    // eslint-disable-next-line react-hooks/refs
    prevInjectedRef.current = new Set(featureInjectedFields(entity).map((f) => f.name));
  }

  const injectedFields = featureInjectedFields(entity);
  // eslint-disable-next-line react-hooks/refs
  const freshInjected = new Set(injectedFields.filter((f) => !prevInjectedRef.current.has(f.name)).map((f) => f.name));

  const features = entity.features || [];
  const fields = entity.fields || {};
  const fieldEntries = Object.entries(fields).map(([name, definition]) => ({
    name,
    definition,
    parsed: parseFieldDefinition(name, definition),
  }));
  const relationsCount = fieldEntries.filter((f) => f.parsed.type === 'relation').length;
  const indexesCount = entity.indexes?.length || 0;
  const seedCount = entity.seed?.length || 0;
  const permissionsCount =
    (entity.permissions?.read?.length || 0) +
    (entity.permissions?.create?.length || 0) +
    (entity.permissions?.update?.length || 0) +
    (entity.permissions?.delete?.length || 0);

  const tabs = [
    { id: 'fields', label: 'Fields', badge: String(fieldEntries.length) },
    { id: 'indexes', label: 'Indexes', badge: String(indexesCount) },
    { id: 'seed', label: 'Seed', badge: String(seedCount) },
    { id: 'permissions', label: 'Permissions', badge: permissionsCount > 0 ? String(permissionsCount) : undefined },
  ];

  const toggleFeature = (feature: FeatureId) => {
    const current = features || [];
    if (current.includes(feature)) {
      updateEntity(entityName, { features: current.filter((f) => f !== feature) });
    } else {
      updateEntity(entityName, { features: [...current, feature] });
    }
  };

  const handleAddField = (name: string) => {
    if (fields[name]) return;
    addField(entityName, name, 'string');
    setJustAddedField(name);
    selectField(name);
  };

  const handleRename = () => {
    if (hasConflict) return;
    const trimmed = renameValue.trim();
    if (trimmed && trimmed !== entityName && !hasConflict) {
      renameEntity(entityName, trimmed);
    }
    setEditingName(false);
  };

  return (
    <div className="space-y-4 p-3">
      <div className="sticky top-0 z-10 bg-themed-card border-b border-themed pb-2 mb-2 space-y-2">
        <div className="flex items-center gap-2 group">
          <div className="w-1.5 h-6 rounded-full bg-blue-500" />
          {editingName ? (
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onBlur={handleRename}
              onKeyDown={(e) => { if (e.key === 'Enter') handleRename(); if (e.key === 'Escape') { e.stopPropagation(); setEditingName(false); } }}
              className="text-sm font-bold bg-transparent border-b border-blue-500 outline-none rename-field"
              autoFocus
            />
          ) : (
            <h3
              className="text-sm font-bold cursor-pointer hover:text-blue-400 transition-colors"
              onClick={() => { setEditingName(true); setRenameValue(entityName); }}
            >
              {entityName}
            </h3>
          )}
          {!editingName && (
            <Button
              variant="ghost"
              title={`Rename entity ${entityName}`}
              className="p-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-70 duration-150 ease-out"
              onClick={() => { setEditingName(true); setRenameValue(entityName); }}
            >
              <Pencil size={10} />
            </Button>
          )}
        </div>

        {editingName && hasConflict && (
          <p role="alert" className="text-xs text-red-400">
            Entity {renameValue.trim()} already exists
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{fieldEntries.length} fields · {relationsCount} relations · {indexesCount} indexes · {seedCount} seed</span>
          {[...new Set(features)].map((id) => {
            const Icon = featureIcons[id];
            return (
              <span key={id} title={id} className="inline-flex text-muted-foreground">
                <Icon size={12} />
              </span>
            );
          })}
          {isDirty ? (
            <span className="ml-auto inline-flex" title="Changes are saved locally automatically">
              <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
            </span>
          ) : savedAt > 0 ? (
            <span className="ml-auto inline-flex" title="All changes saved locally">
              <Check size={12} className="text-emerald-500" />
            </span>
          ) : null}
        </div>

        <TabBar tabs={tabs} activeTab={activeTab} onChange={setActiveTab} />
      </div>

      {activeTab === 'fields' && (
        <div className="space-y-2">
          <AddItem
            label="Fields"
            placeholder="Field name..."
            onAdd={handleAddField}
            validate={(name) => !fields[name]}
          />

          {fieldEntries.length === 0 ? (
            <EmptyState message="No fields yet" />
          ) : (
            <div className="space-y-0.5">
              {fieldEntries.map(({ name, definition, parsed }) => {
                const TypeIcon = getTypeIcon(parsed.type);
                return (
                  <SelectableListItem
                    key={name}
                    name={name}
                    subtitle={definition}
                    icon={<TypeIcon size={13} />}
                    isSelected={selectedField === name}
                    onClick={() => selectField(name)}
                    onDelete={() => {
                      removeField(entityName, name);
                      if (selectedField === name) selectField(null);
                    }}
                    className={name === justAddedField ? 'motion-rise' : undefined}
                    onAnimationEnd={() => setJustAddedField(null)}
                  />
                );
              })}
            </div>
          )}

          <FormSection
            label="Features & injected fields"
            collapsible
            summary={`${features.length} active`}
            defaultOpen={features.length > 0}
          >
            <div className="flex flex-wrap gap-1.5">
              {featureOptions.map(({ id, label, color }) => {
                const active = features.includes(id);
                const Icon = featureIcons[id];
                return (
                  <Button
                    key={id}
                    variant="ghost"
                    onClick={() => toggleFeature(id)}
                    className={`flex items-center gap-1 px-2 py-1 font-medium ${
                      active
                        ? `${color} text-white`
                        : 'bg-muted text-muted-foreground hover:bg-accent'
                    }`}
                  >
                    <Icon size={12} />
                    {label}
                  </Button>
                );
              })}
            </div>

            {injectedFields.length > 0 && (
              <div className="space-y-0.5 pt-1">
                <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                  Injected by features
                </span>
                {injectedFields.map((f) => (
                  <InjectedRow key={f.name} field={f} animateIn={freshInjected.has(f.name)} />
                ))}
              </div>
            )}
          </FormSection>

          {selectedField && fields[selectedField] && (
            <div className="mt-3 pt-3 border-t border-themed">
              <FieldEditor key={`${entityName}:${selectedField}`} entityName={entityName} fieldName={selectedField} />
            </div>
          )}
        </div>
      )}

      {activeTab === 'indexes' && (
        <IndexEditor entityName={entityName} />
      )}

      {activeTab === 'seed' && (
        <SeedEditor entityName={entityName} />
      )}

      {activeTab === 'permissions' && (
        <PermissionMatrix entityName={entityName} />
      )}
    </div>
  );
}
