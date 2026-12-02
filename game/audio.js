// audio.js — every sound in Ember Circuit is synthesised live with WebAudio.
// No audio files are loaded; the engine hum, skid noise, countdown beeps, the
// checkpoint chime and the bassline are all oscillators and filtered noise.

export class RaceAudio {
  constructor() {
    this.ctx = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.skidSource = null;
    this.skidGain = null;
    this.musicTimer = null;
    this.musicOn = false;
    this.muted = false;
  }

  /** Create the audio context on the first user gesture (browser autoplay rule). */
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.startEngineLoop();
  }

  startEngineLoop() {
    const ctx = this.ctx;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 55;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;
    this.engineOsc.connect(filter).connect(this.engineGain).connect(ctx.destination);
    this.engineOsc.start();

    // Skid: looped white noise through a band-pass, gain driven by drifting.
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.skidSource = ctx.createBufferSource();
    this.skidSource.buffer = buffer;
    this.skidSource.loop = true;
    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 900;
    skidFilter.Q.value = 0.8;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    this.skidSource.connect(skidFilter).connect(this.skidGain).connect(ctx.destination);
    this.skidSource.start();
  }

  /** Called every frame: engine pitch follows speed, skid follows the slide. */
  update(speed, drifting, scraping, racing) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const norm = Math.min(1, Math.abs(speed) / 620);
    this.engineOsc.frequency.setTargetAtTime(52 + norm * 165, t, 0.08);
    this.engineGain.gain.setTargetAtTime(racing ? 0.05 + norm * 0.05 : 0.0, t, 0.1);
    const skid = drifting || scraping ? 0.06 : 0;
    this.skidGain.gain.setTargetAtTime(skid, t, 0.05);
  }

  beep(freq, seconds, type = 'sine', volume = 0.16) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + seconds);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + seconds);
  }

  countdownBeep(final) {
    this.beep(final ? 880 : 440, final ? 0.5 : 0.18, 'square', 0.12);
  }

  checkpointChime() {
    this.beep(660, 0.12);
    setTimeout(() => this.beep(990, 0.2), 90);
  }

  finishFanfare() {
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.beep(f, 0.35, 'triangle', 0.18), i * 130));
  }

  scrapeTick() {
    this.beep(180 + Math.random() * 120, 0.05, 'sawtooth', 0.05);
  }

  /** A simple driving bassline + hats, scheduled a bar at a time. */
  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    const bassNotes = [55, 55, 65.41, 49, 55, 55, 73.42, 65.41]; // A1 A1 C2 G1 ...
    let step = 0;
    const barMs = 240;
    this.musicTimer = setInterval(() => {
      if (this.muted || !this.ctx) return;
      const freq = bassNotes[step % bassNotes.length];
      this.beep(freq, 0.22, 'triangle', 0.07);
      if (step % 2 === 0) this.beep(5200, 0.03, 'square', 0.015);
      step++;
    }, barMs);
  }

  stopMusic() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
    this.musicOn = false;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) {
      const t = this.ctx.currentTime;
      if (this.engineGain) this.engineGain.gain.setTargetAtTime(0, t, 0.05);
      if (this.skidGain) this.skidGain.gain.setTargetAtTime(0, t, 0.05);
    }
    return this.muted;
  }
}
