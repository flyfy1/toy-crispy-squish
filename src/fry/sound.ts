// Crispy Squish sounds, all synthesized: dry crackle ticks while the crust crazes, a crisp snap with a
// little crumble when a chunk comes off, a soft squelch from the filling, tiny ticks as chips land.
// Haptics ride along, throttled (Android; iOS ignores vibrate).
import { audio } from '../engine/AudioEngine'

let lastBuzz = 0
let touched = false
export function buzz(ms: number | number[], gap = 45) {
  const now = performance.now()
  if (!touched) return
  if (now - lastBuzz < gap) return
  lastBuzz = now
  try {
    navigator.vibrate?.(ms)
  } catch {
    /* not allowed */
  }
}

const r = (a: number, b: number) => a + Math.random() * (b - a)

export const sfx = {
  unlock: () => {
    touched = true
    audio.unlock()
  },
  /** a crack spreading: two or three very short dry clicks */
  crackle(p = 1) {
    const n = 2 + ((Math.random() * 2) | 0)
    for (let i = 0; i < n; i++)
      audio.noise({ filter: 'highpass', freq: r(3800, 6500), q: 0.7, dur: r(0.012, 0.026), gain: r(0.08, 0.18) * p, attack: 0.001, delay: i * r(0.006, 0.022) })
  },
  /** a chunk snapping off: a sharp snap, a short woody body, then crumbs */
  snap(size = 1) {
    audio.noise({ filter: 'bandpass', freq: r(2200, 3600), q: 1.1, dur: 0.05, gain: 0.42 * size, attack: 0.001 })
    audio.noise({ filter: 'lowpass', freq: r(700, 1000), freqEnd: 260, q: 0.9, dur: 0.07, gain: 0.22 * size, attack: 0.002 })
    for (let i = 0; i < 4; i++) audio.noise({ filter: 'highpass', freq: r(4500, 8000), q: 0.6, dur: r(0.008, 0.018), gain: r(0.05, 0.12), attack: 0.001, delay: r(0.02, 0.11) })
  },
  /** the filling, pressed: a soft low squelch */
  squelch(p = 1) {
    audio.noise({ filter: 'lowpass', freq: 520, freqEnd: 140, q: 3.2, dur: 0.22, gain: 0.16 * p, attack: 0.02 })
    audio.tone({ freq: 120, freqEnd: 85, type: 'sine', dur: 0.16, gain: 0.07 * p, attack: 0.02 })
  },
  /** a chip landing on the paper */
  tick() {
    audio.noise({ filter: 'highpass', freq: r(5000, 7500), q: 0.8, dur: 0.012, gain: r(0.03, 0.06), attack: 0.001 })
  },
  /** a fresh block set down on the paper */
  thump() {
    audio.noise({ filter: 'lowpass', freq: 380, freqEnd: 120, q: 1.2, dur: 0.12, gain: 0.25, attack: 0.004 })
    audio.noise({ filter: 'highpass', freq: 5200, q: 0.7, dur: 0.02, gain: 0.07, attack: 0.001, delay: 0.01 })
  },
}
