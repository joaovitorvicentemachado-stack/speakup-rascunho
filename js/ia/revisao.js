// =============================================================
// revisao.js — Etapa 5: revisão semanal com IA.
// Envia um RESUMO do seu histórico (números e erros, nada pessoal)
// e recebe: pontos fortes, 3 prioridades da semana e uma lição nova
// que entra direto na trilha (unidade "Revisão semanal (IA)").
// =============================================================

import * as prog from '../motor/progresso.js';
import * as llm from './llm.js';
import { lerJson } from './tutor.js';
import { vencidos } from '../motor/srs.js';
import { hoje, somarDias, diferencaDias } from '../motor/datas.js';
import * as perfil from '../pronuncia/perfil.js';
import { adicionarLicaoExtra } from '../ui/extras.js';

/** Monta o resumo do histórico que vai para a IA. */
export function montarResumo(indice) {
  const e = prog.obter();
  const dias7 = Array.from({ length: 7 }, (_, i) => somarDias(hoje(), -i));
  const est = Object.fromEntries(Object.entries(e.estatisticas).map(([k, v]) => {
    const t = v.acertos + v.erros;
    return [k, t ? `${Math.round((100 * v.erros) / t)}% de erro em ${t}` : 'sem dados'];
  }));
  const fracos = Object.values(e.srs).filter((c) => c.erros > 0).sort((a, b) => b.erros - a.erros).slice(0, 12)
    .map((c) => indice.get(c.id)?.en).filter(Boolean);
  const errosConversa = e.conversas.slice(-8).flatMap((s) => s.erros || []).slice(-12).map((x) => `"${x.errado}" → "${x.certo}"`);
  const sons = perfil.resumo().filter((x) => x.n).map((x) => `${x.som.nome}: ${Math.round(x.taxa * 100)}% (${x.n} tentativas)`);
  return {
    nivel: e.perfil.nivel || 'não avaliado',
    xp_total: e.xp,
    dias_estudados_ultimos_7: dias7.filter((d) => e.dias[d]?.xp).length,
    licoes_concluidas: Object.values(e.licoes).filter((l) => l.concluida).length,
    revisoes_pendentes: vencidos(e.srs).length,
    erros_por_habilidade: est,
    palavras_frases_mais_erradas: fracos,
    erros_recentes_nas_conversas: errosConversa,
    pronuncia_por_som: sons,
  };
}

export function revisaoPendente() {
  const r = prog.obter().revisoesSemanais.at(-1);
  return !r || diferencaDias(r.data.slice(0, 10), hoje()) >= 7;
}

export async function gerarRevisaoSemanal(indice) {
  const resumo = montarResumo(indice);
  const { texto } = await llm.conversar([
    { role: 'system', content: 'You are an expert English teacher for Brazilian adults. Answer ONLY with valid JSON. Write feedback in Brazilian Portuguese.' },
    { role: 'user', content: `Here is my weekly study summary (Brazilian adult learner, weakest skill: speaking):
${JSON.stringify(resumo, null, 1)}

Return JSON exactly in this shape:
{"pontos_fortes":["...","..."],
 "prioridades":["prioridade 1 concreta","prioridade 2","prioridade 3"],
 "licao":{"titulo":"título curto em português",
          "dica":"explicação curta em português do ponto principal",
          "palavras":[["english","português","emoji"]],
          "frases":[["English sentence.","Tradução em português."]]}}
Rules: exactly 3 prioridades based on the data. The lesson must target my biggest weaknesses, at my level, with 5 palavras and 6 frases (short, useful, natural). If data is scarce, base it on typical difficulties of Brazilian speakers.` },
  ], { json: true, maxTokens: 1400, temperatura: 0.4 });

  const r = lerJson(texto);
  const licao = r.licao || {};
  if (!Array.isArray(licao.frases) || licao.frases.length < 3) throw new Error('A IA não gerou uma lição válida. Tente de novo.');
  const licaoId = adicionarLicaoExtra('x-ia', {
    titulo: licao.titulo || `Semana de ${new Date().toLocaleDateString('pt-BR')}`,
    dica: licao.dica || '',
    palavras: (licao.palavras || []).slice(0, 6),
    frases: licao.frases.slice(0, 8),
  });
  const registro = {
    data: new Date().toISOString(),
    pontos_fortes: (r.pontos_fortes || []).slice(0, 4),
    prioridades: (r.prioridades || []).slice(0, 3),
    licaoId,
  };
  prog.alterar((e) => { e.revisoesSemanais = [...e.revisoesSemanais, registro].slice(-20); });
  return registro;
}
