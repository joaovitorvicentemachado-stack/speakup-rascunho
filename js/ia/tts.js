// =============================================================
// tts.js — FALAR (texto → voz) na conversa, frase a frase.
// Provedores em cadeia:
//   'orpheus'   : Orpheus na Groq (voz natural; grátis até ~100 pedidos/dia)
//   'kokoro'    : Kokoro rodando no aparelho (opcional, ~90 MB)
//   'navegador' : voz do sistema (sempre funciona, inclusive offline)
// A fila gera o áudio da próxima frase enquanto a atual toca, para
// a resposta começar rápido. parar() interrompe tudo na hora.
// =============================================================

import * as chaves from './chaves.js';
import * as uso from './uso.js';
import * as vozNav from '../motor/voz.js';

const ID_ORPHEUS = 'groq:canopylabs/orpheus-v1-english';
export const VOZES_ORPHEUS = ['hannah', 'troy', 'austin'];

let config = { preferido: 'auto', vozOrpheus: 'hannah', kokoroAtivo: false };
export function configurar(c) { config = { ...config, ...c }; }

// ---------- Kokoro (opcional, carregado só se ativado) ---------------
let kokoro = null, kokoroCarregando = null;
export const kokoroPronto = () => !!kokoro;
export async function carregarKokoro(aoProgredir) {
  if (kokoro) return kokoro;
  if (!kokoroCarregando) {
    kokoroCarregando = (async () => {
      const { KokoroTTS } = await import('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm');
      kokoro = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
        dtype: 'q8', device: 'wasm', progress_callback: aoProgredir,
      });
      return kokoro;
    })().catch((e) => { kokoroCarregando = null; throw e; });
  }
  return kokoroCarregando;
}

// ---------- geração de áudio por provedor ------------------------------
async function orpheus(texto, signal) {
  const r = await fetch('https://api.groq.com/openai/v1/audio/speech', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chaves.obter('groq')}` },
    body: JSON.stringify({ model: 'canopylabs/orpheus-v1-english', input: texto.slice(0, 200), voice: config.vozOrpheus, response_format: 'wav' }),
  });
  if (!r.ok) {
    let msg = '';
    try { msg = (await r.json())?.error?.message || ''; } catch { /* sem corpo */ }
    if (r.status === 429) uso.bloquear(ID_ORPHEUS, +r.headers.get('retry-after') || 3600, 'limite atingido');
    else if (/terms/i.test(msg)) uso.bloquear(ID_ORPHEUS, 6 * 3600, 'aceite os termos do Orpheus no console da Groq');
    else uso.bloquear(ID_ORPHEUS, 300, `erro ${r.status}`);
    throw new Error(msg || `Orpheus ${r.status}`);
  }
  uso.registrar(ID_ORPHEUS, { tokens: texto.length, restantes: +r.headers.get('x-ratelimit-remaining-requests') || null });
  return { tipo: 'blob', blob: await r.blob() };
}

// ---------- Português com voz natural: Gemini TTS (grátis com a chave do AI Studio) ----
const ID_GEMINI_TTS = 'gemini:tts';
const MODELOS_GEMINI_TTS = ['gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];
let modeloGeminiOk = null;

/** PCM 16 bits mono → WAV tocável. */
function pcmParaWav(bytes, taxa = 24000) {
  const cab = new DataView(new ArrayBuffer(44));
  const txt = (o, s) => [...s].forEach((c, i) => cab.setUint8(o + i, c.charCodeAt(0)));
  txt(0, 'RIFF'); cab.setUint32(4, 36 + bytes.length, true); txt(8, 'WAVE');
  txt(12, 'fmt '); cab.setUint32(16, 16, true); cab.setUint16(20, 1, true); cab.setUint16(22, 1, true);
  cab.setUint32(24, taxa, true); cab.setUint32(28, taxa * 2, true); cab.setUint16(32, 2, true); cab.setUint16(34, 16, true);
  txt(36, 'data'); cab.setUint32(40, bytes.length, true);
  return new Blob([cab.buffer, bytes], { type: 'audio/wav' });
}

async function geminiTts(texto, signal) {
  const modelos = modeloGeminiOk ? [modeloGeminiOk] : MODELOS_GEMINI_TTS;
  let ultimoErro = null;
  for (const modelo of modelos) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chaves.obter('gemini') },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `Say in a warm, natural, conversational Brazilian Portuguese voice, like a friendly teacher: ${texto}` }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: config.vozPt || 'Kore' } } } },
      }),
    });
    if (r.status === 404 || r.status === 400) { ultimoErro = new Error(`Gemini TTS ${r.status}`); continue; }
    if (!r.ok) {
      uso.bloquear(ID_GEMINI_TTS, r.status === 429 ? (+r.headers.get('retry-after') || 1800) : 300, r.status === 429 ? 'limite atingido' : `erro ${r.status}`);
      throw new Error(`Gemini TTS ${r.status}`);
    }
    const d = await r.json();
    const parte = (d.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data);
    if (!parte) { ultimoErro = new Error('Gemini TTS sem áudio'); continue; }
    modeloGeminiOk = modelo;
    const taxa = +(parte.inlineData.mimeType.match(/rate=(\d+)/)?.[1] || 24000);
    const bin = atob(parte.inlineData.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    uso.registrar(ID_GEMINI_TTS, { tokens: texto.length });
    return { tipo: 'blob', blob: pcmParaWav(bytes, taxa) };
  }
  uso.bloquear(ID_GEMINI_TTS, 6 * 3600, 'modelo de voz indisponível');
  throw ultimoErro || new Error('Gemini TTS indisponível');
}

/** Melhor voz pt-BR do sistema: "Natural/Online" (Edge) > Google > o resto. */
export function melhorVozPt() {
  const vozes = (window.speechSynthesis?.getVoices() || []).filter((v) => /^pt[-_]BR/i.test(v.lang));
  const nota = (v) => (/natural|neural/i.test(v.name) ? 4 : 0) + (/online/i.test(v.name) ? 2 : 0) + (/google/i.test(v.name) ? 3 : 0)
    + (/francisca|thalita|antonio/i.test(v.name) ? 1 : 0) - (/maria|daniel/i.test(v.name) ? 2 : 0);
  return vozes.sort((a, b) => nota(b) - nota(a))[0] || null;
}
export const temVozPtNatural = () => (chaves.obter('gemini') && uso.disponivel(ID_GEMINI_TTS)) || /natural|google|online/i.test(melhorVozPt()?.name || '');

async function kokoroGerar(texto) {
  const k = await carregarKokoro();
  const audio = await k.generate(texto, { voice: 'af_heart' });
  return { tipo: 'blob', blob: audio.toBlob() };
}

function cadeia() {
  const orpheusOk = chaves.temGroq() && uso.disponivel(ID_ORPHEUS);
  const kokoroOk = config.kokoroAtivo;
  const base = [orpheusOk && 'orpheus', kokoroOk && 'kokoro', 'navegador'].filter(Boolean);
  if (config.preferido !== 'auto' && base.includes(config.preferido)) {
    return [config.preferido, ...base.filter((p) => p !== config.preferido)];
  }
  return base;
}

export const NOMES = { orpheus: 'Orpheus (Groq)', kokoro: 'Kokoro (no aparelho)', navegador: 'Voz do sistema', 'gemini-pt': 'Gemini (português)', 'navegador-pt': 'Voz do sistema (português)' };

/** Divide textos longos (Orpheus aceita até 200 caracteres). */
function partir(texto) {
  if (texto.length <= 190) return [texto];
  const partes = [];
  let resto = texto;
  while (resto.length > 190) {
    let i = resto.lastIndexOf(',', 190);
    if (i < 60) i = resto.lastIndexOf(' ', 190);
    partes.push(resto.slice(0, i + 1).trim());
    resto = resto.slice(i + 1);
  }
  if (resto.trim()) partes.push(resto.trim());
  return partes;
}

// ---------- fila de fala -------------------------------------------
export class FilaDeFala {
  constructor({ aoComecar, aoTerminarTudo, aoProvedor } = {}) {
    this.itens = [];          // { texto, lang, promessa }
    this.tocando = false;
    this.controle = new AbortController();
    this.audio = null;
    this.cb = { aoComecar, aoTerminarTudo, aoProvedor };
  }

  /** Adiciona uma frase. lang 'pt' sempre usa a voz do sistema em português. */
  falar(texto, lang = 'en') {
    for (const parte of (lang === 'en' ? partir(texto) : [texto])) {
      const item = { texto: parte, lang };
      item.promessa = this._gerar(item); // começa a gerar já (pré-busca)
      this.itens.push(item);
    }
    if (!this.tocando) this._tocar();
  }

  async _gerar(item) {
    if (item.lang !== 'en') {
      if (chaves.obter('gemini') && uso.disponivel(ID_GEMINI_TTS)) {
        try { return { ...(await geminiTts(item.texto, this.controle.signal)), provedor: 'gemini-pt' }; }
        catch { if (this.controle.signal.aborted) return { tipo: 'cancelado' }; }
      }
      return { tipo: 'navegador', provedor: 'navegador-pt' };
    }
    for (const p of cadeia()) {
      if (p === 'navegador') return { tipo: 'navegador', provedor: p };
      try {
        const r = p === 'orpheus' ? await orpheus(item.texto, this.controle.signal) : await kokoroGerar(item.texto);
        return { ...r, provedor: p };
      } catch (e) {
        if (this.controle.signal.aborted) return { tipo: 'cancelado' };
      }
    }
    return { tipo: 'navegador', provedor: 'navegador' };
  }

  async _tocar() {
    this.tocando = true;
    const geracao = this.geracao = (this.geracao || 0) + 1;
    const vivo = () => geracao === this.geracao;
    while (this.itens.length && vivo()) {
      const item = this.itens[0];
      const r = await item.promessa;
      if (!vivo() || r.tipo === 'cancelado') return;
      this.cb.aoProvedor?.(r.provedor);
      this.cb.aoComecar?.(item);
      if (r.tipo === 'blob') await this._tocarBlob(r.blob);
      else await this._falarNavegador(item.texto, item.lang);
      if (!vivo()) return;
      this.itens.shift();
    }
    if (!vivo()) return;
    this.tocando = false;
    this.cb.aoTerminarTudo?.();
  }

  _tocarBlob(blob) {
    return new Promise((ok) => {
      const url = URL.createObjectURL(blob);
      this.audio = new Audio(url);
      this.audio.onended = this.audio.onerror = () => { URL.revokeObjectURL(url); ok(); };
      this.audio.play().catch(() => ok());
    });
  }

  _falarNavegador(texto, lang) {
    if (lang === 'pt') {
      return new Promise((ok) => {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(texto);
        u.lang = 'pt-BR';
        u.rate = 1.05;
        const v = melhorVozPt();
        if (v) u.voice = v;
        u.onend = u.onerror = () => ok();
        speechSynthesis.speak(u);
        setTimeout(ok, 2000 + texto.length * 110);
      });
    }
    return vozNav.falar(texto);
  }

  get ativo() { return this.tocando || this.itens.length > 0; }

  /** Interrompe a fala imediatamente (ex.: o aluno começou a falar). */
  parar() {
    this.geracao = (this.geracao || 0) + 1; // invalida o laço de reprodução em andamento
    this.controle.abort();
    this.controle = new AbortController();
    this.itens = [];
    if (this.audio) { this.audio.pause(); this.audio = null; }
    vozNav.parar();
    this.tocando = false;
  }
}
