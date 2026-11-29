// Agent reply import pipeline: extract a fenced YAML block from a pasted
// agent reply, shape-check it, validate the RAW text with the WASM
// validator (hard errors block acceptance), parse, and diff against the
// current schema. Extraction deliberately does not slice YAML out of prose.

import { parse as parseYaml } from 'yaml';
import type { DomainSchema } from '@/types/domain';
import { parseDomainYaml } from '@/lib/yaml-parser';
import { validateYamlText, type ValidationError } from '@/lib/validator';
import { diffSchemas, type SchemaDiff } from '@/lib/schema-diff';
import { isWasmReady } from '@/lib/wasm-loader';

export const MAX_REPLY_CHARS = 512 * 1024;

export interface ExtractResult {
  ok: boolean;
  yamlText?: string;
  source?: 'fenced-yaml' | 'fenced-plain' | 'whole-text';
  candidates: number;
  error?: string;
}

const FENCE_RE = /(?:```|~~~)[^\n]*\n([\s\S]*?)(?:```|~~~)/g;

function scoreCandidate(block: string, label: string): number {
  let score = 0;
  if (/^project:/m.test(block)) score += 2;
  if (/^entities:/m.test(block)) score += 2;
  if (block.includes('fields:')) score += 1;
  if (/\bya?ml\b/i.test(label)) score += 1;
  return score;
}

export function extractYamlFromReply(text: string): ExtractResult {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (normalized === '') return { ok: false, candidates: 0, error: 'Reply is empty.' };
  if (normalized.length > MAX_REPLY_CHARS) {
    return { ok: false, candidates: 0, error: `Reply is too large (${normalized.length} chars, max ${MAX_REPLY_CHARS}).` };
  }

  const blocks: Array<{ label: string; content: string }> = [];
  FENCE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = FENCE_RE.exec(normalized)) !== null) {
    const fenceLine = m[0].split('\n')[0] ?? '';
    const label = fenceLine.replace(/^(```|~~~)/, '');
    blocks.push({ label, content: m[1] ?? '' });
  }

  let best: { score: number; source: 'fenced-yaml' | 'fenced-plain'; content: string } | null = null;
  for (const block of blocks) {
    const score = scoreCandidate(block.content, block.label);
    if (score <= 0) continue;
    const source = /\bya?ml\b/i.test(block.label) ? 'fenced-yaml' : 'fenced-plain';
    // Tie -> last block wins (agents put the final answer last).
    if (!best || score >= best.score) best = { score, source, content: block.content };
  }
  if (best) {
    return { ok: true, yamlText: best.content.trim() + '\n', source: best.source, candidates: blocks.length };
  }

  // No qualifying fence: accept the whole text only when it IS the YAML.
  try {
    const parsed: unknown = parseYaml(normalized);
    if (isRecord(parsed) && isRecord(parsed.project) && isRecord(parsed.entities)) {
      return { ok: true, yamlText: normalized + '\n', source: 'whole-text', candidates: blocks.length };
    }
  } catch {
    // fall through to the error below
  }

  if (blocks.length > 0) {
    return {
      ok: false,
      candidates: blocks.length,
      error: `Found ${blocks.length} fenced block(s), but none looked like domain.yaml (no top-level project:/entities:). Wrap the complete updated domain.yaml in a \`\`\`yaml fence.`,
    };
  }
  return {
    ok: false,
    candidates: 0,
    error: 'No YAML fence found. Wrap the complete updated domain.yaml in a ```yaml fence and paste again.',
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export interface ReplyCheck {
  /** Extraction + shape checks passed; diff is computed. */
  ok: boolean;
  message?: string;
  extraction?: ExtractResult;
  errors: ValidationError[];
  wasmUnavailable: boolean;
  diff?: SchemaDiff;
  incomingSchema?: DomainSchema;
  yamlText?: string;
}

export function checkReply(text: string, current: DomainSchema): ReplyCheck {
  const extraction = extractYamlFromReply(text);
  if (!extraction.ok || !extraction.yamlText) {
    return { ok: false, message: extraction.error, extraction, errors: [], wasmUnavailable: false };
  }
  const yamlText = extraction.yamlText;

  // Strict shape pre-check: the fallback parser coerces garbage into an
  // empty "Untitled" model, which must never look like a valid reply.
  let shape: unknown;
  try {
    shape = parseYaml(yamlText);
  } catch (e) {
    return {
      ok: false,
      message: `Could not parse YAML: ${e instanceof Error ? e.message : String(e)}`,
      extraction,
      errors: [],
      wasmUnavailable: false,
    };
  }
  if (!isRecord(shape) || !isRecord(shape.project) || typeof shape.project.name !== 'string' || !isRecord(shape.entities)) {
    return {
      ok: false,
      message: 'Reply YAML is missing the required project.name / entities shape. Paste the complete updated domain.yaml, not a patch or fragment.',
      extraction,
      errors: [],
      wasmUnavailable: false,
    };
  }

  const wasmUnavailable = !isWasmReady();
  const errors = wasmUnavailable ? [] : validateYamlText(yamlText);

  let incoming: DomainSchema;
  try {
    incoming = parseDomainYaml(yamlText).schema;
  } catch (e) {
    return {
      ok: false,
      message: `Could not parse YAML: ${e instanceof Error ? e.message : String(e)}`,
      extraction,
      errors,
      wasmUnavailable,
    };
  }

  return {
    ok: true,
    extraction,
    errors,
    wasmUnavailable,
    diff: diffSchemas(current, incoming),
    incomingSchema: incoming,
    yamlText,
  };
}

export function hardErrors(errors: ValidationError[]): ValidationError[] {
  return errors.filter((e) => !e.warning);
}
