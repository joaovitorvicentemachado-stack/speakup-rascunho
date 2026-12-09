// =============================================================
// pronuncia.js — Etapa 4: treino de pronúncia de verdade (fonemas).
// Telas: perfil de pronúncia, treino de um som, frase livre e o
// jogo de percepção "qual você ouviu?".
// =============================================================

import { h, trocar, aviso } from './dom.js';
import * as prog from '../motor/progresso.js';
import * as voz from '../motor/voz.js';
import * as chaves from '../ia/chaves.js';
import * as llm from '../ia/llm.js';
import { Gravador } from '../audio.js';
import { obterReconhecedor, reconhecedorPronto, fonemasBaixado } from '../fonemas.js';
import { SONS, somPorId } from '../pronuncia/sons.js';
import { pronunciaEsperada, mostrar } from '../pronuncia/fonetica.js';
import { avaliar } from '../pronuncia/alinhamento.js';
import * as perfil from '../pronuncia/perfil.js';

const ir = (r) => { location.hash = r; };
const embaralhar = (a) => [...a].sort(() => Math.random() - 0.5);
const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);

// ---------- carregamento do modelo de fonemas -----------------------
function cartaoModelo(aoPronto) {
  const barra = h('i', { style: { width: '0%' } });
  const status = h('p', { class: 'suave pequeno' });
  const botao = h('button', { class: 'botao botao-primario', type: 'button' }, fonemasBaixado() ? 'Carregar avaliador de pronúncia' : 'Baixar avaliador de pronúncia (355 MB)');
  const cartao = h('section', { class: 'cartao' },
    h('h2', {}, 'Avaliador de pronúncia'),
    h('p', { class: 'suave pequeno' }, fonemasBaixado()
      ? 'Já está no aparelho. Carregar leva alguns segundos.'
      : 'Modelo que ouve os SONS (fonemas) que você produz, rodando no aparelho, grátis. Baixa uma vez só: use Wi-Fi.'),
    botao, h('div', { class: 'barra-fina' }, barra), status);
  const progresso = new Map();
  const carregar = async () => {
    botao.disabled = true;
    status.textContent = 'Preparando…';
    try {
      const r = await obterReconhecedor((p) => {
        if (p.status === 'progress' && p.total) progresso.set(p.file, [p.loaded, p.total]);
        let c = 0, t = 0;
        for (const [a, b] of progresso.values()) { c += a; t += b; }
        if (t) { barra.style.width = `${(100 * c) / t}%`; status.textContent = `Baixando: ${Math.round(c / 1e6)} de ${Math.round(t / 1e6)} MB`; }
      });
      status.textContent = `Pronto (${r.info?.detalhes || ''}).`;
      barra.style.width = '100%';
      aoPronto?.();
    } catch (e) {
      status.textContent = `Não carregou: ${e.message}`;
      botao.disabled = false;
    }
  };
  botao.onclick = carregar;
  if (fonemasBaixado()) setTimeout(carregar, 50); // já baixado: carrega sozinho
  return cartao;
}

// ---------- tela principal ----------------------------------------
export function telaPronuncia(raiz) {
  const linhas = perfil.prioridades();
  const fraco = linhas[0];
  const pronto = !!reconhecedorPronto();
  const conteudo = h('div', { class: 'tela-interna' });

  const linhaSom = (x) => {
    const cls = x.taxa == null ? '' : x.taxa >= 0.8 ? 'baixa' : x.taxa >= 0.6 ? 'media' : 'alta';
    const seta = x.tendencia == null ? '' : x.tendencia > 0.05 ? ' ↑' : x.tendencia < -0.05 ? ' ↓' : ' →';
    return h('div', { class: 'som-linha' },
      h('div', { class: 'som-nome' }, h('b', {}, x.som.nome), h('span', { class: 'suave pequeno' }, x.som.exemplo)),
      h('div', { class: 'barra-trilho' }, h('i', { class: cls === 'alta' ? 'alta' : cls === 'media' ? 'media' : 'baixa', style: { width: `${x.taxa == null ? 0 : Math.max(3, x.taxa * 100)}%` } })),
      h('span', { class: 'barra-valor' }, x.n ? `${pct(x.taxa)}${seta}` : 'novo'),
      h('div', { class: 'som-acoes' },
        h('button', { class: 'botao-mini', type: 'button', onclick: () => ir(`#/pronuncia/treino/${x.som.id}`) }, 'Falar'),
        x.som.pares.length ? h('button', { class: 'botao-mini', type: 'button', onclick: () => ir(`#/pronuncia/jogo/${x.som.id}`) }, `Ouvir ${x.percepcao != null ? pct(x.percepcao) : ''}`) : null));
  };

  const livre = h('input', { class: 'campo-linha', type: 'text', id: 'frase-livre', placeholder: 'Ex.: I think this is the best one.', lang: 'en' });
  trocar(raiz,
    h('header', { class: 'topo-tela' }, h('div', {}, h('p', { class: 'sobretitulo' }, 'Fonemas, não palavras'), h('h1', {}, 'Pronúncia')),
      h('a', { class: 'botao-icone', href: '#/ajustes', 'aria-label': 'Ajustes' }, '⚙️')),
    pronto ? null : cartaoModelo(() => telaPronuncia(raiz)),
    h('button', { class: 'botao botao-primario botao-gigante', type: 'button', onclick: () => ir(`#/pronuncia/treino/${fraco.som.id}`) },
      h('span', { class: 'gigante-rotulo' }, 'Treinar meu ponto fraco'),
      h('span', { class: 'gigante-sub' }, `${fraco.som.nome} · ${fraco.som.exemplo}`)),
    h('section', { class: 'cartao' },
      h('h2', {}, 'Seu perfil de pronúncia'),
      h('p', { class: 'suave pequeno' }, 'Acerto por som nos últimos 14 dias (seta = comparação com as 2 semanas anteriores). Só conta como erro o que se repete.'),
      h('div', { class: 'lista-sons' }, linhas.map(linhaSom))),
    h('section', { class: 'cartao' },
      h('h2', {}, 'Repita qualquer frase'),
      h('form', { class: 'linha-digitar', onsubmit: (e) => { e.preventDefault(); if (livre.value.trim()) { sessionStorage.setItem('frase-livre', livre.value.trim()); ir('#/pronuncia/livre'); } } },
        livre, h('button', { class: 'botao botao-secundario', type: 'submit' }, 'Praticar'))),
    h('button', { class: 'botao botao-secundario botao-largo', type: 'button', onclick: () => ir('#/pronuncia/jogo/todos') }, '👂 Jogo: qual você ouviu? (pares mínimos)'),
    h('p', { class: 'suave pequeno centro' }, 'Nenhum medidor automático é perfeito: ele pode marcar como errado um som que estava certo. Por isso o app só confirma um erro quando ele se repete, mostra a certeza do reconhecimento e deixa você comparar sua voz com a voz modelo.'),
    conteudo);
}

// ---------- treino --------------------------------------------------
export async function telaTreino(raiz, somId, textoLivre = null) {
  const som = somId ? somPorId(somId) : null;
  if (!som && !textoLivre) return ir('#/pronuncia');
  document.body.classList.add('em-sessao');
  const itens = textoLivre ? [textoLivre] : [...embaralhar(som.palavras).slice(0, 6), ...embaralhar(som.frases).slice(0, 2)];
  let indice = 0, tentativasTotal = 0;

  const corpo = h('div', { class: 'sessao-corpo' });
  const barra = h('i');
  const sair = h('button', { class: 'fechar', type: 'button', 'aria-label': 'Sair', onclick: () => fim() }, '✕');
  trocar(raiz, h('div', { class: 'sessao' },
    h('div', { class: 'sessao-topo' }, sair, h('div', { class: 'progresso-sessao' }, barra), h('span', { class: 'etiqueta' }, som ? som.exemplo : 'Frase livre')),
    corpo));

  if (!reconhecedorPronto()) {
    trocar(corpo, cartaoModelo(() => mostrarItem()));
    return;
  }
  mostrarItem();

  async function mostrarItem() {
    barra.style.width = `${(100 * indice) / itens.length}%`;
    const texto = itens[indice];
    const esp = await pronunciaEsperada(texto);
    const ipa = esp.palavras.map((w) => mostrar(w.fonemas)).join(' ');
    const resultado = h('div', { class: 'resultado-pron', 'aria-live': 'polite' });
    const mic = h('button', { class: 'botao-mic', type: 'button', 'aria-label': 'Gravar' }, '🎙️');
    const status = h('p', { class: 'status-fala' }, 'Ouça o modelo e toque no microfone para repetir.');
    let gravando = null, ultimoAudio = null;

    mic.onclick = async () => {
      if (gravando) return gravando.parar();
      voz.parar();
      try {
        gravando = new Gravador({ limiteSegundos: texto.includes(' ') ? 7 : 4 });
        mic.classList.add('ouvindo');
        status.textContent = 'Gravando… toque de novo para parar.';
        await gravando.iniciar((n) => mic.style.setProperty('--nivel', n));
        const { blob, amostras, qualidade } = await gravando.concluido;
        gravando = null; mic.classList.remove('ouvindo');
        ultimoAudio = URL.createObjectURL(blob);
        status.textContent = 'Analisando os sons…';
        const r = await reconhecedorPronto().reconhecer(amostras);
        tentativasTotal++;
        const ouvidos = r.fonemas || ipaParaLista(r.ipa);
        const av = avaliar(esp.palavras, ouvidos);
        const reg = perfil.registrarTentativa(texto, esp.palavras, av);
        status.textContent = '';
        mostrarResultado(resultado, { texto, esp, r, av, reg, qualidade, ultimoAudio, som });
      } catch (e) {
        gravando = null; mic.classList.remove('ouvindo');
        status.textContent = e.name === 'NotAllowedError' ? 'Microfone bloqueado. Libere no cadeado da barra de endereço.' : `Erro: ${e.message}`;
      }
    };

    trocar(corpo,
      h('div', { class: 'ex-cabecalho' }, h('p', { class: 'sobretitulo' }, textoLivre ? 'Frase livre' : `${indice + 1} de ${itens.length} · ${som.nome}`)),
      h('div', { class: 'alvo-pron' },
        h('p', { class: 'alvo-texto' }, texto),
        h('p', { class: 'ipa alvo-ipa' }, `/${ipa}/`),
        esp.faltando.length ? h('p', { class: 'aviso-inline' }, `Sem pronúncia no dicionário: ${esp.faltando.join(', ')} (não serão avaliadas).`) : null,
        h('div', { class: 'sons' },
          h('button', { class: 'botao-som grande', type: 'button', onclick: () => voz.falar(texto), 'aria-label': 'Ouvir modelo' }, '🔊'),
          h('button', { class: 'botao-som', type: 'button', onclick: () => voz.falar(texto, { lento: true }), 'aria-label': 'Ouvir devagar' }, '🐢'))),
      som ? h('details', { class: 'dica-som' }, h('summary', {}, 'Como fazer este som'), h('p', {}, som.dica)) : null,
      h('div', { class: 'acoes-fala' }, mic, status),
      resultado,
      h('div', { class: 'linha-botoes centro' },
        h('button', { class: 'botao botao-secundario', type: 'button', onclick: () => mostrarItem() }, 'Repetir este'),
        h('button', { class: 'botao botao-primario', type: 'button', onclick: () => { indice++; indice >= itens.length ? fim() : mostrarItem(); } }, indice + 1 >= itens.length ? 'Terminar' : 'Próximo')));
    setTimeout(() => voz.falar(texto), 300);
  }

  function fim() {
    voz.parar();
    const g = prog.ganharXPAtividade(Math.min(15, tentativasTotal));
    if (g.xp) aviso(`+${g.xp} XP de pronúncia`, 'ok');
    ir('#/pronuncia');
  }
}

/** Quando o modelo não dá confiança (modo simples), separa o IPA em fonemas. */
function ipaParaLista(ipa) {
  const M = ['aɪ', 'aʊ', 'eɪ', 'oʊ', 'ɔɪ', 'tʃ', 'dʒ'];
  const s = (ipa || '').replace(/\s/g, '');
  const out = [];
  for (let i = 0; i < s.length;) {
    const d = s.slice(i, i + 2);
    if (M.includes(d)) { out.push({ f: d, p: null }); i += 2; } else { out.push({ f: s[i], p: null }); i++; }
  }
  return out;
}

function mostrarResultado(alvo, { texto, esp, r, av, reg, qualidade, ultimoAudio, som }) {
  const cor = (n) => (n >= 85 ? 'bom' : n >= 60 ? 'medio' : 'ruim');
  const explicar = h('button', { class: 'botao botao-secundario', type: 'button', hidden: !chaves.temGroq() || !av.problemas.length }, '🤖 Explicar com IA');
  const explicacao = h('div', { class: 'explicacao-ia' });
  explicar.onclick = async () => {
    explicar.disabled = true; explicacao.textContent = 'Pensando…';
    try {
      const { texto: t } = await llm.conversar([
        { role: 'system', content: 'Você é professor de pronúncia de inglês para brasileiros. Responda em português do Brasil, em no máximo 110 palavras, sem markdown.' },
        { role: 'user', content: `Frase alvo: "${texto}". Pronúncia esperada (IPA): /${esp.palavras.map((w) => mostrar(w.fonemas)).join(' ')}/. O reconhecedor de fonemas ouviu: /${r.ipa}/. Problemas detectados: ${av.problemas.map((p) => p.msg).join(' | ')}. Explique COMO ajustar boca, língua e lábios para corrigir o principal problema e sugira 2 pares mínimos para treinar. Lembre que o reconhecedor pode errar.` },
      ], { maxTokens: 260, temperatura: 0.4, aoTexto: (d) => { if (explicacao.textContent === 'Pensando…') explicacao.textContent = ''; explicacao.textContent += d; } });
      if (!explicacao.textContent) explicacao.textContent = t;
    } catch (e) { explicacao.textContent = `Não deu: ${e.message}`; explicar.disabled = false; }
  };

  const problemas = [...new Map(av.problemas.map((p) => [p.msg, p])).values()];
  trocar(alvo,
    qualidade?.avisos?.length ? h('div', { class: 'aviso-inline' }, qualidade.avisos.join(' ')) : null,
    h('div', { class: 'nota-geral' },
      h('div', { class: `nota-circulo ${cor(av.nota)}` }, h('b', {}, av.nota), h('span', {}, 'de 100')),
      h('div', {},
        h('p', {}, h('b', {}, 'Ouvido: '), h('span', { class: 'ipa' }, `/${r.ipa}/`)),
        h('p', { class: 'suave pequeno' }, av.confianca != null ? `Certeza do reconhecimento: ${pct(av.confianca)}${av.confianca < 0.55 ? ' (baixa: não leve a nota tão a sério)' : ''}` : 'Certeza do reconhecimento: indisponível neste modo'))),
    h('div', { class: 'palavras-nota' }, av.porPalavra.map((w) => h('span', { class: `chip-palavra ${cor(w.nota)}`, title: `/${w.ouvidos.join('')}/` }, w.palavra, ' ', h('b', {}, w.nota)))),
    problemas.length ? h('ul', { class: 'lista-problemas' }, problemas.slice(0, 4).map((p) => {
      const confirmado = p.som && reg.confirmados.has(p.som);
      return h('li', { class: confirmado ? 'confirmado' : 'possivel' },
        h('span', { class: 'etiqueta' }, confirmado ? 'Confirmado' : 'Possível'),
        ' ', p.msg,
        !confirmado ? h('span', { class: 'suave pequeno' }, ' Repita para confirmar.') : null,
        confirmado && p.som && somPorId(p.som) && p.som !== som?.id ? h('p', { class: 'suave pequeno' }, somPorId(p.som).dica) : null);
    })) : h('p', { class: 'certo' }, av.nota >= 85 ? 'Muito bom! Nenhum problema detectado.' : 'Sem erro específico detectado.'),
    h('div', { class: 'linha-botoes' },
      h('button', { class: 'botao-som', type: 'button', onclick: () => new Audio(ultimoAudio).play() }, '▶ Você'),
      h('button', { class: 'botao-som', type: 'button', onclick: () => voz.falar(texto) }, '▶ Modelo'),
      h('button', { class: 'botao-som', type: 'button', onclick: () => voz.falar(texto, { lento: true }) }, '🐢 Modelo devagar'),
      explicar),
    explicacao);
}

// ---------- jogo de percepção ----------------------------------------
export function telaJogo(raiz, somId) {
  const sons = somId === 'todos' ? SONS.filter((s) => s.pares.length) : [somPorId(somId)].filter((s) => s?.pares.length);
  if (!sons.length) return ir('#/pronuncia');
  document.body.classList.add('em-sessao');
  const rodadas = Array.from({ length: 10 }, () => {
    const s = sons[Math.floor(Math.random() * sons.length)];
    const par = s.pares[Math.floor(Math.random() * s.pares.length)];
    return { som: s, par, certa: par[Math.floor(Math.random() * 2)] };
  });
  let i = 0, acertos = 0;
  const corpo = h('div', { class: 'sessao-corpo' });
  const barra = h('i');
  trocar(raiz, h('div', { class: 'sessao' },
    h('div', { class: 'sessao-topo' }, h('button', { class: 'fechar', type: 'button', 'aria-label': 'Sair', onclick: () => { voz.parar(); ir('#/pronuncia'); } }, '✕'),
      h('div', { class: 'progresso-sessao' }, barra), h('span', { class: 'etiqueta' }, '👂')),
    corpo));

  function rodada() {
    barra.style.width = `${(100 * i) / rodadas.length}%`;
    if (i >= rodadas.length) return final();
    const r = rodadas[i];
    const tocar = () => voz.falar(r.certa, { lento: false });
    const opcoes = embaralhar(r.par).map((w) => h('button', { class: 'opcao opcao-grande', type: 'button', onclick: (e) => responder(w, e.currentTarget) }, w));
    const fb = h('p', { class: 'status-fala', 'aria-live': 'polite' });
    trocar(corpo,
      h('div', { class: 'ex-cabecalho' }, h('p', { class: 'sobretitulo' }, `${i + 1} de ${rodadas.length} · ${r.som.nome}`), h('h2', {}, 'Qual palavra você ouviu?')),
      h('div', { class: 'sons' },
        h('button', { class: 'botao-som grande', type: 'button', onclick: tocar }, '🔊'),
        h('button', { class: 'botao-som', type: 'button', onclick: () => voz.falar(r.certa, { lento: true }) }, '🐢')),
      h('div', { class: 'opcoes opcoes-duas' }, opcoes), fb);
    setTimeout(tocar, 300);

    function responder(w, botao) {
      const ok = w === r.certa;
      if (ok) acertos++;
      perfil.registrarPercepcao(r.som.id, ok);
      opcoes.forEach((b) => { b.disabled = true; if (b.textContent === r.certa) b.classList.add('casou'); });
      if (!ok) botao.classList.add('errou');
      trocar(fb, ok ? '✓ Isso!' : `✗ Era "${r.certa}".`, ' ',
        h('button', { class: 'botao-som', type: 'button', onclick: async () => { await voz.falar(r.par[0]); voz.falar(r.par[1]); } }, 'Ouvir os dois'), ' ',
        h('button', { class: 'botao botao-primario', type: 'button', onclick: () => { i++; rodada(); } }, 'Próxima'));
    }
  }

  function final() {
    const g = prog.ganharXPAtividade(5);
    trocar(corpo, h('div', { class: 'fim' },
      h('div', { class: 'fim-icone pula' }, acertos >= 8 ? '🎧' : '👂'),
      h('h2', {}, `${acertos} de ${rodadas.length}`),
      h('p', { class: 'suave' }, acertos >= 8 ? 'Ótimo ouvido! Quem ouve a diferença consegue produzi-la.' : 'Treinar o ouvido vem antes da boca. Repita este jogo amanhã.'),
      h('p', {}, `+${g.xp} XP`),
      h('button', { class: 'botao botao-primario', type: 'button', onclick: () => ir('#/pronuncia') }, 'Concluir')));
  }
  rodada();
}
