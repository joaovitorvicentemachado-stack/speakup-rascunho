// =============================================================
// whisper-worker.js — Whisper "small" (inglês) rodando no aparelho.
// Gratuito e offline depois do primeiro download (~250 MB).
// Usado para transcrever a CONVERSA (não para medir pronúncia: o
// Whisper corrige pelo contexto; pronúncia usa o modelo de fonemas).
// =============================================================

import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.2.0/dist/transformers.min.js';

env.allowLocalModels = false;
env.useBrowserCache = true;

const MODELO = 'onnx-community/whisper-small.en';
let asr = null;

self.onmessage = async ({ data }) => {
  const { tipo, id } = data;
  try {
    if (tipo === 'carregar') {
      if (env.backends?.onnx?.wasm) env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      const gpu = !!(self.navigator?.gpu && (await self.navigator.gpu.requestAdapter().catch(() => null)));
      asr = await pipeline('automatic-speech-recognition', MODELO, {
        device: gpu ? 'webgpu' : 'wasm',
        dtype: gpu ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8',
        progress_callback: (p) => self.postMessage({ tipo: 'progresso', p }),
      });
      self.postMessage({ tipo: 'pronto', id, dispositivo: gpu ? 'WebGPU' : 'WASM' });
    } else if (tipo === 'transcrever') {
      if (!asr) throw new Error('Whisper local não carregado.');
      const t0 = performance.now();
      const r = await asr(data.amostras);
      self.postMessage({ tipo: 'resultado', id, texto: (r.text || '').trim(), ms: performance.now() - t0 });
    }
  } catch (e) {
    self.postMessage({ tipo: 'erro', id, mensagem: e?.message || String(e) });
  }
};
