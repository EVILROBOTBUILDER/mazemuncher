/** Procedural WebAudio SFX — no audio files. */

export class Sfx {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  enabled = true

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    this.ctx = new AC()
    this.master = this.ctx.createGain()
    this.master.gain.value = this.enabled ? 0.5 : 0
    this.master.connect(this.ctx.destination)
  }

  setEnabled(on: boolean): void {
    this.enabled = on
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.02)
    }
  }

  private blip(type: OscillatorType, from: number, to: number, dur: number, vol: number, delay = 0): void {
    if (!this.ctx || !this.master || !this.enabled) return
    const t0 = this.ctx.currentTime + delay
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(from, t0)
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + dur)
    gain.gain.setValueAtTime(vol, t0)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    osc.connect(gain).connect(this.master)
    osc.start(t0)
    osc.stop(t0 + dur + 0.02)
  }

  private noise(dur: number, vol: number, freq: number, delay = 0): void {
    if (!this.ctx || !this.master || !this.enabled) return
    const t0 = this.ctx.currentTime + delay
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur))
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len)
    const src = this.ctx.createBufferSource()
    src.buffer = buffer
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = freq
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(vol, t0)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    src.connect(filter).connect(gain).connect(this.master)
    src.start(t0)
  }

  pellet(high: boolean): void {
    this.blip('square', high ? 660 : 520, high ? 700 : 560, 0.055, 0.1)
  }

  power(): void {
    const notes = [440, 554, 659, 880]
    notes.forEach((n, i) => this.blip('triangle', n, n * 1.2, 0.12, 0.18, i * 0.055))
    this.noise(0.2, 0.08, 1800)
  }

  death(): void {
    this.blip('sawtooth', 500, 60, 0.7, 0.22)
    this.blip('square', 260, 40, 0.55, 0.14, 0.12)
  }

  ghost(): void {
    this.blip('square', 300, 1200, 0.2, 0.14)
    this.blip('triangle', 1200, 1600, 0.14, 0.1, 0.12)
  }

  fruit(): void {
    this.blip('triangle', 784, 1046, 0.12, 0.16)
    this.blip('triangle', 1046, 1318, 0.14, 0.14, 0.1)
  }

  levelClear(): void {
    const notes = [523, 659, 784, 1047, 784, 1047, 1319]
    notes.forEach((n, i) => this.blip('triangle', n, n, 0.14, 0.19, i * 0.085))
  }

  ready(): void {
    this.blip('sine', 392, 784, 0.16, 0.16)
    this.blip('sine', 784, 784, 0.2, 0.14, 0.14)
  }

  click(): void {
    this.blip('square', 700, 940, 0.05, 0.08)
  }
}
