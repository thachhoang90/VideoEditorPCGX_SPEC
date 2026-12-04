// 2.4 D — sound effects made by code (no recorded file, nobody's copyright):
// filtered noise sweeps (whoosh / swoosh), enveloped sines with pitch glides
// (pop, click, tick), inharmonic bell partials (ding, cash), random blips
// (keyboard, sparkle). Deterministic: the same (kind, seed, length,
// brightness, sample rate) gives the same samples on every run, so the
// library preview, the timeline preview and the export play the same sound.
// Pure: no Web Audio, works in a worker.
import { mulberry32, type Rng } from '../core/rng';
import type { SfxKind } from '../core/types';

export interface SynthSpec {
  gen: SfxKind;
  seed: number;
  /** Seconds. */
  len: number;
  /** 0 = dark / low, 1 = bright / high. */
  bright: number;
}

/** Peak of every generated sound (−3 dBFS): leaves headroom for the mix. */
export const SFX_PEAK = 0.708;

const TAU = Math.PI * 2;

/** Biquad (RBJ cookbook) whose coefficients can change while it runs. */
class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  constructor(private readonly rate: number) {}
  set(type: 'bp' | 'lp' | 'hp', f: number, q: number): void {
    const w = (TAU * Math.min(f, this.rate * 0.45)) / this.rate;
    const cw = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    const a0 = 1 + al;
    let b0: number;
    let b1: number;
    let b2: number;
    if (type === 'bp') {
      b0 = al;
      b1 = 0;
      b2 = -al;
    } else if (type === 'lp') {
      b0 = (1 - cw) / 2;
      b1 = 1 - cw;
      b2 = (1 - cw) / 2;
    } else {
      b0 = (1 + cw) / 2;
      b1 = -(1 + cw);
      b2 = (1 + cw) / 2;
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - al) / a0;
  }
  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

const noise = (r: Rng) => r() * 2 - 1;
/** Random number in [a, b). */
const between = (r: Rng, a: number, b: number) => a + (b - a) * r();

/** Kind → a number mixed into the seed, so "pop 1" and "click 1" use different random streams. */
function kindSalt(kind: string): number {
  let h = 2166136261;
  for (let i = 0; i < kind.length; i++) h = Math.imul(h ^ kind.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Smooth bump: 0 at u = 0 and 1, maximum 1 at u = peak. */
function bump(u: number, peak: number): number {
  if (u <= 0 || u >= 1) return 0;
  const v = u < peak ? u / peak : 1 - (u - peak) / (1 - peak);
  return Math.sin((v * Math.PI) / 2) ** 2;
}

/** Filtered noise whose band centre glides from f0 to f1 (exponentially), with an envelope peaking at `peak`. */
function sweep(out: Float32Array, rate: number, r: Rng, f0: number, f1: number, q: number, peak: number, gain: number, flutter: number): void {
  const n = out.length;
  const bp = new Biquad(rate);
  const bp2 = new Biquad(rate);
  const ph1 = r() * TAU;
  const ph2 = r() * TAU;
  const fr1 = between(r, 5, 11);
  const fr2 = between(r, 13, 23);
  const curve = between(r, 0.8, 1.25);
  for (let i = 0; i < n; i++) {
    const u = i / n;
    if (i % 32 === 0) {
      const t = i / rate;
      const wob = 1 + flutter * (0.6 * Math.sin(TAU * fr1 * t + ph1) + 0.4 * Math.sin(TAU * fr2 * t + ph2));
      const f = f0 * Math.pow(f1 / f0, Math.pow(u, curve)) * wob;
      bp.set('bp', f, q);
      bp2.set('bp', f * 1.9, q * 1.4);
    }
    const x = noise(r);
    out[i] += gain * bump(u, peak) * (bp.run(x) + 0.35 * bp2.run(x));
  }
}

/** Sine with an exponential pitch glide and an exponential decay, added at sample `at`. */
function ping(out: Float32Array, rate: number, at: number, fStart: number, fEnd: number, glide: number, tau: number, amp: number, attack = 0.001): void {
  let ph = 0;
  const end = Math.min(out.length, at + Math.ceil(tau * 8 * rate));
  for (let i = Math.max(0, at); i < end; i++) {
    const t = (i - at) / rate;
    const f = fEnd + (fStart - fEnd) * Math.exp(-t / Math.max(1e-4, glide));
    ph += (TAU * f) / rate;
    const a = (t < attack ? t / attack : 1) * Math.exp(-t / tau);
    out[i] += amp * a * Math.sin(ph);
  }
}

/** Short noise burst through a band-pass filter, added at sample `at`. */
function burst(out: Float32Array, rate: number, r: Rng, at: number, f: number, q: number, tau: number, amp: number): void {
  const bp = new Biquad(rate);
  bp.set('bp', f, q);
  const end = Math.min(out.length, at + Math.ceil(tau * 7 * rate));
  for (let i = Math.max(0, at); i < end; i++) {
    const t = (i - at) / rate;
    out[i] += amp * Math.exp(-t / tau) * bp.run(noise(r)) * (t < 0.0005 ? t / 0.0005 : 1);
  }
}

/** Bell: inharmonic partials with their own decays (slightly detuned pairs beat a little). */
function bell(out: Float32Array, rate: number, r: Rng, at: number, f0: number, len: number, amp: number): void {
  const ratios = [1, 2.0, 2.76, 5.4, 8.93];
  const amps = [1, 0.45, 0.4, 0.2, 0.1];
  const decays = [0.42, 0.3, 0.22, 0.1, 0.06];
  for (let k = 0; k < ratios.length; k++) {
    const f = f0 * ratios[k] * between(r, 0.997, 1.003);
    if (f > rate * 0.45) continue;
    const tau = len * decays[k];
    ping(out, rate, at, f, f, 1, tau, amp * amps[k] * 0.6, 0.002);
    ping(out, rate, at, f * 1.0023, f * 1.0023, 1, tau, amp * amps[k] * 0.4, 0.002);
  }
}

function render(spec: SynthSpec, rate: number, out: Float32Array, r: Rng): void {
  const b = Math.min(1, Math.max(0, spec.bright));
  const n = out.length;
  switch (spec.gen) {
    case 'whoosh': {
      const f0 = (180 + 320 * b) * between(r, 0.85, 1.15);
      const f1 = (1400 + 4600 * b) * between(r, 0.85, 1.15);
      sweep(out, rate, r, f0, f1, 1.1, between(r, 0.5, 0.65), 1, 0.08);
      // low body: a wide band an octave under
      sweep(out, rate, r, f0 * 0.6, f1 * 0.35, 0.7, 0.55, 0.5, 0.04);
      break;
    }
    case 'swoosh-up':
    case 'swoosh-down': {
      const lo = (260 + 240 * b) * between(r, 0.9, 1.1);
      const hi = (2600 + 5000 * b) * between(r, 0.9, 1.1);
      const up = spec.gen === 'swoosh-up';
      sweep(out, rate, r, up ? lo : hi, up ? hi : lo, 3.2, up ? 0.72 : 0.28, 1.4, 0.05);
      // a faint tonal glide on top
      const tone = new Float32Array(n);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const u = i / n;
        const f = (up ? lo : hi) * Math.pow((up ? hi : lo) / (up ? lo : hi), u) * 0.5;
        ph += (TAU * f) / rate;
        tone[i] = 0.05 * bump(u, up ? 0.75 : 0.25) * Math.sin(ph);
      }
      for (let i = 0; i < n; i++) out[i] += tone[i];
      break;
    }
    case 'pop': {
      const f0 = (330 + 520 * b) * between(r, 0.9, 1.12);
      ping(out, rate, 0, f0 * between(r, 2, 2.6), f0, 0.012, spec.len / 5, 1, 0.0008);
      ping(out, rate, 0, f0 * 3, f0 * 2.02, 0.01, spec.len / 9, 0.18, 0.0008);
      burst(out, rate, r, 0, 1200 + 2000 * b, 0.8, 0.002, 0.6);
      break;
    }
    case 'click': {
      const f = (2200 + 2800 * b) * between(r, 0.9, 1.1);
      burst(out, rate, r, 0, f, 1.2, 0.0025, 1.6);
      ping(out, rate, 0, f * 1.1, f, 0.002, spec.len / 8, 0.5, 0.0003);
      ping(out, rate, Math.round(between(r, 0.006, 0.012) * rate), f * 0.6, f * 0.55, 0.002, spec.len / 12, 0.25, 0.0003);
      break;
    }
    case 'tick': {
      const f = (1500 + 2500 * b) * between(r, 0.93, 1.07);
      ping(out, rate, 0, f, f, 1, spec.len / 6, 1, 0.0004);
      ping(out, rate, 0, f * 2.71, f * 2.71, 1, spec.len / 12, 0.3, 0.0004);
      burst(out, rate, r, 0, f * 1.5, 1.5, 0.001, 0.8);
      break;
    }
    case 'type': {
      let t = between(r, 0.005, 0.03);
      while (t < spec.len - 0.03) {
        const at = Math.round(t * rate);
        const space = r() < 0.12;
        const amp = between(r, 0.55, 1);
        burst(out, rate, r, at, between(r, 1600, 3200) * (0.7 + 0.6 * b), 1.1, between(r, 0.004, 0.008), 1.4 * amp);
        ping(out, rate, at, space ? 150 : between(r, 190, 280), space ? 120 : 170, 0.004, space ? 0.022 : 0.011, (space ? 0.7 : 0.45) * amp);
        // key release: a second, quieter click
        burst(out, rate, r, at + Math.round(between(r, 0.03, 0.05) * rate), between(r, 2000, 4000), 1.4, 0.003, 0.35 * amp);
        t += between(r, 0.07, 0.17) * (space ? 1.4 : 1);
      }
      break;
    }
    case 'ding': {
      bell(out, rate, r, 0, (880 + 1100 * b) * between(r, 0.95, 1.05), spec.len, 1);
      break;
    }
    case 'cash': {
      // "ka": the drawer, then "ching": two bells, then coins
      burst(out, rate, r, 0, 2600 + 1500 * b, 0.9, 0.006, 1.6);
      burst(out, rate, r, Math.round(0.012 * rate), 900, 0.8, 0.01, 0.9);
      const at = Math.round(between(r, 0.035, 0.05) * rate);
      const f0 = (1900 + 900 * b) * between(r, 0.96, 1.04);
      bell(out, rate, r, at, f0, spec.len * 0.55, 0.8);
      bell(out, rate, r, at + Math.round(0.018 * rate), f0 * 1.335, spec.len * 0.5, 0.6);
      const coins = 6 + Math.floor(r() * 5);
      for (let k = 0; k < coins; k++) {
        const ct = Math.round(between(r, 0.06, Math.max(0.1, spec.len * 0.45)) * rate);
        const f = between(r, 4200, 7600);
        ping(out, rate, ct, f, f, 1, between(r, 0.008, 0.02), between(r, 0.12, 0.3), 0.0003);
      }
      break;
    }
    case 'sparkle': {
      const count = Math.round(10 + 16 * spec.len);
      for (let k = 0; k < count; k++) {
        const u = Math.pow(r(), 1.6); // denser at the start
        const at = Math.round(u * (spec.len - 0.05) * rate);
        const f = between(r, 2600, 5200) * (0.8 + 0.6 * b);
        ping(out, rate, at, f * 1.02, f, 0.01, between(r, 0.02, 0.06), between(r, 0.3, 1) * (1 - 0.7 * u), 0.002);
      }
      // airy shimmer
      const hp = new Biquad(rate);
      hp.set('hp', 6000, 0.7);
      for (let i = 0; i < n; i++) out[i] += 0.04 * bump(i / n, 0.2) * hp.run(noise(r));
      break;
    }
  }
}

/** Remove DC, soften the edges (no click), bring the peak to SFX_PEAK. */
function finish(out: Float32Array, rate: number): void {
  const n = out.length;
  if (!n) return;
  // one-pole high-pass at ~20 Hz (DC and sub rumble), then the exact mean away
  const a = Math.exp((-TAU * 20) / rate);
  let px = 0;
  let py = 0;
  for (let i = 0; i < n; i++) {
    const x = out[i];
    const y = a * (py + x - px);
    px = x;
    py = y;
    out[i] = y;
  }
  let mean = 0;
  for (let i = 0; i < n; i++) mean += out[i];
  mean /= n;
  for (let i = 0; i < n; i++) out[i] -= mean;
  const fin = Math.min(n >> 2, Math.round(0.001 * rate));
  const fout = Math.min(n >> 2, Math.round(0.006 * rate));
  for (let i = 0; i < fin; i++) out[i] *= i / fin;
  for (let i = 0; i < fout; i++) out[n - 1 - i] *= i / fout;
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) {
    const g = SFX_PEAK / peak;
    for (let i = 0; i < n; i++) out[i] *= g;
  }
}

/** Mono samples of a generated sound at `rate` Hz (length = round(len × rate)). */
export function synthSfx(spec: SynthSpec, rate: number): Float32Array {
  const n = Math.max(1, Math.round(spec.len * rate));
  const out = new Float32Array(n);
  const r = mulberry32((Math.imul(spec.seed >>> 0, 2654435761) ^ kindSalt(spec.gen)) >>> 0);
  render(spec, rate, out, r);
  finish(out, rate);
  return out;
}

const cache = new Map<string, Float32Array>();

/** synthSfx with a small cache (the same sound is often used several times). */
export function sfxSamples(spec: SynthSpec, rate: number): Float32Array {
  const key = `${spec.gen}|${spec.seed}|${spec.len}|${spec.bright}|${rate}`;
  let v = cache.get(key);
  if (!v) {
    v = synthSfx(spec, rate);
    if (cache.size > 64) cache.delete(cache.keys().next().value as string);
    cache.set(key, v);
  }
  return v;
}
