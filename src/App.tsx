import { useEffect, useState, Component, type ReactNode } from 'react';
import AppLayout from '@/components/layout/AppLayout';
import { useUIStore } from '@/stores/ui-store';
import { useDomainStore } from '@/stores/domain-store';
import { loadSpecmetaFromWasm } from '@/lib/specmeta';
import { loadWasmValidator } from '@/lib/wasm-loader';
import { parseDomainYaml, serializeDomainYaml } from '@/lib/yaml-parser';
import { exportYamlText } from '@/stores/domain-store';
import { loadAutosave, saveAutosave } from '@/lib/persistence';
import { SHARE_HASH_PREFIX, decodeShare } from '@/lib/share-link';
import Button from '@/components/ui/Button';

class ErrorBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode },
  { hasError: boolean; error: Error | null }
> {
  state = { hasError: false, error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        this.props.fallback || (
          <div className="flex flex-col items-center justify-center h-screen w-screen bg-background text-foreground p-8">
            <h2 className="text-lg font-bold mb-2">Something went wrong</h2>
            <p className="text-sm text-muted-foreground mb-4">
              {this.state.error?.message || 'An unexpected error occurred'}
            </p>
            <Button
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm"
            >
              Reload page
            </Button>
          </div>
        )
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const darkMode = useUIStore((s) => s.darkMode);
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    let cancelled = false;
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    let unsubscribe: (() => void) | null = null;
    (async () => {
      // Boot the WASM backend once. If it fails, the app still boots — specmeta
      // falls back to its frozen baseline and validation is skipped.
      await loadWasmValidator();
      if (cancelled) return;
      loadSpecmetaFromWasm();
      setBooted(true);

      // Restore precedence: share hash > autosave > default. Runs only after
      // WASM is ready so the WASM parse path (which preserves fieldOrder)
      // is the one used; the fallback parser would silently drop it.
      const bootVersion = useDomainStore.getState().schemaVersion;
      let restored = false;
      let restoredFromHash = false;
      if (window.location.hash.startsWith(SHARE_HASH_PREFIX)) {
        const text = await decodeShare(window.location.hash);
        if (
          text !== null &&
          !cancelled &&
          useDomainStore.getState().schemaVersion === bootVersion
        ) {
          restored = useDomainStore.getState().restoreFromYaml(text);
          restoredFromHash = restored;
        }
      }
      if (!restored && !cancelled) {
        const saved = loadAutosave();
        if (saved && useDomainStore.getState().schemaVersion === bootVersion) {
          restored = useDomainStore.getState().restoreFromYaml(saved.yamlText);
        }
      }
      if (restoredFromHash) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }

      // Starter default is closed in the store; open it only when nothing
      // was restored, so returning users never see it flash before restore.
      if (!restored && !cancelled) {
        const ui = useUIStore.getState();
        if (!ui.generatePanelOpen && !ui.agentPanelOpen && !ui.snapshotsOpen) {
          ui.setStarterOpen(true);
        }
      }

      // Autosave: debounce writes of the freshest text (see exportYamlText).
      // Editor-sourced text is only persisted once it parses — overwriting
      // the last good autosave with invalid YAML would lose the model on
      // reload (restore rejects it). One delayed retry on quota failure.
      const attemptSave = (isRetry: boolean) => {
        const s = useDomainStore.getState();
        const canonical = exportYamlText(s);
        const stored = loadAutosave();
        if (stored?.yamlText === canonical && s.savedYamlText === canonical && s.schemaVersion === s.savedSchemaVersion) return;
        if (s.yamlPendingSync || s.lastChangeSource === 'yaml') {
          try {
            parseDomainYaml(canonical);
          } catch {
            return;
          }
        }
        // Verbatim-preserve: stored text (comments/key order) that already
        // serializes to the current canonical text is kept as-is, so
        // comments survive reload instead of being rewritten away.
        if (stored && stored.yamlText !== canonical) {
          try {
            const parsed = parseDomainYaml(stored.yamlText);
            if (serializeDomainYaml(parsed.schema, parsed.fieldOrder) === canonical) {
              s.markSaved(canonical, s.schemaVersion, stored.savedAt);
              return;
            }
          } catch {
            // Unparseable stored text falls through to a fresh write below.
          }
        }
        const savedAt = Date.now();
        if (saveAutosave({ v: 1, yamlText: canonical, fieldOrder: s.fieldOrder, savedAt })) {
          s.markSaved(canonical, s.schemaVersion, savedAt);
        } else if (!isRetry) {
          saveTimer = setTimeout(() => attemptSave(true), 2000);
        }
      };
      unsubscribe = useDomainStore.subscribe(() => {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => attemptSave(false), 500);
      });
    })();
    return () => {
      cancelled = true;
      if (saveTimer) clearTimeout(saveTimer);
      unsubscribe?.();
    };
  }, []);

  if (!booted) {
    return (
      <div className="flex items-center justify-center h-screen w-screen bg-background text-foreground">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin motion-reduce:animate-none rounded-full border-2 border-primary border-t-transparent" />
          <span className="text-sm text-muted-foreground">Loading DomainCraft Studio…</span>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <AppLayout />
    </ErrorBoundary>
  );
}