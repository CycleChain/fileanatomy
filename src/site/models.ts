// Chat models an expert can pick for the AI dock, from WebLLM's own list (build time only).
import { prebuiltAppConfig } from '@mlc-ai/web-llm';

/** The default: small, multilingual, good enough Turkish and English. Keep in step with ask.ts. */
export const DEFAULT_MODEL = 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC';

export interface ModelChoice {
  id: string;
  /** Display name and quantisation, e.g. "Qwen2.5-1.5B-Instruct" and "q4f16_1". */
  name: string;
  quant: string;
  /** GPU memory the model needs, in GB. */
  gb: number;
  low: boolean;
  /** The model's page on Hugging Face. */
  card: string;
}

/** Instruction-tuned text models with room for our prompt and a few follow-ups, smallest first. */
/** mlc-ai repos without a README show an empty page on Hugging Face: these link the original model's card instead.
 *  shortcut: list checked by hand on 2026-12-11; recheck when @mlc-ai/web-llm is upgraded. */
const ORIGINAL: Record<string, string> = {
  'gemma3-1b-it': 'https://huggingface.co/google/gemma-3-1b-it',
  'OLMo-2-0425-1B-Instruct': 'https://huggingface.co/allenai/OLMo-2-0425-1B-Instruct',
  'OLMo-2-1124-7B-Instruct': 'https://huggingface.co/allenai/OLMo-2-1124-7B-Instruct',
  'Ministral-3-3B-Instruct-2512-BF16': 'https://huggingface.co/mistralai/Ministral-3-3B-Instruct-2512-BF16',
  'Phi-4-mini-instruct': 'https://huggingface.co/microsoft/Phi-4-mini-instruct',
};

export const MODELS: ModelChoice[] = prebuiltAppConfig.model_list
  .filter((m) => m.model_type === undefined && /instruct|chat|-it-|hermes/i.test(m.model_id) && (m.overrides?.context_window_size ?? 4096) >= 2048)
  .map((m) => {
    const [, name = m.model_id, quant = ''] = /^(.*?)-(q\d\w*?)(?:-MLC)?(?:-\w+)?$/.exec(m.model_id) ?? [];
    return { id: m.model_id, name, quant, gb: Math.round((m.vram_required_MB ?? 0) / 102.4) / 10, low: !!m.low_resource_required, card: ORIGINAL[name] ?? m.model };
  })
  .filter((m) => m.gb > 0)
  .sort((a, b) => a.gb - b.gb || a.id.localeCompare(b.id));
