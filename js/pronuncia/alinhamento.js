// =============================================================
// alinhamento.js — compara os fonemas ESPERADOS com os OUVIDOS.
// Usa Needleman-Wunsch (alinhamento global com custos fonéticos),
// dá nota 0–100 por palavra e por frase e diagnostica os erros
// típicos de brasileiros. Não depende do modelo usado.
// =============================================================

import { ehVogal } from './fonetica.js';

// Sons que o modelo de fonemas (inventário TIMIT) costuma juntar: custo 0.
const EQUIVALENTES = [['ɑ', 'ɔ'], ['ə', 'ʌ'], ['ɝ', 'ɚ'], ['ʃ', 'ʒ']];
// Pares "parecidos" (mudança só de vozeamento etc.): custo menor.
const PARECIDOS = [['b', 'p'], ['d', 't'], ['g', 'k'], ['v', 'f'], ['z', 's'], ['ə', 'ɪ'], ['ɚ', 'ə'], ['eɪ', 'ɛ'], ['oʊ', 'ɔ']];

const mesmoGrupo = (lista, a, b) => lista.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/** Normaliza o que o modelo devolve para o mesmo alfabeto do dicionário. */
export function normalizarFonema(f) {
  return f.replace(/ː/g, '').replace('ʧ', 'tʃ').replace('ʤ', 'dʒ').replace('ɹ', 'r').replace('ɡ', 'g');
}

export function custoSubstituicao(a, b) {
  if (a === b || mesmoGrupo(EQUIVALENTES, a, b)) return 0;
  if (mesmoGrupo(PARECIDOS, a, b)) return 0.5;
  return ehVogal(a) === ehVogal(b) ? 1 : 1.4;
}
const GAP = 1;

/**
 * Alinha duas sequências. Devolve operações:
 * { op: 'ok'|'troca'|'falta'|'sobra', e: esperado, o: ouvido, i: índice esperado, j: índice ouvido }
 */
export function alinhar(esp, ouv) {
  const n = esp.length, m = ouv.length;
  const D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = 1; i <= n; i++) D[i][0] = i * GAP;
  for (let j = 1; j <= m; j++) D[0][j] = j * GAP;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    D[i][j] = Math.min(D[i - 1][j - 1] + custoSubstituicao(esp[i - 1], ouv[j - 1]), D[i - 1][j] + GAP, D[i][j - 1] + GAP);
  }
  const ops = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && D[i][j] === D[i - 1][j - 1] + custoSubstituicao(esp[i - 1], ouv[j - 1])) {
      const c = custoSubstituicao(esp[i - 1], ouv[j - 1]);
      ops.push({ op: c === 0 ? 'ok' : 'troca', e: esp[i - 1], o: ouv[j - 1], i: i - 1, j: j - 1, custo: c });
      i--; j--;
    } else if (i > 0 && D[i][j] === D[i - 1][j] + GAP) {
      ops.push({ op: 'falta', e: esp[i - 1], i: i - 1, custo: GAP }); i--;
    } else {
      ops.push({ op: 'sobra', o: ouv[j - 1], j: j - 1, i, custo: GAP }); j--;
    }
  }
  return ops.reverse();
}

/** Regras de diagnóstico: transforma operações em explicações em português. */
function diagnosticar(op, ctx) {
  const { e, o } = op;
  const d = (som, msg) => ({ som, msg, esperado: e, ouvido: o, palavra: ctx.palavra });
  if (op.op === 'troca') {
    if (ctx.terminaEmEd && ctx.ehUltimo && ['t', 'd'].includes(e) && ['t', 'd'].includes(o)) return null; // t/d no -ed: tanto faz
    if (e === 'ɪ' && o === 'i') return d('i-ih', 'Você disse /iː/ longo; o correto é /ɪ/ curto e relaxado.');
    if (e === 'i' && o === 'ɪ') return d('i-ih', 'Você disse /ɪ/ curto; o correto é /iː/ longo, com lábios esticados.');
    if (e === 'θ' && ['t', 'f', 's'].includes(o)) return d('th', `O "th" saiu como /${o}/. Ponha a língua entre os dentes e sopre (/θ/).`);
    if (e === 'ð' && ['d', 'v', 'z'].includes(o)) return d('th', `O "th" saiu como /${o}/. Língua entre os dentes, vibrando a garganta (/ð/).`);
    if (e === 'æ' && ['ɛ', 'ɑ', 'ʌ', 'eɪ', 'a'].includes(o)) return d('ae', `Você disse /${o}/; o correto é /æ/: boca bem aberta, entre "é" e "á".`);
    if (e === 'ə' && !['ɪ', 'ʌ', 'ɚ'].includes(o) && ehVogal(o)) return d('schwa', `Sílaba fraca pronunciada com força (/${o}/). Relaxe: vira um "ã" rápido (/ə/).`);
    if (e === 'r' && o === 'h') return d('h-r', 'O "r" saiu como "h" (o "r" de "rato"). Em inglês: língua enrolada para trás, sem encostar.');
    if (e === 'h' && o === 'r') return d('h-r', 'O "h" saiu como "r". O "h" inglês é só um sopro leve.');
    if (e === 'ʊ' && o === 'u') return d('uh-uw', 'Você disse /uː/ longo; o correto é /ʊ/ curto e relaxado.');
    if (e === 'u' && o === 'ʊ') return d('uh-uw', 'Você disse /ʊ/ curto; o correto é /uː/ longo, lábios bem arredondados.');
    return d(null, `O som /${e}/ saiu como /${o}/.`);
  }
  if (op.op === 'sobra' && ehVogal(o)) {
    if (ctx.terminaEmEd && (ctx.fimDePalavra || ctx.antesDoUltimo) && ['ɪ', 'ə', 'ɛ', 'i'].includes(o)) return d('ed', `O "-ed" de "${ctx.palavra}" virou sílaba. Aqui ele soa só "${ctx.ultimoEsperado}".`);
    if (ctx.fimDePalavra) return d('final', `Apareceu um "${o === 'i' || o === 'ɪ' ? 'i' : o}" no fim de "${ctx.palavra}". Termine na consoante.`);
    return d(null, `Sobrou uma vogal /${o}/ em "${ctx.palavra}".`);
  }
  if (op.op === 'falta') {
    if (e === 'h') return d('h-r', `O "h" de "${ctx.palavra}" não apareceu. Solte um sopro leve no começo.`);
    if (e === 'θ' || e === 'ð') return d('th', `O "th" de "${ctx.palavra}" não apareceu.`);
    return d(null, `Faltou o som /${e}/ em "${ctx.palavra}".`);
  }
  return null;
}

/**
 * Avalia uma tentativa.
 * @param esperado [{palavra, fonemas:[...]}] (de fonetica.pronunciaEsperada)
 * @param ouvidos  [{f, p}] fonemas reconhecidos com probabilidade (p pode ser null)
 */
export function avaliar(esperado, ouvidos) {
  const esp = [], palavraDe = [];
  esperado.forEach((w, k) => w.fonemas.forEach((f) => { esp.push(f); palavraDe.push(k); }));
  const ouv = ouvidos.map((x) => normalizarFonema(x.f)).filter(Boolean);
  const probs = ouvidos.map((x) => x.p);
  const ops = alinhar(esp, ouv);

  const porPalavra = esperado.map((w) => ({ palavra: w.palavra, fonemas: w.fonemas, custo: 0, ouvidos: [], confs: [] }));
  const problemas = [];
  ops.forEach((op, k) => {
    // Sobras são atribuídas à palavra do fonema anterior (ou à primeira).
    const idx = op.op === 'sobra' ? palavraDe[Math.max(0, op.i - 1)] ?? 0 : palavraDe[op.i];
    const w = porPalavra[idx];
    if (!w) return;
    w.custo += op.custo;
    if (op.o) w.ouvidos.push(op.o);
    if (op.j != null && probs[op.j] != null) w.confs.push(probs[op.j]);
    const ultimoIdx = palavraDe.lastIndexOf(idx);
    const fimDePalavra = op.op === 'sobra' ? op.i - 1 === ultimoIdx : op.i === ultimoIdx;
    const antesDoUltimo = op.op === 'sobra' && op.i === ultimoIdx;
    const diag = op.op === 'ok' ? null : diagnosticar(op, {
      palavra: w.palavra, fimDePalavra, antesDoUltimo, ehUltimo: op.i === ultimoIdx,
      terminaEmEd: /ed$/.test(w.palavra) && ['t', 'd'].includes(w.fonemas.at(-1)) && w.fonemas.at(-2) !== 'ɪ',
      ultimoEsperado: w.fonemas.at(-1),
    });
    if (diag) problemas.push({ ...diag, confianca: op.j != null && probs[op.j] != null ? probs[op.j] : null });
  });

  for (const w of porPalavra) {
    w.nota = Math.max(0, Math.round(100 * (1 - w.custo / Math.max(1, w.fonemas.length))));
    w.confianca = w.confs.length ? w.confs.reduce((a, b) => a + b, 0) / w.confs.length : null;
  }
  const totalFonemas = esp.length || 1;
  const nota = Math.round(porPalavra.reduce((s, w) => s + w.nota * w.fonemas.length, 0) / totalFonemas);
  const confs = probs.filter((p) => p != null);
  return { nota, porPalavra, problemas, confianca: confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : null };
}
