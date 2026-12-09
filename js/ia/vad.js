// =============================================================
// vad.js — detecção automática de fala (VAD), sem apertar botão.
// Escuta o microfone o tempo todo, aprende o ruído de fundo e:
//   • avisa quando você COMEÇA a falar (para interromper a IA);
//   • entrega o áudio quando você TERMINA (pausa de ~1 s).
// Enquanto a IA fala, exige voz mais forte e mais longa, para não
// confundir o som do alto-falante com a sua voz.
// =============================================================

import { reamostrar, TAXA_MODELO } from '../audio.js';

export class DetectorDeFala {
  constructor({ aoComecar, aoTerminar, aoNivel, pausaMs = 1000, maxSegundos = 30 } = {}) {
    this.cb = { aoComecar, aoTerminar, aoNivel };
    this.pausaMs = pausaMs;
    this.maxSegundos = maxSegundos;
    this.iaFalando = false;
    this.pausado = false;
    this.estado = 'silencio';
    this.ruido = 0.006;
  }

  async iniciar() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      // Aqui SIM ligamos os filtros: cancelamento de eco ajuda a não ouvir a própria IA.
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.ctx = new AudioContext();
    this.taxa = this.ctx.sampleRate;
    const fonte = this.ctx.createMediaStreamSource(this.stream);
    // ScriptProcessor é antigo, mas funciona em todos os Chrome (PC e Android).
    this.proc = this.ctx.createScriptProcessor(2048, 1, 1);
    const silencioso = this.ctx.createGain();
    silencioso.gain.value = 0;
    fonte.connect(this.proc);
    this.proc.connect(silencioso).connect(this.ctx.destination);

    const blocoSeg = 2048 / this.taxa;
    this.preRoll = [];                                   // ~0,4 s antes do início da fala
    const maxPre = Math.ceil(0.4 / blocoSeg);
    this.trecho = [];
    let acima = 0, abaixoMs = 0;

    this.proc.onaudioprocess = (ev) => {
      const x = ev.inputBuffer.getChannelData(0);
      let s = 0;
      for (let i = 0; i < x.length; i++) s += x[i] * x[i];
      const rms = Math.sqrt(s / x.length);
      this.cb.aoNivel?.(Math.min(1, rms * 8));
      if (this.pausado) return;
      const copia = new Float32Array(x);

      const fator = this.iaFalando ? 6 : 3;
      const limiar = Math.max(this.ruido * fator, this.iaFalando ? 0.03 : 0.012);
      const blocosParaComecar = Math.ceil((this.iaFalando ? 0.3 : 0.15) / blocoSeg);

      if (this.estado === 'silencio') {
        this.ruido = rms < limiar ? this.ruido * 0.97 + rms * 0.03 : this.ruido;
        this.preRoll.push(copia);
        if (this.preRoll.length > maxPre) this.preRoll.shift();
        acima = rms > limiar ? acima + 1 : 0;
        if (acima >= blocosParaComecar) {
          this.estado = 'fala';
          this.trecho = [...this.preRoll];
          this.preRoll = [];
          abaixoMs = 0;
          this.cb.aoComecar?.();
        }
      } else {
        this.trecho.push(copia);
        abaixoMs = rms < limiar * 0.8 ? abaixoMs + blocoSeg * 1000 : 0;
        const dur = this.trecho.length * blocoSeg;
        if (abaixoMs >= this.pausaMs || dur >= this.maxSegundos) this._fechar(dur - abaixoMs / 1000);
      }
    };
  }

  _fechar(durFala) {
    const total = this.trecho.reduce((n, b) => n + b.length, 0);
    const junto = new Float32Array(total);
    let o = 0;
    for (const b of this.trecho) { junto.set(b, o); o += b.length; }
    this.trecho = [];
    this.estado = 'silencio';
    if (durFala < 0.35) return; // tosse, clique: ignora
    this.cb.aoTerminar?.(reamostrar(junto, this.taxa, TAXA_MODELO), durFala);
  }

  /** Avisa o detector se a IA está falando (muda a sensibilidade). */
  definirIaFalando(v) { this.iaFalando = v; }
  pausar() { this.pausado = true; this.estado = 'silencio'; this.trecho = []; }
  retomar() { this.pausado = false; }

  parar() {
    try { this.proc?.disconnect(); } catch { /* já desligado */ }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
  }
}
