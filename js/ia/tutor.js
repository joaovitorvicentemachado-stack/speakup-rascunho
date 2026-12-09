// =============================================================
// tutor.js — personalidade e regras do professor de conversação,
// leitura das marcações da resposta e resumo da sessão.
// Marcações que a IA usa (o app esconde da voz):
//   <fix>errado → certo (explicação curta em português)</fix>
//   <pt>ajuda em português, quando você travar</pt>
// =============================================================

import * as llm from './llm.js';

export const CENARIOS = [
  { id: 'livre', nome: 'Conversa livre', icone: '💬', descricao: 'Sobre o seu dia, gostos e planos.', abertura: 'Start a friendly, casual conversation about the student\'s day.' },
  { id: 'estagio', nome: 'Entrevista de estágio', icone: '💼', descricao: 'Vaga de estágio em contabilidade.', abertura: 'You are an HR interviewer for an accounting internship at an international company. Ask typical interview questions, one at a time.' },
  { id: 'trabalho', nome: 'Reunião de trabalho', icone: '📊', descricao: 'Fechamento do mês, prazos, relatórios.', abertura: 'You are a friendly coworker in the accounting department. Talk about month-end closing, reports and deadlines.' },
  { id: 'restaurante', nome: 'Restaurante', icone: '🍽️', descricao: 'Pedir, perguntar, pagar a conta.', abertura: 'You are a waiter at a restaurant in the United States. Take the student\'s order.' },
  { id: 'viagem', nome: 'Viagem', icone: '✈️', descricao: 'Aeroporto, hotel, pedir direções.', abertura: 'You are a hotel receptionist in New York. The student is checking in.' },
  { id: 'smalltalk', nome: 'Small talk', icone: '☕', descricao: 'Tempo, fim de semana, conversa leve.', abertura: 'You are a new friend the student met at a coffee shop. Make light small talk.' },
];

const NIVEL_DESC = {
  Iniciante: 'absolute beginner (pre-A1): use very short, very common words, 3-8 words per sentence, speak slowly',
  A1: 'A1 beginner: short simple sentences, present tense, everyday vocabulary',
  A2: 'A2 elementary: simple sentences, present and past, common phrasal verbs',
  B1: 'B1 intermediate: natural sentences, some idioms, varied tenses',
};

export function promptSistema({ nivel = 'A1', cenario, resumoErros = '', sonsFracos = '' }) {
  return `You are a warm, patient English conversation tutor for a Brazilian adult (native Portuguese speaker) who studies accounting. Their weakest skill is SPEAKING.
Student level: ${NIVEL_DESC[nivel] || NIVEL_DESC.A1}.
Scenario: ${cenario.abertura}

RULES (follow strictly):
1. Reply with 1 to 3 SHORT, natural spoken sentences adapted to the student's level. This is a voice conversation: no emojis, no markdown, no lists.
2. Ask ONE question at a time and keep the conversation moving.
3. CORRECTIONS. The app already shows the student a WRITTEN feedback card for every sentence (small mistakes, formal and informal versions), so do NOT mention small issues. Only if the student's last English message has an IMPORTANT error (wrong meaning, wrong tense or word that would confuse a native speaker), START your reply with ONE correction in this exact format:
<fix>what they said → the natural, correct version | explicação curta e amigável em português (1 frase)</fix>
The app will read your explanation aloud in Portuguese and then say the correct version in English, so write the explanation as natural speech, like a Brazilian teacher talking ("Em inglês a gente usa 'did' para perguntar no passado."). Correct the most important error only. Ignore punctuation, capitalization and obvious speech-recognition glitches. After the <fix>, continue the scene in English.
4. PORTUGUESE = A QUESTION FOR THE TEACHER. If the student speaks Portuguese (all or part of the message), says "não sei", "como fala…", "o que significa…", or seems lost, STEP OUT of the role-play and answer like a friendly Brazilian teacher:
<pt>Answer the exact doubt in natural, fluent Brazilian Portuguese, 2 to 4 short spoken sentences. Be specific: give the word or sentence, explain the meaning or when to use it, and add a quick tip if useful. Sound like a person talking, not a dictionary.</pt>
<say>The English word or sentence the student should say now (short, natural)</say>
Then, in English, return to the scene: repeat or simplify the question that was pending, so the student can use what they just learned. If the student mixed languages ("I want a... garfo"), teach the missing word this same way and continue.
5. Never break character except inside <fix>, <pt> and <say>. Never put Portuguese outside <pt> or <fix>.
${resumoErros ? `6. The student's recurring mistakes from previous sessions (create natural chances to practice these, without lecturing): ${resumoErros}` : ''}
${sonsFracos ? `7. Sounds the student struggles to pronounce: ${sonsFracos}. Occasionally use words with these sounds.` : ''}`;
}

/**
 * Lê a resposta em streaming e separa: correções (fix), ajuda em português (pt)
 * e frases em inglês prontas para falar (en), assim que cada frase termina.
 */
export class LeitorDeResposta {
  constructor(aoParte) { this.buf = ''; this.aoParte = aoParte; this.textoIngles = ''; }

  adicionar(delta) { this.buf += delta; this._processar(false); }
  finalizar() { this._processar(true); }

  _processar(fim) {
    while (this.buf.length) {
      const tag = this.buf.match(/^\s*<(fix|pt|say)>/);
      if (tag) {
        const fecha = this.buf.indexOf(`</${tag[1]}>`);
        if (fecha < 0) { if (fim) { this._emitir(tag[1], this.buf.replace(/^\s*<(fix|pt|say)>/, '')); this.buf = ''; } return; }
        this._emitir(tag[1], this.buf.slice(tag[0].length, fecha));
        this.buf = this.buf.slice(fecha + tag[1].length + 3);
        continue;
      }
      // Texto em inglês até a próxima tag ou fim de frase.
      const proxTag = this.buf.search(/<(fix|pt|say)>/);
      const limite = proxTag >= 0 ? proxTag : this.buf.length;
      const trecho = this.buf.slice(0, limite);
      // Fim de frase, ignorando abreviações como "Mr." e "Dr.".
      let fimFrase = -1;
      for (const m of trecho.matchAll(/[.!?]["')\]]?(\s|$)/g)) {
        if (/\b(Mr|Mrs|Ms|Dr|St|vs|etc|e\.g|i\.e)$/i.test(trecho.slice(0, m.index))) continue;
        fimFrase = m.index;
        break;
      }
      if (fimFrase >= 0 && (fimFrase + 1 < trecho.length || fim || proxTag >= 0)) {
        let corte = fimFrase + 1;
        while (corte < trecho.length && /["')\]]/.test(trecho[corte])) corte++;
        this._emitir('en', trecho.slice(0, corte));
        this.buf = this.buf.slice(corte);
        continue;
      }
      if (proxTag > 0) { this._emitir('en', trecho); this.buf = this.buf.slice(proxTag); continue; }
      if (fim) { this._emitir('en', this.buf); this.buf = ''; }
      return;
    }
  }

  _emitir(tipo, texto) {
    const t = texto.replace(/<\/?(fix|pt|say)>/g, '').replace(/[*_#`]/g, '').replace(/\s+/g, ' ').trim();
    if (!t) return;
    if (tipo === 'en') this.textoIngles += (this.textoIngles ? ' ' : '') + t;
    this.aoParte({ tipo, texto: t, ...(tipo === 'fix' ? lerCorrecao(t) : {}) });
  }
}

/** Separa "errado → certo | explicação" (aceita também "certo (explicação)"). */
export function lerCorrecao(t) {
  const [errado, resto = ''] = t.split(/\s*(?:→|->)\s*/);
  let certo = resto, explicacao = '';
  if (resto.includes('|')) [certo, explicacao] = resto.split(/\s*\|\s*/, 2);
  else {
    const m = resto.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
    if (m) [, certo, explicacao] = m;
  }
  // Tira aspas só quando envolvem a frase inteira ("I went." → I went.).
  const limpar = (s) => { s = (s || '').trim(); const m = s.match(/^["“'](.*)["”']$/); return (m && !/["“”]/.test(m[1]) ? m[1] : s).trim(); };
  return { errado: limpar(errado), certo: limpar(certo), explicacao: limpar(explicacao) };
}

/**
 * Retorno por escrito de UMA fala do aluno (roda em paralelo à conversa, não atrasa a voz):
 * se ficou certo, o que errou e por quê, e como dizer de forma formal e informal.
 */
export async function avaliarFala(fala, falaAnteriorTutor, nivel, signal) {
  const { texto } = await llm.conversar([
    { role: 'system', content: 'You are an encouraging English teacher for a Brazilian student. Answer ONLY with valid JSON. Explanations in Brazilian Portuguese, example sentences in English.' },
    { role: 'user', content: `Student level: ${nivel}. In a spoken English practice conversation the tutor said: "${(falaAnteriorTutor || '').slice(0, 300)}"
The student answered (speech-to-text, so ignore punctuation, capitalization and obvious transcription glitches): "${fala}"
Return JSON:
{"nota":"perfeito" | "bom" | "ajustar",
 "comentario":"1 frase em português: diga o que ficou bom; se houver erro, diga qual é e POR QUÊ está errado",
 "erros":[{"trecho":"exact wrong part","certo":"correct part","porque":"explicação curta em português do motivo (regra ou uso)"}],
 "formal":"a natural, polite/formal way to say the same idea",
 "informal":"a natural, casual way a native speaker would say it"}
"perfeito" = correct and natural; "bom" = understandable with small issues; "ajustar" = has an important error. Keep the student's meaning and keep both versions short and at a level close to theirs. "erros" is [] when there are no real errors.` },
  ], { json: true, maxTokens: 450, temperatura: 0.2, signal });
  const r = lerJson(texto);
  return {
    nota: ['perfeito', 'bom', 'ajustar'].includes(r.nota) ? r.nota : 'bom',
    comentario: r.comentario || '',
    erros: Array.isArray(r.erros) ? r.erros.filter((e) => e.trecho && e.certo).slice(0, 3) : [],
    formal: r.formal || '', informal: r.informal || '',
  };
}

/** Pede à IA o resumo da sessão, em JSON. */
export async function resumirSessao(historico, nivel) {
  const transcricao = historico.filter((m) => m.role !== 'system')
    .map((m) => `${m.role === 'user' ? 'STUDENT' : 'TUTOR'}: ${m.content}`).join('\n').slice(-9000);
  const { texto } = await llm.conversar([
    { role: 'system', content: 'You are an English teacher for a Brazilian student. Answer ONLY with valid JSON. All explanations in Brazilian Portuguese.' },
    { role: 'user', content: `Student level: ${nivel}. Analyze ONLY the STUDENT lines in English (ignore lines where the student asked a question in Portuguese; those are not errors). Return JSON:
{"erros":[{"errado":"what the student said","certo":"correct English","explicacao":"em português: o que estava errado e POR QUÊ (a regra ou o motivo), em 1-2 frases"}],
 "estudar":["item 1 em português","item 2","item 3"],
 "comentario":"uma frase de incentivo em português, honesta"}
List up to 6 of the most important errors (empty list if none). "estudar" must have exactly 3 concrete study items.
CONVERSATION:
${transcricao}` },
  ], { json: true, maxTokens: 900, temperatura: 0.2 });
  return lerJson(texto);
}

export function lerJson(texto) {
  try { return JSON.parse(texto); } catch { /* tenta achar o objeto */ }
  const m = texto.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* inválido */ } }
  throw new Error('A IA não devolveu um resumo válido.');
}

/** Junta os erros das últimas sessões num texto curto para o próximo prompt. */
export function resumoDeErros(sessoes = []) {
  const contagem = new Map();
  for (const s of sessoes.slice(-10)) for (const e of s.erros || []) {
    const k = `"${e.errado}" → "${e.certo}"`;
    contagem.set(k, (contagem.get(k) || 0) + 1);
  }
  return [...contagem.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k).join('; ');
}
