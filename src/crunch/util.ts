// Small helpers shared by the crunch modules: seeded RNG, colour mixing, springs, geometry.

export type RNG = () => number

/** mulberry32: tiny seeded PRNG, so ?seed=<n> repeats every random choice. */
export function mulberry32(seed: number): RNG {
  let a = seed >>> 0 || 1
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const TAU = Math.PI * 2
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

export type RGB = [number, number, number]
export const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export const mixRGB = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
export const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`
export const mix = (a: string, b: string, t: number, alpha = 1) => css(mixRGB(hex(a), hex(b), t), alpha)

export const INK = '#40304A' // the shared shade colour of the spec

/** Damped spring on one scalar. k stiffness, d damping (per unit mass). */
export class Spring {
  v = 0
  constructor(
    public x: number,
    public target: number,
    public k: number,
    public d: number,
  ) {}
  step(dt: number) {
    let left = dt
    while (left > 1e-6) {
      const h = Math.min(left, 1 / 240)
      this.v += (this.k * (this.target - this.x) - this.d * this.v) * h
      this.x += this.v * h
      left -= h
    }
  }
  get still() {
    return Math.abs(this.v) < 1e-3 && Math.abs(this.target - this.x) < 1e-3
  }
}

export type P = { x: number; y: number }

export function polyArea(p: P[]) {
  let a = 0
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j].x + p[i].x) * (p[j].y - p[i].y)
  return Math.abs(a) / 2
}

export function polyCentroid(p: P[]): P {
  let a = 0
  let cx = 0
  let cy = 0
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const f = p[j].x * p[i].y - p[i].x * p[j].y
    a += f
    cx += (p[j].x + p[i].x) * f
    cy += (p[j].y + p[i].y) * f
  }
  a *= 0.5
  if (Math.abs(a) < 1e-12) return { x: p[0].x, y: p[0].y }
  return { x: cx / (6 * a), y: cy / (6 * a) }
}

/** Distance from point to segment ab. */
export function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax
  const dy = by - ay
  const l2 = dx * dx + dy * dy
  const t = l2 > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1) : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

export function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil(w))
  c.height = Math.max(1, Math.ceil(h))
  return c
}

export function pathPoly(ctx: CanvasRenderingContext2D, p: P[], s = 1, ox = 0, oy = 0) {
  ctx.moveTo(ox + p[0].x * s, oy + p[0].y * s)
  for (let i = 1; i < p.length; i++) ctx.lineTo(ox + p[i].x * s, oy + p[i].y * s)
  ctx.closePath()
}
