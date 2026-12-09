// =============================================================
// chaves.js — chaves de API e endereços, guardados SÓ neste aparelho.
// Ficam separados do progresso: NÃO entram no arquivo de exportar,
// nunca vão para o GitHub e nunca são colocados em URLs.
// =============================================================

const CHAVE = 'ingles:chaves';

function lerTudo() {
  try { return JSON.parse(localStorage.getItem(CHAVE) || '{}'); } catch { return {}; }
}

export function obter(nome) { return lerTudo()[nome] || ''; }

export function definir(nome, valor) {
  const t = lerTudo();
  if (valor) t[nome] = String(valor).trim(); else delete t[nome];
  try { localStorage.setItem(CHAVE, JSON.stringify(t)); return true; } catch { return false; }
}

export const temGroq = () => obter('groq').startsWith('gsk_');

/** Mostra só o começo e o fim (para conferir sem expor). */
export function mascarar(valor) {
  if (!valor) return '';
  return valor.length <= 10 ? '••••' : `${valor.slice(0, 4)}••••••${valor.slice(-4)}`;
}
