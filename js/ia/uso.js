// =============================================================
// uso.js — contador de uso diário dos planos GRATUITOS.
// Avisa perto do limite (80%) e marca o provedor como "esgotado"
// a 95% ou quando a API responde 429, para o app trocar sozinho
// para a reserva. Os limites vêm da documentação da Groq (out/2026);
// os marcados "estimado" não estavam na página e usam valores típicos.
// =============================================================

import { hoje } from '../motor/datas.js';

export const LIMITES = {
  'groq:llama-3.3-70b-versatile': { nome: 'Llama 3.3 70B (Groq)', req: 1000, tok: 100000, estimado: true },
  'groq:openai/gpt-oss-120b': { nome: 'GPT-OSS 120B (Groq)', req: 1000, tok: 200000 },
  'groq:llama-3.1-8b-instant': { nome: 'Llama 3.1 8B (Groq)', req: 14400, tok: 500000, estimado: true },
  'groq:whisper-large-v3': { nome: 'Whisper large-v3 (Groq)', req: 2000, seg: 28800 },
  'groq:canopylabs/orpheus-v1-english': { nome: 'Orpheus TTS (Groq)', req: 100, tok: 3600 },
  'gemini:gemini-flash-latest': { nome: 'Gemini Flash', req: 200, estimado: true },
  'gemini:tts': { nome: 'Voz em português (Gemini)', req: 100, estimado: true },
};

const CHAVE = 'ingles:uso';
const avisados = new Set();
let aoAvisar = () => {};
/** A interface registra aqui como mostrar avisos. */
export function definirAviso(fn) { aoAvisar = fn; }

function ler() {
  let u;
  try { u = JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch { u = null; }
  if (!u || u.data !== hoje()) u = { data: hoje(), por: {}, bloqueios: {} };
  return u;
}
function gravar(u) { try { localStorage.setItem(CHAVE, JSON.stringify(u)); } catch { /* sem armazenamento */ } }

export function obterHoje() { return ler(); }

/** Fração usada (0 a 1) do recurso mais gasto. */
export function fracao(id) {
  const lim = LIMITES[id];
  const p = ler().por[id];
  if (!lim || !p) return 0;
  return Math.max(lim.req ? p.req / lim.req : 0, lim.tok ? p.tok / lim.tok : 0, lim.seg ? p.seg / lim.seg : 0);
}

export function registrar(id, { tokens = 0, segundos = 0, restantes = null } = {}) {
  const u = ler();
  const p = u.por[id] || { req: 0, tok: 0, seg: 0 };
  p.req += 1; p.tok += tokens; p.seg += segundos;
  if (restantes != null) p.restantesApi = restantes;
  u.por[id] = p;
  gravar(u);
  const f = fracao(id);
  if (f >= 0.8 && !avisados.has(id)) {
    avisados.add(id);
    aoAvisar(`${LIMITES[id]?.nome || id}: ${Math.round(f * 100)}% do limite gratuito de hoje. Perto do fim o app troca sozinho para a reserva.`);
  }
}

/** Bloqueia um provedor por um tempo (ex.: resposta 429). */
export function bloquear(id, segundos = 60, motivo = '') {
  const u = ler();
  u.bloqueios[id] = { ate: Date.now() + segundos * 1000, motivo };
  gravar(u);
}

export function disponivel(id) {
  const u = ler();
  const b = u.bloqueios[id];
  if (b && Date.now() < b.ate) return false;
  return fracao(id) < 0.95;
}

export function motivoBloqueio(id) {
  const b = ler().bloqueios[id];
  if (b && Date.now() < b.ate) return b.motivo || 'pausado';
  if (fracao(id) >= 0.95) return 'limite diário quase no fim';
  return '';
}
