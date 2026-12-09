// =============================================================
// llm.js — o "cérebro" do tutor, com provedores em cadeia:
//   1) Groq Llama 3.3 70B  2) Groq GPT-OSS 120B  3) Groq Llama 3.1 8B
//   4) Gemini Flash (se houver chave)  5) LM Studio local (se configurado)
// Se um falhar (limite, erro, sem internet), tenta o próximo.
// Respostas chegam em "streaming" (pedaço por pedaço) para o app
// começar a falar antes de a IA terminar de escrever.
// =============================================================

import * as chaves from './chaves.js';
import * as uso from './uso.js';

export const PROVEDORES = [
  { id: 'groq:llama-3.3-70b-versatile', nome: 'Llama 3.3 70B', tipo: 'groq', modelo: 'llama-3.3-70b-versatile' },
  { id: 'groq:openai/gpt-oss-120b', nome: 'GPT-OSS 120B', tipo: 'groq', modelo: 'openai/gpt-oss-120b' },
  { id: 'groq:llama-3.1-8b-instant', nome: 'Llama 3.1 8B', tipo: 'groq', modelo: 'llama-3.1-8b-instant' },
  { id: 'gemini:gemini-flash-latest', nome: 'Gemini Flash', tipo: 'gemini', modelo: 'gemini-flash-latest' },
  { id: 'local:lmstudio', nome: 'LM Studio (PC)', tipo: 'local' },
];

let preferido = 'auto';
export function preferir(id) { preferido = id || 'auto'; }

function configurado(p) {
  if (p.tipo === 'groq') return chaves.temGroq();
  if (p.tipo === 'gemini') return !!chaves.obter('gemini');
  if (p.tipo === 'local') return !!chaves.obter('lmstudio');
  return false;
}

/** Ordem de tentativa respeitando a preferência do usuário. */
export function cadeia() {
  const lista = PROVEDORES.filter(configurado);
  if (preferido !== 'auto') {
    const i = lista.findIndex((p) => p.id === preferido);
    if (i > 0) lista.unshift(lista.splice(i, 1)[0]);
  }
  return lista;
}

export const algumDisponivel = () => cadeia().some((p) => uso.disponivel(p.id));

// ---------- leitura de "server-sent events" ------------------------
async function* eventosSSE(resp, signal) {
  const leitor = resp.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  while (true) {
    if (signal?.aborted) { leitor.cancel().catch(() => {}); return; }
    const { value, done } = await leitor.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const linha = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (linha.startsWith('data:')) {
        const dado = linha.slice(5).trim();
        if (dado === '[DONE]') return;
        try { yield JSON.parse(dado); } catch { /* linha incompleta */ }
      }
    }
  }
}

class ErroProvedor extends Error {
  constructor(msg, { status = 0, retry = 0 } = {}) { super(msg); this.status = status; this.retry = retry; }
}

async function verificar(resp) {
  if (resp.ok) return;
  let detalhe = '';
  try { detalhe = (await resp.json())?.error?.message || ''; } catch { /* corpo vazio */ }
  throw new ErroProvedor(detalhe || `HTTP ${resp.status}`, { status: resp.status, retry: +resp.headers.get('retry-after') || 0 });
}

// ---------- chamadas por tipo de provedor -----------------------------
async function groqOuLocal(p, mensagens, { aoTexto, signal, json, maxTokens, temperatura }) {
  const local = p.tipo === 'local';
  const url = local ? chaves.obter('lmstudio').replace(/\/$/, '') + '/v1/chat/completions' : 'https://api.groq.com/openai/v1/chat/completions';
  const corpo = { model: local ? 'local-model' : p.modelo, messages: mensagens, temperature: temperatura, max_tokens: maxTokens, stream: !json };
  if (json) corpo.response_format = { type: 'json_object' };
  const resp = await fetch(url, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', ...(local ? {} : { Authorization: `Bearer ${chaves.obter('groq')}` }) },
    body: JSON.stringify(corpo),
  });
  await verificar(resp);
  const restantes = +resp.headers.get('x-ratelimit-remaining-requests') || null;
  if (json) {
    const d = await resp.json();
    uso.registrar(p.id, { tokens: d.usage?.total_tokens || 0, restantes });
    return d.choices?.[0]?.message?.content || '';
  }
  let texto = '', tokens = 0;
  for await (const ev of eventosSSE(resp, signal)) {
    const delta = ev.choices?.[0]?.delta?.content || '';
    if (delta) { texto += delta; aoTexto?.(delta); }
    tokens = ev.x_groq?.usage?.total_tokens || ev.usage?.total_tokens || tokens;
  }
  uso.registrar(p.id, { tokens: tokens || Math.round(texto.length / 3), restantes });
  return texto;
}

async function gemini(p, mensagens, { aoTexto, signal, json, maxTokens, temperatura }) {
  const sistema = mensagens.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const conteudos = mensagens.filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const base = `https://generativelanguage.googleapis.com/v1beta/models/${p.modelo}`;
  const resp = await fetch(json ? `${base}:generateContent` : `${base}:streamGenerateContent?alt=sse`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chaves.obter('gemini') },
    body: JSON.stringify({
      systemInstruction: sistema ? { parts: [{ text: sistema }] } : undefined,
      contents: conteudos,
      generationConfig: { maxOutputTokens: maxTokens, temperature: temperatura, ...(json ? { responseMimeType: 'application/json' } : {}) },
    }),
  });
  await verificar(resp);
  const pegarTexto = (d) => (d.candidates?.[0]?.content?.parts || []).map((x) => x.text || '').join('');
  if (json) {
    const d = await resp.json();
    uso.registrar(p.id, { tokens: d.usageMetadata?.totalTokenCount || 0 });
    return pegarTexto(d);
  }
  let texto = '', tokens = 0;
  for await (const ev of eventosSSE(resp, signal)) {
    const delta = pegarTexto(ev);
    if (delta) { texto += delta; aoTexto?.(delta); }
    tokens = ev.usageMetadata?.totalTokenCount || tokens;
  }
  uso.registrar(p.id, { tokens });
  return texto;
}

/**
 * Envia a conversa e devolve a resposta, tentando os provedores em ordem.
 * @param mensagens [{role:'system'|'user'|'assistant', content}]
 * @param opcoes { aoTexto(delta), aoTrocar(provedor), signal, json, maxTokens, temperatura }
 * @returns {Promise<{texto, provedor}>}
 */
export async function conversar(mensagens, opcoes = {}) {
  const op = { maxTokens: 300, temperatura: 0.7, ...opcoes };
  const erros = [];
  for (const p of cadeia()) {
    if (!uso.disponivel(p.id)) { erros.push(`${p.nome}: ${uso.motivoBloqueio(p.id)}`); continue; }
    let recebeuAlgo = false;
    const aoTexto = op.aoTexto ? (d) => { recebeuAlgo = true; op.aoTexto(d); } : null;
    try {
      op.aoTrocar?.(p);
      const fn = p.tipo === 'gemini' ? gemini : groqOuLocal;
      const texto = await fn(p, mensagens, { ...op, aoTexto });
      return { texto, provedor: p };
    } catch (e) {
      if (op.signal?.aborted) throw e;
      if (e.status === 429) uso.bloquear(p.id, e.retry || 120, 'limite atingido (429)');
      else if (e.status === 401 || e.status === 403) uso.bloquear(p.id, 3600, 'chave inválida ou sem permissão');
      else if (e.status >= 500 || !e.status) uso.bloquear(p.id, 30, 'serviço instável');
      erros.push(`${p.nome}: ${e.message}`);
      // Se já tinha começado a responder, não troca no meio (evita resposta duplicada).
      if (recebeuAlgo) throw new Error(`A resposta foi interrompida (${e.message}).`);
    }
  }
  throw new Error(erros.length ? `Nenhuma IA disponível agora. ${erros.join(' · ')}` : 'Nenhuma IA configurada. Cole sua chave da Groq em Ajustes.');
}

/** Testa a chave da Groq sem gastar quase nada (lista de modelos). */
export async function testarGroq() {
  const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${chaves.obter('groq')}` } });
  if (r.status === 401) throw new Error('Chave recusada pela Groq (401). Confira se copiou inteira.');
  if (!r.ok) throw new Error(`Groq respondeu ${r.status}.`);
  const d = await r.json();
  return (d.data || []).map((m) => m.id);
}
