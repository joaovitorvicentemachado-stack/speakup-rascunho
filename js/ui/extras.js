// =============================================================
// extras.js — unidades extras criadas a partir do SEU uso:
//   x-corr : correções das conversas
//   x-ia   : lições da revisão semanal com IA
// Ficam no progresso deste aparelho (entram no exportar/importar).
// =============================================================

import * as prog from '../motor/progresso.js';
import { UNIDADES } from '../dados/curriculo.js';

const MODELOS = {
  'x-corr': { id: 'x-corr', titulo: 'Minhas correções (conversas)', nivel: 'Pessoal', cor: 'amarelo', icone: '✎' },
  'x-ia': { id: 'x-ia', titulo: 'Revisão semanal (IA)', nivel: 'Pessoal', cor: 'roxo', icone: '🤖' },
};

/** Currículo completo: unidades fixas + unidades extras do usuário. */
export function todasUnidades() {
  const extras = (prog.obter().unidadesExtras || []).filter((u) => u.licoes?.length);
  return [...UNIDADES, ...extras];
}

/** Adiciona uma lição numa unidade extra (cria a unidade se preciso). Devolve o id da lição. */
export function adicionarLicaoExtra(unidadeId, licao) {
  const id = `${unidadeId}-${Date.now().toString(36)}`;
  const frases = (licao.frases || []).filter((f) => f?.[0]).map((f) => [String(f[0]), String(f[1] || ''), f[2] || []]);
  const palavras = (licao.palavras || []).filter((p) => p?.[0] && p?.[1]).map((p) => [String(p[0]), String(p[1]), String(p[2] || '•')]);
  if (!frases.length) throw new Error('Lição sem frases.');
  prog.alterar((e) => {
    e.unidadesExtras = e.unidadesExtras || [];
    let u = e.unidadesExtras.find((x) => x.id === unidadeId);
    if (!u) { u = { ...MODELOS[unidadeId], licoes: [] }; e.unidadesExtras.push(u); }
    u.licoes.push({ id, titulo: licao.titulo || 'Lição', dica: licao.dica || '', palavras, frases });
  });
  return id;
}
