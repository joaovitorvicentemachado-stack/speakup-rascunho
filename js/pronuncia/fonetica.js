// =============================================================
// fonetica.js — transforma texto em inglês na sequência de fonemas
// ESPERADA (IPA), usando o CMU Pronouncing Dictionary.
// O inventário é o mesmo que o modelo de fonemas usa (base TIMIT),
// para que esperado × ouvido sejam comparáveis.
// =============================================================

import { DIC } from './dicionario.js';

// ARPAbet (CMU) → IPA. Vogais com acento 0 viram as formas fracas.
const ARPA = {
  AA: 'ɑ', AE: 'æ', AH: 'ʌ', AO: 'ɔ', AW: 'aʊ', AY: 'aɪ', EH: 'ɛ', ER: 'ɝ', EY: 'eɪ', IH: 'ɪ', IY: 'i',
  OW: 'oʊ', OY: 'ɔɪ', UH: 'ʊ', UW: 'u', B: 'b', CH: 'tʃ', D: 'd', DH: 'ð', F: 'f', G: 'g', HH: 'h', JH: 'dʒ',
  K: 'k', L: 'l', M: 'm', N: 'n', NG: 'ŋ', P: 'p', R: 'r', S: 's', SH: 'ʃ', T: 't', TH: 'θ', V: 'v', W: 'w',
  Y: 'j', Z: 'z', ZH: 'ʒ',
};
const FRACAS = { AH0: 'ə', ER0: 'ɚ' };

export const VOGAIS = new Set(['i', 'ɪ', 'eɪ', 'ɛ', 'æ', 'ɑ', 'ʌ', 'ɔ', 'ʊ', 'u', 'ɝ', 'ɚ', 'ə', 'aɪ', 'aʊ', 'oʊ', 'ɔɪ', 'e', 'o', 'a', 'ɐ', 'ɒ', 'ɜ', 'ɨ', 'ʉ']);
export const ehVogal = (f) => VOGAIS.has(f);

/** "B IY1 T" → ['b','i','t'] */
export function arpaParaIpa(arpa) {
  return arpa.split(' ').map((s) => FRACAS[s] || ARPA[s.replace(/[0-9]/g, '')] || s.toLowerCase());
}

/** Mostra fonemas de forma legível (i/u longos com ː, como nos dicionários). */
export function mostrar(fonemas) {
  return fonemas.map((f) => (f === 'i' || f === 'u' ? f + 'ː' : f === 'r' ? 'ɹ' : f)).join('');
}

let dicCompleto = null;
/** Carrega o dicionário completo (4,7 MB, uma vez; fica no cache). */
async function completo() {
  if (!dicCompleto) {
    dicCompleto = import('https://cdn.jsdelivr.net/npm/cmu-pronouncing-dictionary@3.0.0/index.js')
      .then((m) => m.dictionary)
      .catch(() => ({}));
  }
  return dicCompleto;
}

export const palavrasDe = (texto) => texto.toLowerCase().replace(/[.,!?";:()]/g, ' ').split(/\s+/).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);

/**
 * Pronúncia esperada de um texto.
 * @returns {Promise<{palavras: Array<{palavra, fonemas}>, faltando: string[]}>}
 */
export async function pronunciaEsperada(texto) {
  const palavras = [];
  const faltando = [];
  for (const w of palavrasDe(texto)) {
    let arpa = DIC[w];
    if (!arpa) arpa = (await completo())[w];
    if (arpa) palavras.push({ palavra: w, fonemas: arpaParaIpa(arpa) });
    else faltando.push(w);
  }
  return { palavras, faltando };
}
