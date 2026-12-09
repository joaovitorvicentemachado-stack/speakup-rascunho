// =============================================================
// audio.js — captura do microfone e preparo do áudio para o modelo.
// Saída padrão: Float32Array mono a 16 kHz (o que modelos wav2vec2 esperam).
// Não sabe nada sobre modelos nem sobre a interface.
// =============================================================

export const TAXA_MODELO = 16000;

/** Grava do microfone. Uso: await g.iniciar(nivel => ...); const r = await g.parar(); */
export class Gravador {
  constructor({ limiteSegundos = 3 } = {}) {
    this.limiteSegundos = limiteSegundos;
    this.gravando = false;
  }

  async iniciar(aoMudarNivel) {
    // Desligamos os "filtros" do navegador: eles alteram o som da vogal,
    // e aqui queremos o som mais fiel possível.
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true },
    });
    this.ctx = new AudioContext();
    const fonte = this.ctx.createMediaStreamSource(this.stream);
    const analisador = this.ctx.createAnalyser();
    analisador.fftSize = 1024;
    fonte.connect(analisador);
    const buf = new Float32Array(analisador.fftSize);
    const medir = () => {
      if (!this.gravando) return;
      analisador.getFloatTimeDomainData(buf);
      let soma = 0;
      for (const v of buf) soma += v * v;
      aoMudarNivel?.(Math.min(1, Math.sqrt(soma / buf.length) * 6));
      this.raf = requestAnimationFrame(medir);
    };

    // "concluido" resolve quando a gravação termina (por toque ou pelo limite).
    this.concluido = new Promise((ok, falha) => { this._ok = ok; this._falha = falha; });
    this.partes = [];
    this.recorder = new MediaRecorder(this.stream);
    this.recorder.ondataavailable = (e) => e.data.size && this.partes.push(e.data);
    this.terminou = new Promise((ok) => (this.recorder.onstop = ok));
    this.recorder.start();
    this.gravando = true;
    medir();
    // Para sozinho depois do limite (uma palavra cabe com folga em 3 s).
    this.timer = setTimeout(() => this.parar(), this.limiteSegundos * 1000);
  }

  async parar() {
    if (!this.gravando) return this.resultado;
    this.gravando = false;
    clearTimeout(this.timer);
    cancelAnimationFrame(this.raf);
    try {
      this.recorder.stop();
      await this.terminou;
      this.stream.getTracks().forEach((t) => t.stop());
      await this.ctx.close();
      const blob = new Blob(this.partes, { type: this.recorder.mimeType || 'audio/webm' });
      const amostras = await blobPara16k(blob);
      this.resultado = { blob, amostras: cortarSilencio(amostras), qualidade: qualidade(amostras) };
      this._ok(this.resultado);
    } catch (e) {
      this._falha(e);
    }
    return this.concluido;
  }
}

/** Converte qualquer áudio (webm, ogg, mp3, wav…) em Float32 mono 16 kHz. */
export async function blobPara16k(blob) {
  const dados = await blob.arrayBuffer();
  const ctx = new AudioContext();
  let original;
  try { original = await ctx.decodeAudioData(dados); } finally { ctx.close(); }
  const quadros = Math.max(1, Math.ceil(original.duration * TAXA_MODELO));
  // OfflineAudioContext com 1 canal já mistura estéreo → mono e reamostra.
  const off = new OfflineAudioContext(1, quadros, TAXA_MODELO);
  const src = off.createBufferSource();
  src.buffer = original;
  src.connect(off.destination);
  src.start();
  const r = await off.startRendering();
  return r.getChannelData(0).slice();
}

/** Remove silêncio do começo e do fim (deixa 150 ms de margem). Acelera o modelo. */
export function cortarSilencio(x, taxa = TAXA_MODELO) {
  const q = Math.round(taxa * 0.02); // janelas de 20 ms
  const energias = [];
  for (let i = 0; i < x.length; i += q) {
    let s = 0;
    const fim = Math.min(x.length, i + q);
    for (let j = i; j < fim; j++) s += x[j] * x[j];
    energias.push(Math.sqrt(s / (fim - i)));
  }
  const pico = Math.max(...energias, 0);
  if (pico < 0.003) return x; // só silêncio: devolve como está
  const limiar = Math.max(0.004, pico * 0.08);
  const ini = energias.findIndex((e) => e > limiar);
  const fim = energias.length - 1 - [...energias].reverse().findIndex((e) => e > limiar);
  const margem = Math.round(taxa * 0.15);
  return x.slice(Math.max(0, ini * q - margem), Math.min(x.length, (fim + 1) * q + margem));
}

/** true se o áudio tem algo além de silêncio. */
export function temVoz(x) {
  let pico = 0;
  for (const v of x) pico = Math.max(pico, Math.abs(v));
  return pico > 0.02;
}

/**
 * Mede a qualidade da gravação: tempo de fala, relação sinal/ruído e saturação.
 * Usado para avisar "ambiente barulhento" ou "áudio curto demais".
 */
export function qualidade(x, taxa = TAXA_MODELO) {
  const q = Math.round(taxa * 0.02);
  const e = [];
  let pico = 0;
  for (let i = 0; i < x.length; i += q) {
    let s = 0;
    const fim = Math.min(x.length, i + q);
    for (let j = i; j < fim; j++) { s += x[j] * x[j]; pico = Math.max(pico, Math.abs(x[j])); }
    e.push(Math.sqrt(s / Math.max(1, fim - i)));
  }
  if (!e.length) return { falaSeg: 0, snrDb: 0, pico: 0, avisos: ['Nenhum áudio gravado.'] };
  const ord = [...e].sort((a, b) => a - b);
  const ruido = Math.max(1e-4, ord[Math.floor(ord.length * 0.1)]);
  const fala = ord[Math.floor(ord.length * 0.9)];
  const limiar = Math.max(ruido * 3, 0.01);
  const falaSeg = e.filter((v) => v > limiar).length * 0.02;
  const snrDb = 20 * Math.log10(fala / ruido);
  const avisos = [];
  if (falaSeg < 0.25) avisos.push('Áudio curto demais: fale a palavra inteira, sem pressa.');
  if (snrDb < 12) avisos.push('Ambiente barulhento: o resultado pode não ser confiável. Tente num lugar mais silencioso.');
  if (pico > 0.98) avisos.push('Som estourado: afaste um pouco o microfone.');
  if (pico < 0.03) avisos.push('Volume muito baixo: fale mais perto do microfone.');
  return { falaSeg: +falaSeg.toFixed(2), snrDb: Math.round(snrDb), pico: +pico.toFixed(2), avisos };
}

/** Reamostra (interpolação linear) — usado pelo detector de fala contínuo. */
export function reamostrar(x, de, para = TAXA_MODELO) {
  if (de === para) return x;
  const r = de / para;
  const n = Math.floor(x.length / r);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * r, i0 = Math.floor(p), f = p - i0;
    y[i] = (x[i0] || 0) * (1 - f) + (x[i0 + 1] || 0) * f;
  }
  return y;
}

/** Float32 mono → arquivo WAV 16-bit (para enviar ao Whisper da Groq). */
export function paraWav(x, taxa = TAXA_MODELO) {
  const buf = new ArrayBuffer(44 + x.length * 2);
  const v = new DataView(buf);
  const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); txt(8, 'WAVE'); txt(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, taxa, true); v.setUint32(28, taxa * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  txt(36, 'data'); v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 0x7fff, true);
  return new Blob([buf], { type: 'audio/wav' });
}
