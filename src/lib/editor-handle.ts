// Shared handle to the Monaco editor instance. ValidationErrors (bottom bar)
// and YamlEditor are siblings with no ref path between them, and the editor
// only mounts in code/split view — so reveal requests queue here and are
// consumed on mount. Non-reactive by design: no re-render churn.

export interface EditorLike {
  revealLineInCenter: (lineNumber: number, scrollType?: number) => void;
  setPosition: (position: { lineNumber: number; column: number }) => void;
  focus: () => void;
}

let editor: EditorLike | null = null;
let pendingLine: number | null = null;

export const editorHandle = {
  attach(e: EditorLike): void {
    editor = e;
    if (pendingLine !== null) {
      const line = pendingLine;
      pendingLine = null;
      revealNow(line);
    }
  },
  detach(): void {
    editor = null;
  },
  reveal(line: number): void {
    if (editor) {
      revealNow(line);
    } else {
      pendingLine = line;
    }
  },
};

function revealNow(line: number): void {
  if (!editor) return;
  editor.revealLineInCenter(line, 1);
  editor.setPosition({ lineNumber: line, column: 1 });
  editor.focus();
}
