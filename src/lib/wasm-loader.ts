let wasmReady = false;
let loadPromise: Promise<boolean> | null = null;
let wasmLoadError = false;

declare global {
  interface Window {
    Go: new () => {
      importObject: Record<string, WebAssembly.ModuleImports>;
      run(instance: WebAssembly.Instance): void;
    };
    goValidate?: (yamlText: string) => string;
    goParseField?: (fieldDef: string, fieldName?: string) => string;
    goParseDomain?: (yamlText: string) => string;
    goSpecmeta?: () => string;
    goVersion?: () => string;
    goGenerate?: (yamlText: string, bridgeRef: string, packagesJSON?: string, optionsJSON?: string) => string;
    goImportPrisma?: (prismaText: string, projectName?: string) => string;
  }
}

const wasmBaseUrl = `${import.meta.env.BASE_URL}wasm/`;

export async function loadWasmValidator(): Promise<boolean> {
  if (wasmReady) return true;
  // Share the in-flight load: React StrictMode mounts effects twice in dev,
  // and a second caller must await the same attempt instead of reporting
  // "not ready" (which silently degraded specmeta to the frozen baseline).
  if (loadPromise) return loadPromise;
  if (wasmLoadError) return false;

  loadPromise = (async () => {
    try {
    if (!window.Go) {
      await new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `${wasmBaseUrl}wasm_exec.js`;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Failed to load wasm_exec.js'));
        document.head.appendChild(script);
      });
    }

    const go = new window.Go();
    const result = await WebAssembly.instantiateStreaming(
      fetch(`${wasmBaseUrl}validate.wasm`),
      go.importObject,
    );
    go.run(result.instance);
    wasmReady = true;
    return true;
    } catch (e) {
      console.warn('WASM validator not available:', e);
      wasmLoadError = true;
      return false;
    }
  })();
  return loadPromise;
}

export function isWasmReady(): boolean {
  return wasmReady;
}

export function getWasmVersion(): string | null {
  return typeof window.goVersion === 'function' ? window.goVersion() : null;
}

// Feature-detect (not version strings): a WASM build predating the renderer
// export simply has no goGenerate, and generation UI must degrade.
export function wasmGenerateAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.goGenerate === 'function';
}

export function wasmImportAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.goImportPrisma === 'function';
}
