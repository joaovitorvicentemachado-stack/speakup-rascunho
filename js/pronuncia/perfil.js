// =============================================================
// perfil.js — perfil de pronúncia: taxa de acerto por som ao longo
// do tempo e prioridade dos sons mais fracos.
// REGRA DE HONESTIDADE: um erro só é "confirmado" quando se repete
// (2 das últimas 3 tentativas do mesmo item) com confiança razoável.
// Um erro isolado aparece como "possível", e não pesa no perfil.
// =============================================================

import * as prog from '../motor/progresso.js';
import { hoje, somarDias } from '../motor/datas.js';
import { SONS } from './sons.js';

const CONF_MIN = 0.55;          // abaixo disso o modelo não tem certeza do que ouviu
const MAX_HIST = 300;

const p = () => prog.obter().pronuncia;

/** Quais sons de treino aparecem nos fonemas esperados (para contar acertos). */
function sonsPresentes(esperado) {
  const fonemas = new Set(esperado.flatMap((w) => w.fonemas));
  const ids = [];
  for (const s of SONS) {
    if (s.id === 'final') { if (esperado.some((w) => !/[aeiouy]$/.test(w.palavra) && !w.palavra.endsWith('ed'))) ids.push(s.id); continue; }
    if (s.id === 'ed') { if (esperado.some((w) => /ed$/.test(w.palavra))) ids.push(s.id); continue; }
    if (s.fonemas.some((f) => fonemas.has(f))) ids.push(s.id);
  }
  return ids;
}

/**
 * Registra uma tentativa e decide quais problemas estão confirmados.
 * @returns {{confirmados: Set<string>, possiveis: Set<string>}} ids de sons
 */
export function registrarTentativa(texto, esperado, avaliacao) {
  const chave = texto.toLowerCase();
  const confiaveis = avaliacao.problemas.filter((x) => x.som && (x.confianca == null || x.confianca >= CONF_MIN));
  const tipos = [...new Set(confiaveis.map((x) => x.som))];
  const resultado = { confirmados: new Set(), possiveis: new Set() };

  prog.alterar((e) => {
    const pr = e.pronuncia;
    const hist = (pr.itens[chave] = [...(pr.itens[chave] || []), { d: hoje(), nota: avaliacao.nota, tipos }].slice(-5));
    const ultimas = hist.slice(-3);
    for (const t of tipos) {
      const vezes = ultimas.filter((h) => h.tipos.includes(t)).length;
      (vezes >= 2 ? resultado.confirmados : resultado.possiveis).add(t);
    }
    // Perfil por som: conta acerto quando o som estava presente e não houve erro confirmado.
    for (const id of sonsPresentes(esperado)) {
      const lista = (pr.sons[id] = pr.sons[id] || []);
      lista.push({ d: hoje(), ok: !resultado.confirmados.has(id) });
      if (lista.length > MAX_HIST) lista.splice(0, lista.length - MAX_HIST);
    }
  });
  return resultado;
}

export function registrarPercepcao(somId, acertou) {
  prog.alterar((e) => {
    const x = (e.pronuncia.percepcao[somId] = e.pronuncia.percepcao[somId] || { acertos: 0, erros: 0, hist: [] });
    acertou ? x.acertos++ : x.erros++;
    x.hist = [...(x.hist || []), { d: hoje(), ok: acertou }].slice(-100);
  });
}

/** Taxa de acerto de um som num período (dias para trás a partir de hoje). */
export function taxa(somId, { de = 13, ate = 0 } = {}) {
  const lista = p().sons[somId] || [];
  const ini = somarDias(hoje(), -de), fim = somarDias(hoje(), -ate);
  const janela = lista.filter((x) => x.d >= ini && x.d <= fim);
  if (!janela.length) return { taxa: null, n: 0 };
  return { taxa: janela.filter((x) => x.ok).length / janela.length, n: janela.length };
}

/** Resumo por som: taxa recente (14 dias), anterior (14 dias antes) e tendência. */
export function resumo() {
  return SONS.map((s) => {
    const agora = taxa(s.id, { de: 13, ate: 0 });
    const antes = taxa(s.id, { de: 27, ate: 14 });
    const perc = p().percepcao[s.id];
    return {
      som: s, ...agora,
      tendencia: agora.taxa != null && antes.taxa != null ? agora.taxa - antes.taxa : null,
      percepcao: perc && perc.acertos + perc.erros ? perc.acertos / (perc.acertos + perc.erros) : null,
    };
  });
}

/** Sons em ordem de prioridade: mais fracos primeiro; nunca treinados ficam no meio. */
export function prioridades() {
  return resumo().sort((a, b) => {
    const va = a.n >= 3 ? a.taxa : 0.75;
    const vb = b.n >= 3 ? b.taxa : 0.75;
    return va - vb;
  });
}

export const somMaisFraco = () => prioridades()[0]?.som;

/** Texto curto para o tutor de conversa focar nos sons difíceis. */
export function sonsFracosTexto() {
  return prioridades().filter((x) => x.n >= 3 && x.taxa < 0.7).slice(0, 3).map((x) => `${x.som.nome} (${x.som.exemplo})`).join('; ');
}
