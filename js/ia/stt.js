// =============================================================
// stt.js — OUVIR (voz → texto) na conversa, com provedores trocáveis:
//   'whisper-local' : Whisper small no aparelho (padrão no PC, se baixado)
//   'groq-whisper'  : Whisper large-v3 na Groq (alta precisão, idioma fixo: en)
//   'navegador'     : reconhecimento de voz do Chrome (reserva final)
// =============================================================

import * as chaves from './chaves.js';
import * as uso from './uso.js';
import { paraWav, TAXA_MODELO } from '../audio.js';

const ID_GROQ = 'groq:whisper-large-v3';
let preferido = 'auto';
export function preferir(id) { preferido = id || 'auto'; }

export const ehCelular = () => /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
const temNavegador = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);

// ---------- Whisper local (worker) --------------------------------
let worker = null, pronto = false, seq = 0;
const pendentes = new Map();
const MARCA_BAIXADO = 'ingles:whisper-baixado';

export const whisperLocalBaixado = () => { try { return localStorage.getItem(MARCA_BAIXADO) === '1'; } catch { return false; } };
export const whisperLocalPronto = () => pronto;

function enviar(msg, transferir = []) {
  const id = ++seq;
  return new Promise((ok, falha) => { pendentes.set(id, { ok, falha }); worker.postMessage({ ...msg, id }, transferir); });
}

/** Baixa (1ª vez) e carrega o Whisper local. */
export async function carregarWhisperLocal(aoProgredir) {
  if (pronto) return;
  if (!worker) {
    worker = new Worker(new URL('./whisper-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.tipo === 'progresso') return aoProgredir?.(data.p);
      const p = pendentes.get(data.id);
      if (!p) return;
      pendentes.delete(data.id);
      data.tipo === 'erro' ? p.falha(new Error(data.mensagem)) : p.ok(data);
    };
  }
  const r = await enviar({ tipo: 'carregar' });
  pronto = true;
  try { localStorage.setItem(MARCA_BAIXADO, '1'); } catch { /* ok */ }
  return r;
}

// ---------- Groq Whisper -------------------------------------------
// Sem idioma fixo: o Whisper detecta sozinho se você falou inglês ou português.
// A dica (prompt) avisa que a conversa mistura os dois idiomas.
async function groqWhisperUma(amostras, signal, idioma) {
  const form = new FormData();
  form.append('file', paraWav(amostras), 'fala.wav');
  form.append('model', 'whisper-large-v3');
  if (idioma) form.append('language', idioma);
  else form.append('prompt', 'English practice conversation. O aluno às vezes pergunta em português: como fala isso em inglês?');
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST', signal, headers: { Authorization: `Bearer ${chaves.obter('groq')}` }, body: form,
  });
  if (r.status === 429) { uso.bloquear(ID_GROQ, +r.headers.get('retry-after') || 120, 'limite atingido (429)'); throw new Error('limite'); }
  if (!r.ok) throw new Error(`Whisper Groq respondeu ${r.status}`);
  const d = await r.json();
  // A Groq cobra no mínimo 10 s de áudio por pedido.
  uso.registrar(ID_GROQ, { segundos: Math.max(10, amostras.length / TAXA_MODELO), restantes: +r.headers.get('x-ratelimit-remaining-requests') || null });
  const lang = /^(pt|portuguese)/i.test(d.language || '') ? 'pt' : /^(en|english)/i.test(d.language || '') ? 'en' : (d.language || '');
  return { texto: (d.text || '').trim(), lang };
}

async function groqWhisper(amostras, signal) {
  const r = await groqWhisperUma(amostras, signal);
  // Sotaque às vezes confunde a detecção (ex.: "espanhol"): refaz em inglês.
  if (r.lang !== 'en' && r.lang !== 'pt') return { ...(await groqWhisperUma(amostras, signal, 'en')), lang: 'en' };
  return r;
}

/** Ordem de tentativa conforme preferência e aparelho. */
export function cadeia() {
  const groqOk = chaves.temGroq() && uso.disponivel(ID_GROQ);
  const localOk = whisperLocalBaixado();
  let ordem;
  if (preferido === 'groq-whisper') ordem = ['groq-whisper', 'whisper-local'];
  else if (preferido === 'whisper-local') ordem = ['whisper-local', 'groq-whisper'];
  else if (preferido === 'navegador') ordem = [];
  // Groq primeiro: é o único que entende quando você fala em português
  // (o Whisper local é só de inglês). O local fica de reserva.
  else ordem = ['groq-whisper', 'whisper-local'];
  return ordem.filter((p) => (p === 'groq-whisper' ? groqOk : localOk));
}

/** true quando só resta o reconhecimento do navegador (modo diferente: ele mesmo escuta). */
export const usaNavegador = () => cadeia().length === 0 && temNavegador();

export const NOMES = { 'whisper-local': 'Whisper local', 'groq-whisper': 'Whisper (Groq)', navegador: 'Reconhecimento do navegador' };

/** Transcreve um trecho de fala (Float32 16 kHz). */
export async function transcrever(amostras, { signal, aoTrocar } = {}) {
  const erros = [];
  for (const p of cadeia()) {
    try {
      aoTrocar?.(p);
      if (p === 'groq-whisper') return { ...(await groqWhisper(amostras, signal)), provedor: p };
      if (!pronto) await carregarWhisperLocal();
      const r = await enviar({ tipo: 'transcrever', amostras: amostras.slice() });
      return { texto: r.texto, lang: 'en', provedor: p };
    } catch (e) {
      if (signal?.aborted) throw e;
      erros.push(`${NOMES[p]}: ${e.message}`);
    }
  }
  throw new Error(erros.length ? erros.join(' · ') : 'Nenhum transcritor disponível.');
}
