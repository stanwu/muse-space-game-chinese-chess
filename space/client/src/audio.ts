// All sound is synthesized live with WebAudio — no audio files.
// Structure follows the approved sample: each piece type has its own short
// motif played on selection, captures get a slash + metal clang + one short
// "ah" + thud, cannon captures get aim/fire/boom/"ah", check rings a gong,
// and the background music is an original pentatonic march, off by default.
// Winning plays an original ~3s 8-bit chiptune clear jingle (square-wave
// arpeggios, triangle bass, noise drums, coin-style sparkle ending);
// losing gets a short, low closing phrase instead.

import type { PieceType } from "./engine";

const MOTIFS: Record<PieceType, [number, number][]> = {
  K: [
    [392, 0],
    [523, 190],
    [659, 380],
  ],
  A: [
    [587, 0],
    [523, 150],
    [440, 300],
  ],
  E: [
    [330, 0],
    [392, 220],
    [330, 440],
  ],
  H: [
    [440, 0],
    [587, 120],
    [659, 240],
    [587, 380],
  ],
  R: [
    [262, 0],
    [330, 110],
    [392, 220],
    [523, 330],
  ],
  C: [
    [196, 0],
    [196, 160],
    [392, 320],
  ],
  P: [
    [440, 0],
    [440, 180],
  ],
};

const MEL = [
  587, 0, 440, 494, 587, 0, 659, 587, 494, 0, 440, 370, 440, 0, 0, 370,
  440, 0, 494, 587, 659, 0, 587, 494, 440, 370, 330, 370, 294, 0, 0, 0,
];
const BASS = [147, 110, 98, 110];
const STEP = 0.21;

export class GameAudio {
  sfxOn = true;
  musicOn = false;
  private ac: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private mStep = 0;
  private mNext = 0;
  private mTimer: ReturnType<typeof setInterval> | null = null;
  private fanfareGain: GainNode | null = null;
  private fanfareTimer: ReturnType<typeof setTimeout> | null = null;

  // Must be called from a user gesture at least once before sound plays.
  unlock(): void {
    this.audio();
  }

  private audio(): AudioContext | null {
    try {
      if (!this.ac) {
        const Ctor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!Ctor) return null;
        this.ac = new Ctor();
        this.sfxGain = this.ac.createGain();
        this.sfxGain.gain.value = 0.9;
        this.sfxGain.connect(this.ac.destination);
        this.musicGain = this.ac.createGain();
        this.musicGain.gain.value = 0.8;
        this.musicGain.connect(this.ac.destination);
      }
      if (this.ac.state === "suspended") void this.ac.resume();
      return this.ac;
    } catch {
      return null;
    }
  }

  private tone(
    f: number,
    dur: number,
    type: OscillatorType = "square",
    vol = 0.12,
    slideTo?: number,
    when?: number,
    dest?: GainNode,
  ): void {
    if (!this.sfxOn && !dest) return;
    const ac = this.audio();
    if (!ac || !this.sfxGain) return;
    try {
      const t = when ?? ac.currentTime;
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(dest ?? this.sfxGain);
      o.start(t);
      o.stop(t + dur + 0.02);
    } catch {
      /* audio is best-effort */
    }
  }

  private noiseHit(
    dur: number,
    freq: number,
    vol: number,
    type: BiquadFilterType = "lowpass",
    when?: number,
    dest?: GainNode,
  ): void {
    if (!this.sfxOn && !dest) return;
    const ac = this.audio();
    if (!ac || !this.sfxGain) return;
    try {
      const t = when ?? ac.currentTime;
      const len = Math.max(1, (ac.sampleRate * dur) | 0);
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.6);
      }
      const n = ac.createBufferSource();
      n.buffer = buf;
      const f = ac.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      const g = ac.createGain();
      g.gain.value = vol;
      n.connect(f);
      f.connect(g);
      g.connect(dest ?? this.sfxGain);
      n.start(t);
    } catch {
      /* audio is best-effort */
    }
  }

  click(): void {
    this.tone(660, 0.06, "square", 0.06, 440);
  }
  step(): void {
    this.tone(180, 0.08, "triangle", 0.12, 110);
    this.noiseHit(0.06, 500, 0.05);
  }
  aim(): void {
    this.tone(740, 0.05, "square", 0.07);
    setTimeout(() => this.tone(740, 0.05, "square", 0.07), 150);
  }
  fire(): void {
    this.noiseHit(0.35, 700, 0.4);
    this.tone(150, 0.3, "sine", 0.35, 45);
    this.tone(1250, 0.55, "sine", 0.03, 520);
  }
  boom(): void {
    this.noiseHit(0.6, 380, 0.55);
    this.tone(110, 0.55, "sine", 0.45, 38);
    this.noiseHit(0.25, 2400, 0.12, "highpass");
  }
  thud(): void {
    this.tone(85, 0.18, "sine", 0.3, 42);
    this.noiseHit(0.12, 300, 0.15);
  }
  check(): void {
    this.tone(196, 0.9, "sine", 0.18);
    this.tone(294, 0.9, "sine", 0.11);
    this.tone(392, 0.7, "sine", 0.05);
    setTimeout(() => this.thud(), 120);
  }
  // ---- win / lose fanfare (orchestral, synthesized) ----
  // Everything routes through one fanfare bus so reset/undo/SFX-off can cut
  // it cleanly, and the background music ducks underneath while it plays.
  private beginFanfare(
    duration: number,
  ): { ac: AudioContext; bus: GainNode; t0: number } | null {
    if (!this.sfxOn) return null;
    const ac = this.audio();
    if (!ac || !this.sfxGain) return null;
    this.stopFanfare();
    const bus = ac.createGain();
    bus.gain.value = 0.9;
    bus.connect(this.sfxGain);
    this.fanfareGain = bus;
    if (this.musicOn && this.musicGain) {
      const now = ac.currentTime;
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setTargetAtTime(0.16, now, 0.18);
    }
    this.fanfareTimer = setTimeout(() => {
      if (this.fanfareGain === bus) {
        this.fanfareGain = null;
        this.fanfareTimer = null;
        this.restoreMusic();
      }
    }, duration * 1000 + 300);
    return { ac, bus, t0: ac.currentTime + 0.05 };
  }

  private restoreMusic(): void {
    if (!this.ac || !this.musicGain || !this.musicOn) return;
    const now = this.ac.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setTargetAtTime(0.8, now, 0.3);
  }

  stopFanfare(): void {
    if (this.fanfareTimer) clearTimeout(this.fanfareTimer);
    this.fanfareTimer = null;
    const bus = this.fanfareGain;
    this.fanfareGain = null;
    if (bus && this.ac) {
      try {
        const now = this.ac.currentTime;
        bus.gain.cancelScheduledValues(now);
        bus.gain.setValueAtTime(bus.gain.value, now);
        bus.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
        setTimeout(() => {
          try {
            bus.disconnect();
          } catch {
            /* already gone */
          }
        }, 220);
      } catch {
        /* audio is best-effort */
      }
    }
    this.restoreMusic();
  }

  // Victory clear jingle, 8-bit style, original melody as auditioned and
  // approved: square-wave lead at 0.145s per step over triangle bass and
  // noise drums, ending on a high arpeggio with sparkle notes on top.
  win(): void {
    const fan = this.beginFanfare(4.3);
    if (!fan) return;
    const { bus, t0 } = fan;
    const at = (s: number) => t0 + s;
    const step = 0.145;

    const lead = [
      523.25, 659.25, 783.99, 1046.5, 987.77, 783.99, 659.25, 783.99,
      880, 698.46, 587.33, 698.46, 783.99, 659.25, 587.33, 659.25,
      523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98,
    ];
    lead.forEach((f, i) => {
      this.tone(f, 0.19, "square", 0.085, undefined, at(i * step), bus);
      this.tone(f / 2, 0.13, "square", 0.028, undefined, at(i * step), bus);
    });

    // Triangle bass, two steps per note, following the harmony.
    const bass = [
      130.81, 98, 164.81, 98, 146.83, 87.31, 98, 130.81, 130.81, 98, 130.81,
    ];
    bass.forEach((f, i) => {
      this.tone(f, 0.27, "triangle", 0.16, undefined, at(i * step * 2), bus);
    });

    // Noise drums: hats on odd steps, snare and kick on phrase beats.
    for (let i = 1; i < lead.length; i += 2) {
      this.noiseHit(0.03, 7000, 0.028, "highpass", at(i * step), bus);
    }
    for (const i of [4, 12, 20]) {
      this.noiseHit(0.09, 1800, 0.055, "bandpass", at(i * step), bus);
    }
    for (const i of [0, 4, 8, 12, 16]) {
      this.tone(150, 0.14, "sine", 0.17, 52, at(i * step), bus);
    }

    // Ending arpeggio + high sparkle.
    const endAt = lead.length * step;
    [1046.5, 1318.5, 1567.98, 2093].forEach((f, i) => {
      this.tone(f, 0.55, "square", 0.07, undefined, at(endAt + i * 0.085), bus);
    });
    this.tone(130.81, 0.9, "triangle", 0.17, undefined, at(endAt), bus);
    this.tone(150, 0.18, "sine", 0.2, 50, at(endAt), bus);
    this.noiseHit(0.12, 1800, 0.05, "bandpass", at(endAt), bus);
    this.tone(2637, 0.4, "square", 0.04, undefined, at(endAt + 0.38), bus);
    this.tone(3520, 0.45, "square", 0.032, undefined, at(endAt + 0.52), bus);
  }

  // Defeat: short and low — three descending square notes over a dark
  // triangle bass, closing on a held low tone. ~1.9s.
  lose(): void {
    const fan = this.beginFanfare(1.9);
    if (!fan) return;
    const { bus, t0 } = fan;
    const at = (s: number) => t0 + s;
    this.tone(110, 0.5, "triangle", 0.13, undefined, at(0), bus);
    this.tone(220, 0.34, "square", 0.065, undefined, at(0.05), bus);
    this.tone(174.61, 0.34, "square", 0.06, undefined, at(0.42), bus);
    this.tone(87.31, 0.5, "triangle", 0.12, undefined, at(0.42), bus);
    this.tone(146.83, 0.95, "square", 0.065, undefined, at(0.79), bus);
    this.tone(73.42, 1.0, "triangle", 0.14, undefined, at(0.79), bus);
    this.tone(110, 0.3, "sine", 0.14, 48, at(0.79), bus);
    this.noiseHit(0.16, 500, 0.05, "lowpass", at(0.79), bus);
  }
  motif(t: PieceType): void {
    for (const [f, delay] of MOTIFS[t]) {
      setTimeout(() => {
        this.tone(f, 0.42, "triangle", 0.17);
        this.tone(f * 2, 0.16, "square", 0.035);
        this.tone(f * 3, 0.07, "sine", 0.02);
      }, delay);
    }
    if (t === "C") {
      setTimeout(() => {
        this.noiseHit(0.12, 500, 0.12);
        this.tone(98, 0.18, "sine", 0.16, 55);
      }, 330);
    }
    if (t === "H") setTimeout(() => this.noiseHit(0.07, 900, 0.06), 120);
  }
  private clang(): void {
    [1568, 2093, 2637, 3520].forEach((f, i) => {
      this.tone(f, 0.38 - i * 0.06, "triangle", 0.09 - i * 0.018);
    });
    this.noiseHit(0.08, 5200, 0.07, "highpass");
  }
  // Death cry: one short "ah", pitch varies slightly each time.
  scream(): void {
    const b = 660 + Math.random() * 140;
    this.tone(b, 0.26, "sawtooth", 0.09, b * 0.7);
    this.tone(b * 2, 0.22, "square", 0.024, b * 1.4);
    this.tone(b * 0.5, 0.26, "triangle", 0.05, b * 0.35);
    this.noiseHit(0.12, 1400, 0.03, "bandpass");
  }
  capture(): void {
    this.noiseHit(0.18, 3200, 0.17, "highpass");
    this.tone(900, 0.16, "sawtooth", 0.045, 240);
    setTimeout(() => this.clang(), 70);
    setTimeout(() => this.scream(), 150);
    setTimeout(() => this.thud(), 440);
  }
  cannonSeq(): void {
    this.aim();
    setTimeout(() => this.fire(), 320);
    setTimeout(() => this.boom(), 920);
    setTimeout(() => this.scream(), 1000);
    setTimeout(() => this.thud(), 1520);
  }

  private pluck(f: number, t: number, vol: number): void {
    const ac = this.ac;
    if (!ac || !this.musicGain) return;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = "triangle";
    o.frequency.value = f;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g);
    g.connect(this.musicGain);
    o.start(t);
    o.stop(t + 0.42);
    const o2 = ac.createOscillator();
    const g2 = ac.createGain();
    o2.type = "square";
    o2.frequency.value = f * 2;
    g2.gain.setValueAtTime(vol * 0.22, t);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o2.connect(g2);
    g2.connect(this.musicGain);
    o2.start(t);
    o2.stop(t + 0.14);
  }
  private kick(t: number): void {
    const ac = this.ac;
    if (!ac || !this.musicGain) return;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(125, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g);
    g.connect(this.musicGain);
    o.start(t);
    o.stop(t + 0.18);
  }
  private gong(t: number): void {
    const ac = this.ac;
    if (!ac || !this.musicGain) return;
    for (const f of [196, 294]) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.05, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
      o.connect(g);
      g.connect(this.musicGain);
      o.start(t);
      o.stop(t + 1.32);
    }
  }
  private schedStep(s: number, t: number): void {
    if (!this.musicGain) return;
    const f = MEL[s] ?? 0;
    if (f) this.pluck(f, t, 0.16);
    if (s % 8 === 0) {
      this.pluck(BASS[(s / 8) | 0] ?? 147, t, 0.2);
      this.kick(t);
    }
    if (s === 0) this.gong(t);
    if (s % 4 === 2) this.kick(t);
    if (s % 2 === 1) this.noiseHit(0.04, 6500, 0.028, "highpass", t, this.musicGain);
    if (s % 8 === 6) this.tone(740, 0.05, "square", 0.045, undefined, t, this.musicGain);
  }
  musicStart(): void {
    const ac = this.audio();
    if (!ac || !this.musicGain) return;
    this.musicStop();
    this.musicOn = true;
    this.musicGain.gain.value = 0.8;
    this.mStep = 0;
    this.mNext = ac.currentTime + 0.06;
    this.mTimer = setInterval(() => {
      if (!this.ac) return;
      while (this.mNext < this.ac.currentTime + 0.28) {
        this.schedStep(this.mStep, this.mNext);
        this.mStep = (this.mStep + 1) % 32;
        this.mNext += STEP;
      }
    }, 90);
  }
  musicStop(): void {
    this.musicOn = false;
    if (this.mTimer) clearInterval(this.mTimer);
    this.mTimer = null;
    if (this.musicGain) this.musicGain.gain.value = 0;
  }
}
