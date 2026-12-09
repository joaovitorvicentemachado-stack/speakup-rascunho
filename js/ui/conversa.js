// =============================================================
// conversa.js — tela "Conversar": conversa por voz com o tutor.
// Fluxo: microfone sempre ligado (VAD) → transcrição (STT) →
// tutor (LLM, em streaming) → voz frase a frase (TTS).
// Você pode interromper a IA começando a falar.
// =============================================================

import { h, trocar, aviso, confirmar } from './dom.js';
import * as prog from '../motor/progresso.js';
import * as chaves from '../ia/chaves.js';
import * as llm from '../ia/llm.js';
import * as stt from '../ia/stt.js';
import * as uso from '../ia/uso.js';
import { FilaDeFala, NOMES as NOMES_TTS } from '../ia/tts.js';
import { DetectorDeFala } from '../ia/vad.js';
import { CENARIOS, promptSistema, LeitorDeResposta, resumirSessao, resumoDeErros, avaliarFala } from '../ia/tutor.js';
import { ouvir as ouvirNavegador } from '../motor/fala.js';
import { sonsFracosTexto } from '../pronuncia/perfil.js';
import * as voz from '../motor/voz.js';
import { adicionarLicaoExtra } from './extras.js';

const ir = (r) => { location.hash = r; };
// Frases que o Whisper "inventa" em silêncio/ruído.
const ALUCINACOES = /^(thank you\.?|thanks for watching!?|thank you for watching\.?|you\.?|bye\.?|\.+|okay\.?)$/i;

let sessaoAtiva = null;
export function encerrarSeAtiva() { sessaoAtiva?.parar(); sessaoAtiva = null; }

export function telaConversa(raiz) {
  encerrarSeAtiva();
  if (!llm.cadeia().length) return semIA(raiz);

  const nivel = prog.obter().perfil.nivel || 'A1';
  let escolhido = CENARIOS[0];
  const opcoes = CENARIOS.map((c) => h('button', {
    class: 'cenario', type: 'button', 'aria-pressed': c === escolhido ? 'true' : 'false',
    onclick: (e) => { escolhido = c; opcoes.forEach((b) => b.setAttribute('aria-pressed', 'false')); e.currentTarget.setAttribute('aria-pressed', 'true'); },
  }, h('span', { class: 'cenario-icone' }, c.icone), h('b', {}, c.nome), h('span', { class: 'suave pequeno' }, c.descricao)));

  const ultimas = prog.obter().conversas.slice(-3).reverse();
  trocar(raiz,
    h('header', { class: 'topo-tela' }, h('div', {}, h('p', { class: 'sobretitulo' }, `Seu nível: ${nivel}`), h('h1', {}, 'Conversar')),
      h('a', { class: 'botao-icone', href: '#/ajustes', 'aria-label': 'Ajustes' }, '⚙️')),
    h('section', { class: 'cartao' },
      h('h2', {}, 'Escolha a situação'),
      h('div', { class: 'grade-cenarios' }, opcoes)),
    h('button', { class: 'botao botao-primario botao-gigante', type: 'button', onclick: () => iniciarSessao(raiz, escolhido, nivel) },
      h('span', { class: 'gigante-rotulo' }, '🎙️ Começar conversa'),
      h('span', { class: 'gigante-sub' }, 'Fale normalmente: o app percebe quando você termina.')),
    h('section', { class: 'cartao' },
      h('h2', {}, 'Como funciona'),
      h('ul', { class: 'lista-simples' },
        h('li', {}, 'Não precisa apertar nada: fale e faça uma pausa de 1 segundo.'),
        h('li', {}, 'Para interromper a IA, é só começar a falar (ou tocar em ✋).'),
        h('li', {}, 'Travou? Fale em português ou diga "não sei": o tutor ajuda.'),
        h('li', {}, 'Use fone de ouvido: evita que o microfone ouça a própria IA.'))),
    ultimas.length ? h('section', { class: 'cartao' }, h('h2', {}, 'Últimas conversas'),
      ultimas.map((s) => h('div', { class: 'linha-conversa' },
        h('b', {}, `${CENARIOS.find((c) => c.id === s.cenario)?.icone || '💬'} ${new Date(s.data).toLocaleDateString('pt-BR')}`),
        h('span', { class: 'suave' }, ` · ${s.turnos} falas · ${s.erros?.length || 0} correções`),
        s.estudar?.length ? h('p', { class: 'pequeno' }, 'Estudar: ', s.estudar.join(' · ')) : null))) : null,
    statusProvedores());
}

function statusProvedores() {
  const p = llm.cadeia()[0];
  const f = p ? Math.round(uso.fracao(p.id) * 100) : 0;
  return h('p', { class: 'suave pequeno centro' },
    `Ouvir: ${stt.cadeia().map((x) => stt.NOMES[x])[0] || stt.NOMES.navegador} · Pensar: ${p?.nome || '—'} (${f}% do limite de hoje)`);
}

function semIA(raiz) {
  trocar(raiz,
    h('header', { class: 'topo-tela' }, h('div', {}, h('h1', {}, 'Conversar'))),
    h('section', { class: 'cartao' },
      h('div', { class: 'fim-icone' }, '🔑'),
      h('h2', {}, 'Falta só a chave gratuita da Groq'),
      h('p', { class: 'suave' }, 'A conversa usa a IA da Groq (plano gratuito). A chave fica guardada só neste aparelho.'),
      h('ol', { class: 'lista-simples' },
        h('li', {}, 'Entre em console.groq.com e faça login (pode ser com Google).'),
        h('li', {}, 'Menu "API Keys" → "Create API Key" → copie a chave (começa com gsk_).'),
        h('li', {}, 'Volte aqui → Ajustes → "Chave da Groq" → cole e toque em Salvar.')),
      h('button', { class: 'botao botao-primario', type: 'button', onclick: () => ir('#/ajustes') }, 'Ir para Ajustes')));
}

// ---------- sessão ----------------------------------------------------
async function iniciarSessao(raiz, cenario, nivel) {
  document.body.classList.add('em-sessao');
  const est = prog.obter();
  const historico = [{ role: 'system', content: promptSistema({ nivel, cenario, resumoErros: resumoDeErros(est.conversas), sonsFracos: sonsFracosTexto() }) }];
  let turnos = 0, controle = null, ocupado = false, encerrada = false;
  const fila = [];
  // Retorno por escrito de cada fala (formal/informal, erros e porquê).
  const feedbacks = [];
  const pendentesFeedback = new Set();
  const controleFeedback = new AbortController();
  const feedbackDurante = (est.perfil.feedbackTurno || 'durante') === 'durante';
  let ultimaFalaTutor = '';

  // ----- interface -----
  const conversa = h('div', { class: 'falas', 'aria-live': 'polite' });
  const status = h('span', { class: 'status-texto' }, 'Preparando…');
  const orbe = h('button', { class: 'orbe', type: 'button', 'aria-label': 'Pausar ou retomar o microfone' }, h('span', { class: 'orbe-icone' }, '🎙️'));
  const interromper = h('button', { class: 'botao botao-secundario', type: 'button', hidden: true }, '✋ Interromper');
  const campo = h('input', { class: 'campo-linha', type: 'text', id: 'conversa-texto', placeholder: 'Ou digite aqui…', autocomplete: 'off', lang: 'en' });
  const enviar = h('button', { class: 'botao botao-secundario', type: 'button', 'aria-label': 'Enviar' }, 'Enviar');
  const provedores = h('p', { class: 'suave pequeno centro provedores' });
  const encerrar = h('button', { class: 'botao botao-primario', type: 'button' }, 'Encerrar e ver resumo');
  const sair = h('button', { class: 'fechar', type: 'button', 'aria-label': 'Sair' }, '✕');

  trocar(raiz, h('div', { class: 'sessao sessao-conversa' },
    h('div', { class: 'sessao-topo' }, sair, h('div', {}, h('b', {}, `${cenario.icone} ${cenario.nome}`)), h('span', {})),
    conversa,
    h('div', { class: 'sessao-rodape conversa-rodape' },
      h('div', { class: 'linha-orbe' }, orbe, h('div', { class: 'status-bloco' }, status, provedores), interromper),
      h('form', { class: 'linha-digitar', onsubmit: (e) => { e.preventDefault(); enviarTexto(); } }, campo, enviar),
      encerrar)));

  const setStatus = (t, classe) => { status.textContent = t; orbe.dataset.estado = classe; };
  const prov = { ouvir: '', pensar: '', falar: '' };
  const mostrarProv = () => { provedores.textContent = [prov.ouvir && `Ouvir: ${prov.ouvir}`, prov.pensar && `Pensar: ${prov.pensar}`, prov.falar && `Falar: ${prov.falar}`].filter(Boolean).join(' · '); };

  function bolha(quem, texto = '') {
    const corpo = h('p', { class: 'fala-texto' }, texto);
    const b = h('div', { class: `fala fala-${quem}` }, corpo);
    conversa.append(b);
    conversa.scrollTop = conversa.scrollHeight;
    return { b, corpo };
  }
  function nota(alvo, tipo, texto) {
    const rotulo = { fix: '✎ Correção: ', pt: '🇧🇷 ', erro: '⚠️ ' }[tipo] || '';
    const n = h('div', { class: `nota-${tipo}` }, h('b', {}, rotulo), texto);
    alvo.corpo.before(n);
    conversa.scrollTop = conversa.scrollHeight;
    return n;
  }
  /** Correção: o que você disse riscado, a forma certa com botão de ouvir e a explicação. */
  function notaCorrecao(alvo, c) {
    if (!c.certo) return nota(alvo, 'fix', c.texto);
    const n = h('div', { class: 'nota-fix' },
      h('b', {}, '✎ Correção'),
      c.errado ? h('p', { class: 'fix-errado' }, h('s', {}, c.errado)) : null,
      h('p', { class: 'fix-certo' }, h('button', { class: 'botao-som', type: 'button', 'aria-label': 'Ouvir de novo', onclick: () => tts.falar(c.certo, 'en') }, '🔊'), ' ', c.certo),
      c.explicacao ? h('p', { class: 'suave pequeno' }, c.explicacao) : null);
    alvo.corpo.before(n);
    conversa.scrollTop = conversa.scrollHeight;
  }
  /** Cartão de retorno por escrito embaixo da sua fala (sem voz, para não travar a conversa). */
  function cartaoFeedback(alvo, f) {
    const titulo = { perfeito: '✅ Perfeito!', bom: '👍 Boa! Dá para melhorar', ajustar: '✎ Vamos ajustar' }[f.nota];
    const versao = (rotulo, frase) => frase ? h('p', { class: 'fb-versao' },
      h('span', { class: 'fb-rotulo' }, rotulo), ' ', h('span', { lang: 'en' }, frase), ' ',
      h('button', { class: 'botao-som', type: 'button', 'aria-label': `Ouvir a forma ${rotulo.toLowerCase()}`, onclick: () => tts.falar(frase, 'en') }, '🔊')) : null;
    const card = h('details', { class: `feedback fb-${f.nota}`, open: f.nota !== 'perfeito' },
      h('summary', {}, h('b', {}, titulo), f.comentario ? h('span', { class: 'fb-resumo' }, ' ', f.comentario) : null),
      f.erros.length ? h('ul', { class: 'fb-erros' }, f.erros.map((e) => h('li', {},
        h('s', {}, e.trecho), ' → ', h('b', { lang: 'en' }, e.certo), e.porque ? h('span', { class: 'suave' }, ` — ${e.porque}`) : null))) : null,
      versao('Formal', f.formal),
      versao('Informal', f.informal));
    alvo.b.after(card);
    conversa.scrollTop = conversa.scrollHeight;
  }

  function pedirFeedback(alvo, fala) {
    const p = avaliarFala(fala, ultimaFalaTutor, nivel, controleFeedback.signal)
      .then((f) => { feedbacks.push({ fala, ...f }); if (feedbackDurante && !encerrada) cartaoFeedback(alvo, f); })
      .catch(() => { /* sem retorno desta vez: a conversa segue normal */ })
      .finally(() => pendentesFeedback.delete(p));
    pendentesFeedback.add(p);
  }

  /** Frase para você repetir agora (vem junto com a ajuda em português). */
  function notaRepita(alvo, frase) {
    alvo.corpo.before(h('div', { class: 'nota-say' },
      h('span', { class: 'pequeno' }, '🗣️ Diga: '),
      h('b', { lang: 'en' }, frase), ' ',
      h('button', { class: 'botao-som', type: 'button', 'aria-label': 'Ouvir de novo', onclick: () => tts.falar(frase, 'en') }, '🔊')));
    conversa.scrollTop = conversa.scrollHeight;
  }

  // ----- voz da IA -----
  const tts = new FilaDeFala({
    aoComecar: () => { setStatus('Falando… (fale para interromper)', 'falando'); interromper.hidden = false; detector?.definirIaFalando(true); },
    aoTerminarTudo: () => { interromper.hidden = true; detector?.definirIaFalando(false); if (!ocupado) setStatus(modoNavegador ? 'Sua vez: toque no microfone' : 'Ouvindo… pode falar', 'ouvindo'); if (modoNavegador) ouvirComNavegador(); },
    aoProvedor: (p) => { prov.falar = NOMES_TTS[p] || ''; mostrarProv(); },
  });

  function interromperIA() {
    if (tts.ativo) tts.parar();
    controle?.abort();
    interromper.hidden = true;
    detector?.definirIaFalando(false);
  }
  interromper.onclick = interromperIA;

  // ----- resposta do tutor -----
  async function responder() {
    ocupado = true;
    setStatus('Pensando…', 'pensando');
    controle = new AbortController();
    const atual = bolha('ia');
    let bruto = '';
    const leitor = new LeitorDeResposta((parte) => {
      if (parte.tipo === 'fix') {
        // Fala a correção: explicação em português e, em seguida, a forma certa em inglês.
        notaCorrecao(atual, parte);
        if (parte.explicacao) tts.falar(parte.explicacao, 'pt');
        if (parte.certo) tts.falar(parte.certo, 'en');
      } else if (parte.tipo === 'pt') { nota(atual, 'pt', parte.texto); tts.falar(parte.texto, 'pt'); }
      else if (parte.tipo === 'say') { notaRepita(atual, parte.texto); tts.falar(parte.texto, 'en'); }
      else { atual.corpo.textContent += (atual.corpo.textContent ? ' ' : '') + parte.texto; tts.falar(parte.texto, 'en'); }
    });
    try {
      const recentes = [historico[0], ...historico.slice(1).slice(-16)];
      const r = await llm.conversar(recentes, {
        signal: controle.signal, maxTokens: 400,
        aoTexto: (d) => { bruto += d; leitor.adicionar(d); },
        aoTrocar: (p) => { prov.pensar = p.nome; mostrarProv(); },
      });
      leitor.finalizar();
      if (leitor.textoIngles) ultimaFalaTutor = leitor.textoIngles;
      historico.push({ role: 'assistant', content: r.texto || bruto });
      if (!atual.corpo.textContent && !atual.b.querySelector('[class^=nota]')) atual.b.remove();
    } catch (e) {
      leitor.finalizar();
      if (controle.signal.aborted) {
        if (bruto) historico.push({ role: 'assistant', content: bruto + ' …' });
        atual.b.classList.add('interrompida');
      } else {
        atual.b.remove();
        nota(bolha('sistema', ''), 'erro', e.message);
        setStatus('Erro: veja a mensagem acima', 'erro');
      }
    } finally {
      ocupado = false;
      if (!tts.ativo && !encerrada) setStatus(modoNavegador ? 'Sua vez: toque no microfone' : 'Ouvindo… pode falar', 'ouvindo');
      processarFila();
    }
  }

  function aceitarFala(texto, lang) {
    texto = texto.trim();
    if (!texto) return;
    turnos++;
    const b = bolha('voce', texto);
    if (lang === 'pt') b.b.classList.add('fala-pt');
    else if (texto.split(/\s+/).length >= 2) pedirFeedback(b, texto);
    // Avisa o tutor quando a fala veio em português: é uma dúvida, não uma resposta da cena.
    historico.push({ role: 'user', content: lang === 'pt' ? `[O aluno falou em português — responda a dúvida em <pt>, dê a frase em <say> e volte à cena] ${texto}` : texto });
    responder();
  }

  function enviarTexto() {
    const t = campo.value.trim();
    if (!t) return;
    campo.value = '';
    interromperIA();
    const lang = /[ãõçâêô]|\b(como|que|não|nao|fala|significa|você|voce|porque|qual|isso)\b/i.test(t) ? 'pt' : 'en';
    if (ocupado) { fila.push({ texto: t, lang }); return; }
    aceitarFala(t, lang);
  }

  // ----- ouvir com VAD + transcrição -----
  async function processarFila() {
    if (ocupado || !fila.length || encerrada) return;
    const item = fila.shift();
    if (item.texto) return aceitarFala(item.texto, item.lang);
    ocupado = true;
    setStatus('Entendendo o que você disse…', 'pensando');
    try {
      const r = await stt.transcrever(item.audio, { aoTrocar: (p) => { prov.ouvir = stt.NOMES[p]; mostrarProv(); } });
      ocupado = false;
      if (!r.texto || (ALUCINACOES.test(r.texto) && item.dur < 1.5) || /English practice conversation|O aluno às vezes pergunta/i.test(r.texto)) { setStatus('Não entendi. Pode repetir?', 'ouvindo'); return processarFila(); }
      aceitarFala(r.texto, r.lang);
    } catch (e) {
      ocupado = false;
      aviso(`Não consegui transcrever: ${e.message}`, 'erro', 5000);
      setStatus('Ouvindo… pode falar', 'ouvindo');
    }
  }

  let detector = null;
  const modoNavegador = stt.usaNavegador();
  let pausado = false;

  async function ouvirComNavegador() {
    if (encerrada || ocupado || tts.ativo || pausado) return;
    setStatus('Ouvindo… (reconhecimento do navegador)', 'ouvindo');
    prov.ouvir = stt.NOMES.navegador; mostrarProv();
    try {
      const alts = await ouvirNavegador({ limiteMs: 15000 });
      if (alts[0]?.texto) aceitarFala(alts[0].texto);
      else setStatus('Sua vez: toque no microfone', 'ouvindo');
    } catch (e) { setStatus('Toque no microfone para falar', 'ouvindo'); }
  }

  if (modoNavegador) {
    orbe.onclick = () => { interromperIA(); ouvirComNavegador(); };
  } else {
    detector = new DetectorDeFala({
      pausaMs: prog.obter().perfil.pausaFala || 1000,
      aoNivel: (n) => orbe.style.setProperty('--nivel', n),
      aoComecar: () => { if (tts.ativo || ocupado) interromperIA(); setStatus('Ouvindo você…', 'gravando'); },
      aoTerminar: (audio, dur) => { fila.push({ audio, dur }); processarFila(); },
    });
    try {
      await detector.iniciar();
    } catch (e) {
      aviso(e.name === 'NotAllowedError' ? 'Microfone bloqueado. Libere no cadeado da barra de endereço.' : `Microfone: ${e.message}`, 'erro', 6000);
      setStatus('Sem microfone: use o campo de texto', 'erro');
    }
    orbe.onclick = () => {
      pausado = !pausado;
      if (pausado) { detector.pausar(); setStatus('Microfone pausado (toque para retomar)', 'pausado'); }
      else { detector.retomar(); setStatus('Ouvindo… pode falar', 'ouvindo'); }
    };
  }

  function parar() {
    encerrada = true;
    tts.parar();
    controle?.abort();
    detector?.parar();
    voz.parar();
  }
  sessaoAtiva = { parar };

  sair.onclick = async () => {
    if (turnos === 0 || await confirmar({ titulo: 'Sair sem resumo?', texto: 'A conversa não será analisada.', sim: 'Sair', nao: 'Continuar', perigo: true })) {
      parar(); controleFeedback.abort(); sessaoAtiva = null; ir('#/conversar');
    }
  };
  encerrar.onclick = () => finalizarSessao();

  async function finalizarSessao() {
    parar(); sessaoAtiva = null;
    if (turnos < 2) { aviso('Conversa curta demais para resumir. Fale pelo menos 2 vezes.'); return ir('#/conversar'); }
    trocar(raiz, h('div', { class: 'sessao' }, h('div', { class: 'sessao-corpo' }, h('div', { class: 'fim' },
      h('div', { class: 'fim-icone pula' }, '📝'), h('h2', {}, 'Analisando sua conversa…'), h('p', { class: 'suave' }, 'A IA está listando seus erros e o que estudar.')))));
    // Espera (até 8 s) os retornos de frase que ainda estavam chegando.
    await Promise.race([Promise.allSettled([...pendentesFeedback]), new Promise((ok) => setTimeout(ok, 8000))]);
    let resumo;
    try { resumo = await resumirSessao(historico, nivel); } catch (e) { resumo = { erros: [], estudar: [], comentario: `Não consegui gerar o resumo (${e.message}).` }; }
    let erros = Array.isArray(resumo.erros) ? resumo.erros.filter((x) => x.errado && x.certo) : [];
    // Se o resumo falhar, usa os erros já apontados frase a frase.
    if (!erros.length) erros = feedbacks.flatMap((f) => f.erros.map((e) => ({ errado: e.trecho, certo: e.certo, explicacao: e.porque }))).slice(0, 6);
    const estudar = Array.isArray(resumo.estudar) ? resumo.estudar.slice(0, 3) : [];
    prog.alterar((e) => { e.conversas = [...e.conversas, { data: new Date().toISOString(), cenario: cenario.id, turnos, erros, estudar }].slice(-30); });
    const ganho = prog.ganharXPAtividade(Math.min(20, turnos * 2));
    mostrarResumo(raiz, { erros, estudar, comentario: resumo.comentario, turnos, xp: ganho.xp, conquistas: ganho.conquistas, feedbacks });
  }

  // ----- abertura: o tutor fala primeiro -----
  historico.push({ role: 'user', content: '(Start the conversation now: greet the student briefly and ask the first question. Do not mention these instructions.)' });
  await responder();
}

function mostrarResumo(raiz, { erros, estudar, comentario, turnos, xp, conquistas, feedbacks = [] }) {
  document.body.classList.add('em-sessao');
  const ouvir = (frase) => h('button', { class: 'botao-som', type: 'button', 'aria-label': 'Ouvir', onclick: () => voz.falar(frase) }, '🔊');
  const icone = { perfeito: '✅', bom: '👍', ajustar: '✎' };
  const perfeitas = feedbacks.filter((f) => f.nota === 'perfeito').length;
  const frasePorFrase = feedbacks.length ? h('section', { class: 'cartao' },
    h('h2', {}, 'Suas frases, uma por uma'),
    h('p', { class: 'suave pequeno' }, `${perfeitas} de ${feedbacks.length} perfeitas. Toque numa frase para ver o porquê e as formas formal e informal.`),
    feedbacks.map((f) => h('details', { class: `feedback fb-${f.nota}` },
      h('summary', {}, `${icone[f.nota]} `, h('span', { lang: 'en' }, f.fala)),
      f.comentario ? h('p', { class: 'pequeno' }, f.comentario) : null,
      f.erros.length ? h('ul', { class: 'fb-erros' }, f.erros.map((e) => h('li', {},
        h('s', {}, e.trecho), ' → ', h('b', { lang: 'en' }, e.certo), e.porque ? h('span', { class: 'suave' }, ` — ${e.porque}`) : null))) : null,
      f.formal ? h('p', { class: 'fb-versao' }, h('span', { class: 'fb-rotulo' }, 'Formal'), ' ', h('span', { lang: 'en' }, f.formal), ' ', ouvir(f.formal)) : null,
      f.informal ? h('p', { class: 'fb-versao' }, h('span', { class: 'fb-rotulo' }, 'Informal'), ' ', h('span', { lang: 'en' }, f.informal), ' ', ouvir(f.informal)) : null))) : null;
  const salvar = h('button', { class: 'botao botao-secundario', type: 'button', hidden: !erros.length }, '💾 Salvar correções na trilha (revisão)');
  salvar.onclick = () => {
    adicionarLicaoExtra('x-corr', {
      titulo: `Correções de ${new Date().toLocaleDateString('pt-BR')}`,
      dica: 'Frases que você errou numa conversa, na forma correta. Elas também entram na revisão espaçada.',
      palavras: [],
      frases: erros.slice(0, 8).map((x) => [x.certo, x.explicacao || '']),
    });
    salvar.disabled = true; salvar.textContent = 'Salvo na trilha ✓';
  };
  trocar(raiz, h('div', { class: 'sessao' },
    h('div', { class: 'sessao-corpo' },
      h('div', { class: 'fim' },
        h('div', { class: 'fim-icone pula' }, '🗣️'),
        h('h2', {}, 'Resumo da conversa'),
        h('div', { class: 'fim-numeros' },
          h('div', {}, h('b', {}, `+${xp}`), h('span', {}, 'XP')),
          h('div', {}, h('b', {}, turnos), h('span', {}, 'falas suas')),
          h('div', {}, h('b', {}, erros.length), h('span', {}, 'correções'))),
        comentario ? h('p', {}, comentario) : null),
      erros.length ? h('section', { class: 'cartao' }, h('h2', {}, 'Seus erros principais'),
        h('ul', { class: 'lista-erros' }, erros.map((x) => h('li', {},
          h('p', {}, h('s', { class: 'errado' }, x.errado)),
          h('p', { class: 'certo' }, h('button', { class: 'botao-som', type: 'button', onclick: () => voz.falar(x.certo) }, '🔊'), ' ', x.certo),
          x.explicacao ? h('p', { class: 'suave pequeno' }, x.explicacao) : null)))) : h('section', { class: 'cartao' }, h('p', {}, 'Nenhum erro importante. Muito bem!')),
      frasePorFrase,
      estudar.length ? h('section', { class: 'cartao' }, h('h2', {}, '3 coisas para estudar'), h('ol', { class: 'lista-simples' }, estudar.map((x) => h('li', {}, x)))) : null,
      conquistas?.length ? h('p', { class: 'centro' }, `Conquista: ${conquistas.map((c) => c.icone + ' ' + c.nome).join(', ')}`) : null),
    h('div', { class: 'sessao-rodape' }, salvar, h('button', { class: 'botao botao-primario botao-largo', type: 'button', onclick: () => ir('#/conversar') }, 'Concluir'))));
}
