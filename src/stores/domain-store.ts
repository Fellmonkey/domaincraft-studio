import { create } from 'zustand';
import type { DomainSchema, EntityDefinition, IndexDefinition, AuthConfig } from '@/types/domain';
import { parseDomainYaml, parseFieldDefinition, serializeDomainYaml, serializeFieldDefinition } from '@/lib/yaml-parser';
import { canonicalValue } from '@/lib/schema-diff';
import { SPECMETA } from '@/lib/specmeta';

interface HistorySnapshot {
  schema: DomainSchema;
  fieldOrder: Record<string, string[]>;
}

interface DomainState {
  schema: DomainSchema;
  selectedEntity: string | null;
  selectedField: string | null;
  yamlText: string;
  lastChangeSource: 'gui' | 'yaml' | null;
  fieldOrder: Record<string, string[]>;
  schemaVersion: number;
  past: HistorySnapshot[];
  future: HistorySnapshot[];
  canUndo: boolean;
  canRedo: boolean;
  savedYamlText: string;
  savedSchemaVersion: number;
  savedAt: number;
  /** Bumped by undo/redo/restore so external debounces can detect stale writes. */
  historyEpoch: number;
  /** Monaco text not yet synced into the schema (500ms debounce pending). */
  yamlPendingSync: boolean;

  undo: () => void;
  redo: () => void;
  markSaved: (yamlText: string, schemaVersion: number, savedAt: number) => void;
  restoreFromYaml: (text: string) => boolean;
  applyExternalYaml: (text: string) => boolean;
  renameField: (entityName: string, oldName: string, newName: string) => boolean;

  setSchema: (schema: DomainSchema) => void;
  setYamlText: (text: string) => void;
  syncFromYaml: () => boolean;
  syncToYaml: () => void;

  addEntity: (name: string) => void;
  removeEntity: (name: string) => void;
  renameEntity: (oldName: string, newName: string) => void;
  updateEntity: (name: string, update: Partial<EntityDefinition>) => void;
  selectEntity: (name: string | null) => void;

  addField: (entityName: string, fieldName: string, definition: string) => void;
  removeField: (entityName: string, fieldName: string) => void;
  updateField: (entityName: string, fieldName: string, definition: string) => void;
  selectField: (fieldName: string | null) => void;

  addEnum: (name: string, values: string[]) => void;
  removeEnum: (name: string) => void;
  updateEnum: (name: string, values: string[]) => void;

  updateProject: (update: Partial<DomainSchema['project']>) => void;
  updateSchemaField: <K extends keyof DomainSchema>(key: K, value: DomainSchema[K]) => void;
  updateAuth: (update: Partial<AuthConfig>) => void;

  addIndex: (entityName: string, index: IndexDefinition) => void;
  removeIndex: (entityName: string, indexIdx: number) => void;
  updateIndex: (entityName: string, indexIdx: number, index: IndexDefinition) => void;

  addSeedEntry: (entityName: string, entry: Record<string, unknown>) => void;
  removeSeedEntry: (entityName: string, entryIdx: number) => void;
  updateSeedEntry: (entityName: string, entryIdx: number, entry: Record<string, unknown>) => void;

  addRoleToEntity: (entityName: string, role: string) => void;
  removeRole: (role: string) => void;

  getAllRoles: () => string[];
  loadSample: () => void;
}

const defaultSchema: DomainSchema = {
  project: { name: 'MyApp' },
  entities: {},
};

const YAML_DEBOUNCE_MS = 200;

const HISTORY_LIMIT = 100;
const HISTORY_COALESCE_MS = 800;

// Equality for syncFromYaml: a hand-built default schema and the same
// schema after a parse round-trip differ only by materialized defaults
// (undefined-valued keys the parser fills in, empty enums {}). Normalize
// both sides before comparing so echo syncs are recognized as no-ops.
function normalizedForCompare(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizedForCompare);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      if (k === 'enums' && v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0) {
        continue;
      }
      out[k] = normalizedForCompare(v);
    }
    return out;
  }
  return value;
}

export const useDomainStore = create<DomainState>((set, get) => {
  let yamlTimer: ReturnType<typeof setTimeout> | null = null;
  let lastPushAt = 0;
  let lastPushSource = '';

  function cloneSnapshot(): HistorySnapshot {
    const s = get();
    return structuredClone({ schema: s.schema, fieldOrder: s.fieldOrder });
  }

  // Record the pre-mutation state. Bursts (per-keystroke inspector edits)
  // coalesce within one source: the first push captures the burst start,
  // later pushes inside the window are skipped so one Ctrl+Z leaves the
  // whole burst. A push from the other source (GUI vs YAML text) is never
  // coalesced away — undo granularity differs per surface on purpose.
  function pushHistory(source: 'gui' | 'yaml' | 'external'): void {
    const now = Date.now();
    if (source === lastPushSource && now - lastPushAt < HISTORY_COALESCE_MS) return;
    lastPushAt = now;
    lastPushSource = source;
    const past = [...get().past.slice(-(HISTORY_LIMIT - 1)), cloneSnapshot()];
    set({ past, future: [], canUndo: true, canRedo: false });
  }

  function applyMutation(mutator: (schema: DomainSchema) => DomainSchema) {
    // Flush pending editor text into the schema first, so the GUI mutation
    // applies on top of what the user sees in Monaco instead of racing it.
    if (get().yamlPendingSync) get().syncFromYaml();
    pushHistory('gui');
    set({
      schema: mutator(get().schema),
      lastChangeSource: 'gui',
      schemaVersion: get().schemaVersion + 1,
    });
    if (yamlTimer) clearTimeout(yamlTimer);
    yamlTimer = setTimeout(() => {
      set({ yamlText: serializeDomainYaml(get().schema, get().fieldOrder), yamlPendingSync: false });
    }, YAML_DEBOUNCE_MS);
  }

  function setFieldOrder(entityName: string, order: string[]) {
    set({ fieldOrder: { ...get().fieldOrder, [entityName]: order } });
  }

  function deleteFieldOrder(entityName: string) {
    const next = { ...get().fieldOrder };
    delete next[entityName];
    set({ fieldOrder: next });
  }

  function getFieldOrder(entityName: string): string[] | undefined {
    return get().fieldOrder[entityName];
  }

  function updateEntityFields(entityName: string, updater: (entity: EntityDefinition) => EntityDefinition) {
    applyMutation((s) => {
      const entity = s.entities[entityName];
      if (!entity) return s;
      return { ...s, entities: { ...s.entities, [entityName]: updater(entity) } };
    });
  }

  return {
    schema: defaultSchema,
    selectedEntity: null,
    selectedField: null,
    yamlText: serializeDomainYaml(defaultSchema),
    lastChangeSource: null,
    fieldOrder: {},
    schemaVersion: 0,
    past: [],
    future: [],
    canUndo: false,
    canRedo: false,
    savedYamlText: serializeDomainYaml(defaultSchema),
    savedSchemaVersion: 0,
    savedAt: 0,
    historyEpoch: 0,
    yamlPendingSync: false,

    undo: () => {
      const s = get();
      const snap = s.past[s.past.length - 1];
      if (!snap) return;
      const past = s.past.slice(0, -1);
      const future = [...s.future, cloneSnapshot()];
      if (yamlTimer) { clearTimeout(yamlTimer); yamlTimer = null; }
      lastPushAt = 0;
      lastPushSource = '';
      const entityOk = s.selectedEntity !== null && snap.schema.entities[s.selectedEntity] !== undefined;
      const fieldOk =
        entityOk &&
        s.selectedField !== null &&
        snap.schema.entities[s.selectedEntity!]?.fields[s.selectedField!] !== undefined;
      set({
        schema: snap.schema,
        fieldOrder: snap.fieldOrder,
        yamlText: serializeDomainYaml(snap.schema, snap.fieldOrder),
        schemaVersion: s.schemaVersion + 1,
        lastChangeSource: 'gui',
        historyEpoch: s.historyEpoch + 1,
        yamlPendingSync: false,
        past,
        future,
        canUndo: past.length > 0,
        canRedo: true,
        selectedEntity: entityOk ? s.selectedEntity : null,
        selectedField: fieldOk ? s.selectedField : null,
      });
    },

    redo: () => {
      const s = get();
      const snap = s.future[s.future.length - 1];
      if (!snap) return;
      const future = s.future.slice(0, -1);
      const past = [...s.past, cloneSnapshot()];
      if (yamlTimer) { clearTimeout(yamlTimer); yamlTimer = null; }
      lastPushAt = 0;
      lastPushSource = '';
      const entityOk = s.selectedEntity !== null && snap.schema.entities[s.selectedEntity] !== undefined;
      const fieldOk =
        entityOk &&
        s.selectedField !== null &&
        snap.schema.entities[s.selectedEntity!]?.fields[s.selectedField!] !== undefined;
      set({
        schema: snap.schema,
        fieldOrder: snap.fieldOrder,
        yamlText: serializeDomainYaml(snap.schema, snap.fieldOrder),
        schemaVersion: s.schemaVersion + 1,
        lastChangeSource: 'gui',
        historyEpoch: s.historyEpoch + 1,
        yamlPendingSync: false,
        past,
        future,
        canUndo: true,
        canRedo: future.length > 0,
        selectedEntity: entityOk ? s.selectedEntity : null,
        selectedField: fieldOk ? s.selectedField : null,
      });
    },

    markSaved: (yamlText, schemaVersion, savedAt) => {
      set({ savedYamlText: yamlText, savedSchemaVersion: schemaVersion, savedAt });
    },

    restoreFromYaml: (text) => {
      let result: ReturnType<typeof parseDomainYaml>;
      try {
        result = parseDomainYaml(text);
      } catch (e) {
        console.error('Failed to restore YAML:', e);
        return false;
      }
      if (yamlTimer) { clearTimeout(yamlTimer); yamlTimer = null; }
      lastPushAt = 0;
      lastPushSource = '';
      const version = get().schemaVersion + 1;
      set({
        schema: result.schema,
        yamlText: text,
        lastChangeSource: 'gui',
        historyEpoch: get().historyEpoch + 1,
        yamlPendingSync: false,
        fieldOrder: result.fieldOrder,
        schemaVersion: version,
        past: [],
        future: [],
        canUndo: false,
        canRedo: false,
        selectedEntity: null,
        selectedField: null,
        savedYamlText: text,
        savedSchemaVersion: version,
        savedAt: Date.now(),
      });
      return true;
    },

    // Like restoreFromYaml, but records history first so an imported model
    // (agent reply, Prisma paste) can be undone back to the previous model.
    applyExternalYaml: (text) => {
      let result: ReturnType<typeof parseDomainYaml>;
      try {
        result = parseDomainYaml(text);
      } catch (e) {
        console.error('Failed to apply external YAML:', e);
        return false;
      }
      if (yamlTimer) { clearTimeout(yamlTimer); yamlTimer = null; }
      lastPushAt = 0;
      lastPushSource = '';
      pushHistory('external');
      const version = get().schemaVersion + 1;
      set({
        schema: result.schema,
        yamlText: text,
        lastChangeSource: 'gui',
        historyEpoch: get().historyEpoch + 1,
        yamlPendingSync: false,
        fieldOrder: result.fieldOrder,
        schemaVersion: version,
        selectedEntity: null,
        selectedField: null,
        savedYamlText: text,
        savedSchemaVersion: version,
        savedAt: Date.now(),
      });
      return true;
    },

    renameField: (entityName, oldName, newName) => {
      const entity = get().schema.entities[entityName];
      if (!entity || entity.fields[oldName] === undefined) return false;
      if (newName === oldName || entity.fields[newName] !== undefined) return false;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(newName)) return false;

      const parsed = parseFieldDefinition(oldName, entity.fields[oldName]);
      if (parsed.validations.old_name === newName) {
        delete parsed.validations.old_name;
      } else {
        parsed.validations.old_name = oldName;
      }
      const newDef = serializeFieldDefinition(parsed);

      const renameRef = (ref: string): string => {
        if (ref === oldName) return newName;
        if (ref.startsWith(oldName + ':')) return newName + ref.slice(oldName.length);
        return ref;
      };

      applyMutation((s) => {
        const ent = s.entities[entityName];
        if (!ent) return s;
        const fields: Record<string, string> = {};
        for (const [k, v] of Object.entries(ent.fields)) {
          fields[k === oldName ? newName : k] = k === oldName ? newDef : v;
        }
        const indexes = ent.indexes?.map((ix) => ({
          ...ix,
          fields: ix.fields.map(renameRef),
          ...(ix.sort ? { sort: ix.sort.map(renameRef) } : {}),
        }));
        const seed = ent.seed?.map((entry) => {
          const out: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(entry)) out[k === oldName ? newName : k] = v;
          return out;
        });
        return {
          ...s,
          entities: {
            ...s.entities,
            [entityName]: {
              ...ent,
              fields,
              ...(indexes ? { indexes } : {}),
              ...(seed ? { seed } : {}),
            },
          },
        };
      });

      const order = get().fieldOrder[entityName] ?? Object.keys(entity.fields);
      setFieldOrder(entityName, order.map((f) => (f === oldName ? newName : f)));
      if (get().selectedField === oldName) set({ selectedField: newName });
      return true;
    },

    setSchema: (schema) => {
      pushHistory('external');
      set({ schema, yamlText: serializeDomainYaml(schema, get().fieldOrder), lastChangeSource: 'gui', yamlPendingSync: false, schemaVersion: get().schemaVersion + 1 });
    },

    setYamlText: (text) => {
      // Editor typing wins over a pending GUI->YAML serialization: without
      // this the 200ms timer would overwrite the controlled editor value
      // and eat the characters typed inside its window.
      if (yamlTimer) { clearTimeout(yamlTimer); yamlTimer = null; }
      set({ yamlText: text, yamlPendingSync: true });
    },

    syncFromYaml: () => {
      const { yamlText } = get();
      try {
        const result = parseDomainYaml(yamlText);
        if (yamlTimer) { clearTimeout(yamlTimer); yamlTimer = null; }
        const current = get();
        if (
          canonicalValue(normalizedForCompare(result.schema)) === canonicalValue(normalizedForCompare(current.schema)) &&
          canonicalValue(normalizedForCompare(result.fieldOrder)) === canonicalValue(normalizedForCompare(current.fieldOrder))
        ) {
          set({ yamlPendingSync: false });
          return true;
        }
        pushHistory('yaml');
        set({ schema: result.schema, lastChangeSource: 'yaml', yamlPendingSync: false, fieldOrder: result.fieldOrder, schemaVersion: get().schemaVersion + 1 });
        return true;
      } catch (e) {
        console.error('Failed to parse YAML:', e);
        return false;
      }
    },

    syncToYaml: () => {
      const { schema, fieldOrder } = get();
      set({ yamlText: serializeDomainYaml(schema, fieldOrder), lastChangeSource: 'gui', yamlPendingSync: false });
    },

    selectEntity: (name) => set({ selectedEntity: name, selectedField: null }),
    selectField: (fieldName) => set({ selectedField: fieldName }),

    addEntity: (name) => {
      applyMutation((s) => ({
        ...s,
        entities: {
          ...s.entities,
          [name]: { fields: { id: 'uuid [primary]' } },
        },
      }));
      setFieldOrder(name, ['id']);
      set({ selectedEntity: name, selectedField: null });
    },

    removeEntity: (name) => {
      applyMutation((s) => {
        const rest = { ...s.entities };
        delete rest[name];
        return { ...s, entities: rest };
      });
      deleteFieldOrder(name);
    },

    renameEntity: (oldName: string, newName: string) => {
      if (oldName === newName || get().schema.entities[newName]) return;
      applyMutation((s) => {
        const entity = s.entities[oldName];
        if (!entity) return s;
        const rest = { ...s.entities };
        delete rest[oldName];
        // Record old_name so the CLI migration engine detects the rename
        // and can offer to rename orphaned custom files.
        return { ...s, entities: { ...rest, [newName]: { ...entity, old_name: oldName } } };
      });
      const order = getFieldOrder(oldName);
      if (order) {
        setFieldOrder(newName, order);
        deleteFieldOrder(oldName);
      }
      set({ selectedEntity: newName });
    },

    updateEntity: (name: string, update: Partial<EntityDefinition>) => {
      updateEntityFields(name, (entity) => ({ ...entity, ...update }));
    },

    addField: (entityName: string, fieldName: string, definition: string) => {
      const entity = get().schema.entities[entityName];
      if (!entity || entity.fields[fieldName]) return;
      updateEntityFields(entityName, (current) => ({
        ...current,
        fields: { ...current.fields, [fieldName]: definition },
      }));
      const order = getFieldOrder(entityName) || Object.keys(entity.fields);
      if (!order.includes(fieldName)) {
        setFieldOrder(entityName, [...order, fieldName]);
      }
    },

    removeField: (entityName: string, fieldName: string) => {
      updateEntityFields(entityName, (entity) => {
        const rest = { ...entity.fields };
        delete rest[fieldName];
        return { ...entity, fields: rest };
      });
      const order = getFieldOrder(entityName);
      if (order) {
        setFieldOrder(entityName, order.filter((k) => k !== fieldName));
      }
    },

    updateField: (entityName: string, fieldName: string, definition: string) => {
      updateEntityFields(entityName, (entity) => ({
        ...entity,
        fields: { ...entity.fields, [fieldName]: definition },
      }));
    },

    addEnum: (name: string, values: string[]) => {
      applyMutation((s) => ({
        ...s,
        enums: { ...(s.enums || {}), [name]: values },
      }));
    },

    removeEnum: (name: string) => {
      applyMutation((s) => {
        const rest = { ...(s.enums || {}) };
        delete rest[name];
        return { ...s, enums: rest };
      });
    },

    updateEnum: (name: string, values: string[]) => {
      applyMutation((s) => ({
        ...s,
        enums: { ...(s.enums || {}), [name]: values },
      }));
    },

    updateProject: (update: Partial<DomainSchema['project']>) => {
      applyMutation((s) => ({
        ...s,
        project: { ...s.project, ...update },
      }));
    },

    updateSchemaField: <K extends keyof DomainSchema>(key: K, value: DomainSchema[K]) => {
      applyMutation((s) => ({ ...s, [key]: value }));
    },

    updateAuth: (update: Partial<AuthConfig>) => {
      applyMutation((s) => ({
        ...s,
        auth: { ...(s.auth || { type: 'jwt' as const }), ...update },
      }));
    },

    addIndex: (entityName: string, index: IndexDefinition) => {
      updateEntityFields(entityName, (entity) => ({
        ...entity,
        indexes: [...(entity.indexes || []), index],
      }));
    },

    removeIndex: (entityName: string, indexIdx: number) => {
      updateEntityFields(entityName, (entity) => {
        if (!entity.indexes) return entity;
        return { ...entity, indexes: entity.indexes.filter((_, i) => i !== indexIdx) };
      });
    },

    updateIndex: (entityName: string, indexIdx: number, index: IndexDefinition) => {
      updateEntityFields(entityName, (entity) => {
        if (!entity.indexes) return entity;
        const indexes = [...entity.indexes];
        indexes[indexIdx] = index;
        return { ...entity, indexes };
      });
    },

    addSeedEntry: (entityName: string, entry: Record<string, unknown>) => {
      updateEntityFields(entityName, (entity) => ({
        ...entity,
        seed: [...(entity.seed || []), entry],
      }));
    },

    removeSeedEntry: (entityName: string, entryIdx: number) => {
      updateEntityFields(entityName, (entity) => {
        if (!entity.seed) return entity;
        return { ...entity, seed: entity.seed.filter((_, i) => i !== entryIdx) };
      });
    },

    updateSeedEntry: (entityName: string, entryIdx: number, entry: Record<string, unknown>) => {
      updateEntityFields(entityName, (entity) => {
        if (!entity.seed) return entity;
        const seed = [...entity.seed];
        seed[entryIdx] = entry;
        return { ...entity, seed };
      });
    },

    addRoleToEntity: (entityName: string, role: string) => {
      updateEntityFields(entityName, (entity) => {
        const permissions = { ...entity.permissions };
        permissions.read = [...(permissions.read || []), role];
        return { ...entity, permissions };
      });
    },

    removeRole: (role: string) => {
      applyMutation((s) => {
        const nextEntities = { ...s.entities };
        for (const [name, ent] of Object.entries(s.entities)) {
          if (!ent.permissions) continue;
          const nextPerms = { ...ent.permissions };
          let changed = false;
          const permissionOps = SPECMETA.permissionKeys as Array<keyof NonNullable<EntityDefinition['permissions']>>;
          for (const op of permissionOps) {
            const current = nextPerms[op] || [];
            const filtered = current.filter((r) => r !== role);
            if (filtered.length !== current.length) {
              nextPerms[op] = filtered;
              changed = true;
            }
          }
          if (changed) {
            nextEntities[name] = { ...ent, permissions: nextPerms };
          }
        }
        return { ...s, entities: nextEntities };
      });
    },

    getAllRoles: () => {
      const { schema } = get();
      const roles = new Set<string>();
      const crudOps = ['read', 'create', 'update', 'delete'] as const;
      for (const ent of Object.values(schema.entities)) {
        for (const op of crudOps) {
          for (const role of (ent.permissions?.[op] || [])) {
            roles.add(role);
          }
        }
      }
      return Array.from(roles).sort();
    },

    loadSample: () => {
      import('@/lib/sample-data').then(({ sampleYaml }) => {
        try {
          const result = parseDomainYaml(sampleYaml);
          if (yamlTimer) { clearTimeout(yamlTimer); yamlTimer = null; }
          pushHistory('external');
          set({ schema: result.schema, yamlText: serializeDomainYaml(result.schema, result.fieldOrder), lastChangeSource: 'gui', yamlPendingSync: false, historyEpoch: get().historyEpoch + 1, selectedEntity: null, selectedField: null, fieldOrder: result.fieldOrder, schemaVersion: get().schemaVersion + 1 });
        } catch (e) {
          console.error('Failed to load sample:', e);
        }
      });
    },
  };
});

export interface DirtyCheckState {
  schemaVersion: number;
  savedSchemaVersion: number;
  yamlText: string;
  savedYamlText: string;
  lastChangeSource: 'gui' | 'yaml' | null;
  yamlPendingSync: boolean;
}

// Dirty = schema moved past the saved version, or unsynced editor text
// differs from what was saved. Comparing gui-sourced yamlText verbatim
// against savedYamlText would stay dirty forever after restoring
// non-canonical YAML (comments/key order), hence the source gate.
export function isModelDirty(s: DirtyCheckState): boolean {
  if (s.schemaVersion !== s.savedSchemaVersion) return true;
  if (s.yamlPendingSync && s.yamlText !== s.savedYamlText) return true;
  return s.lastChangeSource === 'yaml' && s.yamlText !== s.savedYamlText;
}

export interface ExportYamlState extends DirtyCheckState {
  schema: DomainSchema;
  fieldOrder: Record<string, string[]>;
}

// The freshest text for generate/share/autosave: unsynced editor text wins
// over the schema (it is what the user sees and may be mid-typing), GUI
// edits serialize from the schema, synced YAML text is used verbatim.
export function exportYamlText(s: ExportYamlState): string {
  if (s.yamlPendingSync || s.lastChangeSource === 'yaml') return s.yamlText;
  return serializeDomainYaml(s.schema, s.fieldOrder);
}
