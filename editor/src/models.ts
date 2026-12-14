// The speech models Rubén can download, pinned to an exact revision (what we tested is what people get).
// Files are fetched from our own origin (/editar/modelos/…), which forwards to Hugging Face: the page itself can only
// talk to turuben.cl (CSP connect-src 'self'), and only GETs for model files ever go out.
export interface SpeechModel {
  key: "tiny" | "base" | "small";
  id: string;
  /** the exact revision served; the page asks for "main" and the server pins it (puerta/src/editar.js) */
  revision: string;
  /** what the owner downloads once, bytes (encoder + decoder q8 + tokenizer/config) */
  bytes: number;
  files: string[];
  label: string;
}

const COMMON = ["config.json", "generation_config.json", "preprocessor_config.json", "tokenizer.json", "tokenizer_config.json"];

export const MODELS: Record<SpeechModel["key"], SpeechModel> = {
  tiny: { key: "tiny", id: "onnx-community/whisper-tiny_timestamped", revision: "517244293732ee2d58139af5814231b7e6830a0d", bytes: 44e6, label: "rápido",
    files: [...COMMON, "onnx/encoder_model_quantized.onnx", "onnx/decoder_model_merged_quantized.onnx"] },
  base: { key: "base", id: "onnx-community/whisper-base_timestamped", revision: "608c49e61301901684bc36cac8f74b95ff6b5a8e", bytes: 80e6, label: "normal",
    files: [...COMMON, "onnx/encoder_model_quantized.onnx", "onnx/decoder_model_merged_quantized.onnx"] },
  small: { key: "small", id: "onnx-community/whisper-small_timestamped", revision: "65caa70f294b46e1c33ff820aae6b16d048ab818", bytes: 252e6, label: "más preciso",
    files: [...COMMON, "onnx/encoder_model_quantized.onnx", "onnx/decoder_model_merged_quantized.onnx"] },
};

export const DEFAULT_MODEL: SpeechModel["key"] = "base";

/** Transformers.js keeps downloaded files in this Cache Storage bucket. */
export const MODEL_CACHE = "transformers-cache";

export async function modelCached(m: SpeechModel, base: string): Promise<boolean> {
  try {
    const cache = await caches.open(MODEL_CACHE);
    const keys = (await cache.keys()).map((r) => r.url);
    return m.files.filter((f) => f.endsWith(".onnx")).every((f) => keys.some((k) => k.startsWith(base) && k.includes(m.id) && k.endsWith(f)));
  } catch {
    return false;
  }
}

export async function forgetModels(): Promise<void> {
  try { await caches.delete(MODEL_CACHE); } catch { /* nothing to forget */ }
}
