// =============================================================
// fonemas-worker.js — roda o modelo de FONEMAS fora da tela principal.
// Motor: transformers.js + ONNX Runtime Web, 100% no aparelho, sem custo.
// Devolve os fonemas reconhecidos COM a confiança de cada um
// (probabilidade do modelo), usada pela regra de honestidade.
// Se a leitura detalhada falhar, cai para o modo simples (sem confiança).
// =============================================================

import { pipeline, AutoProcessor, AutoModelForCTC, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.2.0/dist/transformers.min.js';

env.allowLocalModels = false;
env.useBrowserCache = true;

let modo = null;               // 'detalhado' | 'simples'
let processador, modelo, simbolos, idPad, simples;

async function carregarVocab(id) {
  const r = await fetch(`https://huggingface.co/${id}/resolve/main/vocab.json`);
  const vocab = await r.json();
  simbolos = [];
  for (const [s, i] of Object.entries(vocab)) simbolos[i] = s;
  idPad = vocab['[PAD]'] ?? vocab['<pad>'] ?? 0;
}

/** Decodificação CTC gulosa com probabilidade por fonema. */
function decodificar(logits) {
  const [, T, V] = logits.dims;
  const d = logits.data;
  const saida = [];
  let anterior = -1;
  for (let t = 0; t < T; t++) {
    let max = -Infinity, arg = 0;
    for (let v = 0; v < V; v++) { const x = d[t * V + v]; if (x > max) { max = x; arg = v; } }
    let soma = 0;
    for (let v = 0; v < V; v++) soma += Math.exp(d[t * V + v] - max);
    const prob = 1 / soma;
    if (arg !== anterior && arg !== idPad) {
      const s = simbolos[arg] || '';
      if (s === '|' || s === ' ') saida.push({ f: ' ', p: prob });
      else if (s && !s.startsWith('[') && !s.startsWith('<')) saida.push({ f: s, p: prob });
    } else if (arg === anterior && saida.length && arg !== idPad) {
      saida[saida.length - 1].p = Math.max(saida[saida.length - 1].p, prob);
    }
    anterior = arg;
  }
  return saida;
}

self.onmessage = async ({ data }) => {
  const { tipo, id } = data;
  try {
    if (tipo === 'carregar') {
      const { modelo: idModelo, dispositivo, dtype } = data;
      const threads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      if (env.backends?.onnx?.wasm) env.backends.onnx.wasm.numThreads = threads;
      const t0 = performance.now();
      const progress_callback = (p) => self.postMessage({ tipo: 'progresso', p });
      try {
        await carregarVocab(idModelo);
        processador = await AutoProcessor.from_pretrained(idModelo);
        modelo = await AutoModelForCTC.from_pretrained(idModelo, { device: dispositivo, dtype, progress_callback });
        modo = 'detalhado';
      } catch (e) {
        simples = await pipeline('automatic-speech-recognition', idModelo, { device: dispositivo, dtype, progress_callback });
        modo = 'simples';
      }
      self.postMessage({ tipo: 'pronto', id, ms: performance.now() - t0, threads, modo });
    } else if (tipo === 'reconhecer') {
      const t0 = performance.now();
      if (modo === 'detalhado') {
        const entradas = await processador(data.amostras);
        const { logits } = await modelo(entradas);
        const fonemas = decodificar(logits);
        const ipa = fonemas.map((x) => x.f).join('').replace(/\s+/g, ' ').trim();
        self.postMessage({ tipo: 'resultado', id, ipa, fonemas: fonemas.filter((x) => x.f !== ' '), ms: performance.now() - t0 });
      } else if (modo === 'simples') {
        const { text } = await simples(data.amostras);
        self.postMessage({ tipo: 'resultado', id, ipa: (text || '').trim(), fonemas: null, ms: performance.now() - t0 });
      } else throw new Error('Modelo ainda não carregado.');
    }
  } catch (e) {
    self.postMessage({ tipo: 'erro', id, mensagem: e?.message || String(e) });
  }
};
