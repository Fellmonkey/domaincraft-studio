import Editor from '@monaco-editor/react';
import { useDomainStore } from '@/stores/domain-store';
import { useUIStore } from '@/stores/ui-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDebouncedCallback } from '@/hooks/useDebouncedCallback';
import { useValidationErrors } from '@/hooks/useValidationErrors';
import { buildMarkers } from '@/lib/yaml-locate';
import { editorHandle } from '@/lib/editor-handle';
import { registerDomainCraftIntellisense } from '@/lib/monaco/intellisense';

const editorOptions = {
  minimap: { enabled: false },
  fontSize: 13,
  lineNumbers: 'on' as const,
  scrollBeyondLastLine: false,
  wordWrap: 'on' as const,
  tabSize: 2,
  automaticLayout: true,
};

interface CodeModelLike {
  getLineMaxColumn(lineNumber: number): number;
}

interface EditorInstanceLike {
  getModel(): CodeModelLike | null;
  revealLineInCenter: (lineNumber: number, scrollType?: number) => void;
  setPosition: (position: { lineNumber: number; column: number }) => void;
  focus: () => void;
  setValue: (value: string) => void;
  getValue: () => string;
  saveViewState?: () => unknown;
  restoreViewState?: (viewState: unknown) => void;
}

interface MarkerLike {
  severity: number;
  startLineNumber: number;
  endLineNumber: number;
  startColumn: number;
  endColumn: number;
  message: string;
  source: string;
}

interface MonacoLike {
  editor: {
    setModelMarkers: (model: CodeModelLike, owner: string, markers: MarkerLike[]) => void;
  };
}

const MARKER_OWNER = 'domaincraft';
const SEVERITY_WARNING = 4;
const SEVERITY_ERROR = 8;

export default function YamlEditor() {
  const yamlText = useDomainStore(s => s.yamlText);
  const setYamlText = useDomainStore(s => s.setYamlText);
  const syncFromYaml = useDomainStore(s => s.syncFromYaml);
  const darkMode = useUIStore(s => s.darkMode);
  const { errors } = useValidationErrors();
  const editorRef = useRef<EditorInstanceLike | null>(null);
  const monacoRef = useRef<MonacoLike | null>(null);
  const [editorReady, setEditorReady] = useState(false);
  // Uncontrolled editor: own typing never round-trips through the value
  // prop (which would clobber Monaco's undo stack on every sync). External
  // changes (GUI edits, undo, restore, import) are pushed imperatively
  // only when they diverge from what the editor itself last reported.
  const lastValueRef = useRef(yamlText);
  // The exact text last pushed imperatively into Monaco: its resulting
  // onChange echo must not bounce back as a fresh editor edit.
  const expectedEchoRef = useRef<string | null>(null);

  const debouncedSyncFromYaml = useDebouncedCallback(syncFromYaml, 500);

  const handleChange = useCallback((value: string | undefined) => {
    if (value === undefined) return;
    if (expectedEchoRef.current !== null && value === expectedEchoRef.current) {
      expectedEchoRef.current = null;
      lastValueRef.current = value;
      return;
    }
    expectedEchoRef.current = null;
    lastValueRef.current = value;
    setYamlText(value);
    debouncedSyncFromYaml();
  }, [setYamlText, debouncedSyncFromYaml]);

  useEffect(() => {
    const editor = editorRef.current;
    if (editor && yamlText !== lastValueRef.current) {
      expectedEchoRef.current = yamlText;
      const vs = editor.saveViewState?.();
      editor.setValue(yamlText);
      if (vs) editor.restoreViewState?.(vs);
      lastValueRef.current = yamlText;
    }
  }, [yamlText]);

  const handleMount = useCallback((editor: unknown, monaco: unknown) => {
    const e = editor as EditorInstanceLike;
    editorRef.current = e;
    monacoRef.current = monaco as MonacoLike;
    editorHandle.attach(e);
    setEditorReady(true);
  }, []);

  useEffect(() => {
    return () => {
      if (useDomainStore.getState().yamlPendingSync) useDomainStore.getState().syncFromYaml();
      const model = editorRef.current?.getModel();
      if (model && monacoRef.current) {
        monacoRef.current.editor.setModelMarkers(model, MARKER_OWNER, []);
      }
      editorHandle.detach();
      editorRef.current = null;
      monacoRef.current = null;
    };
  }, []);

  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (!model || !monacoRef.current) return;
    // Locate against the text as of this errors batch — re-locating on
    // every keystroke (before the next validation lands) makes markers
    // slide to coincidental lines or vanish mid-typing.
    const markers = buildMarkers(errors, useDomainStore.getState().yamlText).map(m => ({
      severity: m.warning ? SEVERITY_WARNING : SEVERITY_ERROR,
      startLineNumber: m.line,
      endLineNumber: m.line,
      startColumn: 1,
      endColumn: model.getLineMaxColumn(m.line),
      message: m.message,
      source: 'DomainCraft',
    }));
    monacoRef.current.editor.setModelMarkers(model, MARKER_OWNER, markers);
  }, [errors, editorReady]);

  return (
    <div className="w-full h-full">
      <Editor
        language="yaml"
        defaultValue={yamlText}
        beforeMount={(monaco: unknown) => registerDomainCraftIntellisense(monaco)}
        onChange={handleChange}
        onMount={handleMount}
        theme={darkMode ? 'vs-dark' : 'vs'}
        options={editorOptions}
      />
    </div>
  );
}
