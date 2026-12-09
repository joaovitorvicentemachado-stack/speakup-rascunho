// =============================================================
// sons.js — os sons mais difíceis para brasileiros, com palavras de
// treino, pares mínimos e instruções de boca/língua em português.
// As instruções são fixas (offline, sem IA). A IA só complementa
// quando você pede "Explicar com IA".
// =============================================================

export const SONS = [
  {
    id: 'i-ih', nome: '/ɪ/ curto × /iː/ longo', exemplo: 'ship × sheep', fonemas: ['ɪ', 'i'],
    palavras: ['ship', 'sheep', 'bit', 'beat', 'live', 'leave', 'fill', 'feel', 'sit', 'seat', 'it', 'eat'],
    frases: ['Sit in this seat.', 'I live here and I will not leave.', 'This is my ship.'],
    pares: [['ship', 'sheep'], ['bit', 'beat'], ['live', 'leave'], ['fill', 'feel'], ['sit', 'seat'], ['it', 'eat']],
    dica: '/iː/ (sheep) é o "i" do português, mais longo e com os lábios esticados num sorriso. /ɪ/ (ship) é curto e relaxado: a língua desce um pouco, quase um "ê" fechado, sem esticar os lábios.',
  },
  {
    id: 'th', nome: '"th" — /θ/ e /ð/', exemplo: 'think × sink', fonemas: ['θ', 'ð'],
    palavras: ['think', 'three', 'thank', 'mouth', 'the', 'this', 'mother', 'they', 'thing', 'with'],
    frases: ['Thank you, I think so.', 'This is my mother.', 'Three things are on the table.'],
    pares: [['think', 'sink'], ['three', 'tree'], ['thank', 'tank'], ['they', 'day'], ['then', 'den'], ['mouth', 'mouse']],
    dica: 'Coloque a ponta da língua entre os dentes (ou encostada atrás dos dentes de cima) e sopre. Sem vibrar a garganta é /θ/ (think); vibrando é /ð/ (this). Não troque por "t", "f", "s" nem "d".',
  },
  {
    id: 'ae', nome: '/æ/ (cat)', exemplo: 'bad × bed', fonemas: ['æ'],
    palavras: ['cat', 'bad', 'man', 'hat', 'back', 'apple', 'black', 'have', 'happy', 'bag'],
    frases: ['The black cat is happy.', 'I have a bad bag.'],
    pares: [['bad', 'bed'], ['man', 'men'], ['had', 'head'], ['sad', 'said'], ['pan', 'pen']],
    dica: 'Abra bem a boca, como se fosse falar "é", mas com a mandíbula mais baixa e os cantos da boca puxados para os lados. Fica entre o "é" e o "á".',
  },
  {
    id: 'schwa', nome: 'Schwa /ə/ (vogal fraca)', exemplo: 'about, banana', fonemas: ['ə'],
    palavras: ['about', 'banana', 'problem', 'today', 'computer', 'accountant', 'support', 'again'],
    frases: ['I need a banana today.', 'There is a problem with the computer.'],
    pares: [],
    dica: 'Nas sílabas fracas a vogal vira um "ã" rápido e relaxado, quase sumindo: "a-BOUT" soa "ã-BAUT". Não pronuncie todas as vogais com a mesma força.',
  },
  {
    id: 'final', nome: 'Consoante no final (sem "i")', exemplo: 'big, not "bigui"', fonemas: ['epentese'],
    palavras: ['big', 'good', 'book', 'cup', 'stop', 'black', 'work', 'desk', 'bag', 'help'],
    frases: ['I need a big cup.', 'Stop and help me with this book.'],
    pares: [],
    dica: 'Termine a palavra na consoante: feche a boca no "g" de "big" e pare. Não solte o "i" no final ("bigui", "booki"). Se precisar, segure a posição da consoante sem soltar ar.',
  },
  {
    id: 'ed', nome: 'Terminação -ed', exemplo: 'worked = "workt"', fonemas: ['ed'],
    palavras: ['worked', 'played', 'wanted', 'stopped', 'liked', 'needed', 'visited', 'walked', 'asked', 'called'],
    frases: ['I worked and walked a lot.', 'She visited and played with us.'],
    pares: [['walk', 'walked'], ['play', 'played'], ['work', 'worked']],
    dica: 'O "-ed" só vira sílaba depois de "t" ou "d" (wanted, needed = "id"). Depois de sons surdos (k, p, s, sh, ch) soa "t": worked = "workt". Nos outros casos soa "d": played = "pleid". Nunca "work-édi".',
  },
  {
    id: 'h-r', nome: '/h/ × /r/ (hat × rat)', exemplo: 'head × red', fonemas: ['h', 'r'],
    palavras: ['hat', 'rat', 'house', 'red', 'head', 'right', 'help', 'run', 'hot', 'road'],
    frases: ['Run to the red house.', 'Help me with the right hat.'],
    pares: [['hat', 'rat'], ['head', 'red'], ['hide', 'ride'], ['hot', 'rot']],
    dica: 'O "h" inglês é só um sopro leve, como embaçar um espelho. O "r" inicial inglês NÃO é o "r" de "rato": enrole levemente a ponta da língua para trás, sem encostar no céu da boca, e arredonde os lábios.',
  },
  {
    id: 'uh-uw', nome: '/ʊ/ curto × /uː/ longo', exemplo: 'full × fool', fonemas: ['ʊ', 'u'],
    palavras: ['full', 'fool', 'pull', 'pool', 'look', 'book', 'good', 'food', 'foot', 'boot'],
    frases: ['The pool is full.', 'Look at this good book.'],
    pares: [['full', 'fool'], ['pull', 'pool'], ['look', 'Luke'], ['foot', 'boot']],
    dica: '/uː/ (fool) é o "u" do português, longo e com lábios bem arredondados. /ʊ/ (full) é curto e relaxado, lábios menos arredondados, quase um "ô" fechado.',
  },
];

export const somPorId = (id) => SONS.find((s) => s.id === id);
