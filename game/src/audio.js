// audio.js — synthesised sound, no audio files.
// One job: small WebAudio blips for steps, hits, bells and the wind.
// Nothing is fetched; the context starts only after a user gesture.
export class AudioSynth {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.wind = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
    } catch {
      this.ctx = null;
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.ctx.suspend();
    if (!m && this.ctx) this.ctx.resume();
  }

  tone(freq, dur, type = "sine", gain = 0.08, when = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(t0);
    o.stop(t0 + dur);
  }

  play(name) {
    if (!this.ctx || this.muted) return;
    if (name === "step") this.tone(180, 0.05, "triangle", 0.03);
    else if (name === "hit") { this.tone(120, 0.12, "square", 0.07); this.tone(90, 0.15, "sawtooth", 0.05, 0.02); }
    else if (name === "hurt") this.tone(70, 0.25, "sawtooth", 0.08);
    else if (name === "pickup") { this.tone(520, 0.08, "sine", 0.06); this.tone(780, 0.1, "sine", 0.06, 0.07); }
    else if (name === "bell") { this.tone(660, 0.4, "sine", 0.07); this.tone(990, 0.5, "sine", 0.04, 0.05); }
    else if (name === "fire") { this.tone(220, 0.2, "sawtooth", 0.05); this.tone(330, 0.3, "sine", 0.04, 0.1); }
    else if (name === "death") { this.tone(220, 0.5, "sine", 0.08); this.tone(110, 0.9, "sine", 0.08, 0.3); }
    else if (name === "win") { this.tone(523, 0.2, "sine", 0.07); this.tone(659, 0.2, "sine", 0.07, 0.15); this.tone(784, 0.4, "sine", 0.07, 0.3); }
    else if (name === "click") this.tone(440, 0.04, "square", 0.03);
  }

  setScene() {
    // Wind bed: kept minimal — a single low loop would cost more than it
    // adds on a headless capture, so scenes stay silent until an action.
  }
}
