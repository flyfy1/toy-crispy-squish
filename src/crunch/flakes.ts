// Wax chips: paper-thin, curved, matte pastel pieces of the shell. Most stay stuck around the press, curling up
// like peeling paint (drawn by the ball); a few pop off, fall short and settle flat on the mat (this file).
// Positions are in ball units (R = 1, origin at the ball centre) so the physics does not depend on screen size.
import { INK, type P, type RNG, TAU, clamp, mix } from './util'

export interface Chip {
  poly: P[] // CSS px around the chip's centroid
  base: string
  under: string // the inner side, stained by the filling
  axis: number // direction of the curl (radians): shading runs across it
}

/** Fill a chip: a gradient across the curl (lit edge, body, the concave inner shadow), a translucent rim. */
export function paintChip(g: CanvasRenderingContext2D, c: Chip, back: boolean, lit = 0) {
  const poly = c.poly
  let ext = 0
  for (const p of poly) ext = Math.max(ext, Math.hypot(p.x, p.y))
  const ax = Math.cos(c.axis) * ext
  const ay = Math.sin(c.axis) * ext
  g.beginPath()
  g.moveTo(poly[0].x, poly[0].y)
  for (let i = 1; i < poly.length; i++) g.lineTo(poly[i].x, poly[i].y)
  g.closePath()
  const gr = g.createLinearGradient(-ax, -ay, ax, ay)
  const col = back ? c.under : c.base
  gr.addColorStop(0, mix(col, '#FFFFFF', 0.34 + lit))
  gr.addColorStop(0.45, mix(col, '#FFFFFF', 0.12 + lit * 0.5))
  gr.addColorStop(1, mix(col, INK, 0.16))
  g.fillStyle = gr
  g.fill()
  // thin wax lets light through at the edge
  g.lineWidth = 1
  g.lineJoin = 'round'
  g.strokeStyle = mix(col, '#FFFFFF', 0.6, 0.75)
  g.stroke()
}

export interface Flake {
  chip: Chip | null // null for a crumb
  color: string
  tri: number[] // crumb triangle, CSS px around 0
  x: number
  y: number
  vx: number
  vy: number
  th: number
  w: number
  ph: number
  wp: number
  land: number
  stage: 0 | 1 | 2 // falling, bounced, sliding
  slide: number
  flat: number
  back: boolean
  ball: number
}

export interface FlakeWorld {
  fly: Flake[]
  backCanvas: HTMLCanvasElement | null
  frontCanvas: HTMLCanvasElement | null
  rested: number
  landTicks: number
}

export const newWorld = (): FlakeWorld => ({ fly: [], backCanvas: null, frontCanvas: null, rested: 0, landTicks: 0 })
export const MAX_AIRBORNE = 15
export const airborne = (wd: FlakeWorld) => wd.fly.reduce((n, f) => n + (f.chip && f.stage < 2 ? 1 : 0), 0)

const G = 5.5

export function stepFlakes(wd: FlakeWorld, dt: number, rnd: RNG, stamp: (f: Flake) => void) {
  for (let i = wd.fly.length - 1; i >= 0; i--) {
    const f = wd.fly[i]
    if (f.stage < 2) {
      f.vy += G * dt
      // paper-thin: air drag keeps them from sailing far
      f.vx *= Math.exp(-1.5 * dt)
      f.x += f.vx * dt
      f.y += f.vy * dt
      f.th += f.w * dt
      f.ph += f.wp * dt
      if (f.vy > 0 && f.y >= f.land) {
        // never come to rest inside the ball's silhouette on the back band (it would vanish behind it)
        if (f.stage === 0 && f.land < 1.02 && Math.abs(f.x) < Math.sqrt(Math.max(0, 1 - f.land * f.land)) + 0.08) {
          f.land = 1.02 + rnd() * 0.2
          continue
        }
        f.y = f.land
        if (f.stage === 0 && f.chip) {
          f.stage = 1
          f.vy = -f.vy * 0.15
          f.vx *= 0.4
          f.w *= 0.3
          wd.landTicks++
        } else {
          f.stage = 2
          f.vy = 0
          const dist = 0.02 + rnd() * 0.06
          const dir = Math.sign(f.vx) || 1
          f.vx = dir * Math.max(Math.abs(f.vx), 0.25)
          f.slide = (f.vx * f.vx) / (2 * dist)
        }
      }
    } else {
      const sp = Math.abs(f.vx)
      const nsp = Math.max(0, sp - f.slide * dt)
      f.x += Math.sign(f.vx) * (sp + nsp) * 0.5 * dt
      f.vx = Math.sign(f.vx) * nsp
      f.w *= Math.exp(-10 * dt)
      f.th += f.w * dt
      if (nsp <= 0.01) {
        f.flat = 1
        stamp(f)
        wd.fly.splice(i, 1)
        wd.rested++
        continue
      }
    }
    if (f.stage >= 1) f.flat = clamp(f.flat + dt / 0.1, 0, 1)
  }
}

/** Draw one flake at screen position (CSS px). */
export function drawFlake(g: CanvasRenderingContext2D, f: Flake, sx: number, sy: number, shadow: boolean) {
  const flat = f.flat
  const yScale = 1 - 0.5 * flat
  const cos = Math.cos(f.ph)
  let fx = Math.sign(cos || 1) * Math.max(0.2, Math.abs(cos))
  fx = fx * (1 - flat) + (f.back ? -1 : 1) * flat
  const showBack = flat > 0.5 ? f.back : cos < 0
  g.save()
  g.translate(sx, sy)
  if (shadow && f.chip) {
    // a thin chip lying on the mat: a faint, tight shadow
    g.save()
    g.translate(1, 1.2)
    g.scale(1, yScale)
    g.rotate(f.th)
    g.scale(Math.abs(fx), 1)
    g.beginPath()
    const p = f.chip.poly
    g.moveTo(p[0].x, p[0].y)
    for (let i = 1; i < p.length; i++) g.lineTo(p[i].x, p[i].y)
    g.closePath()
    g.fillStyle = 'rgba(120,70,60,0.18)'
    g.fill()
    g.restore()
  }
  g.scale(1, yScale)
  g.rotate(f.th)
  g.scale(Math.abs(fx), 1)
  if (f.chip) paintChip(g, f.chip, showBack, flat * 0.08)
  else {
    const t = f.tri
    g.beginPath()
    g.moveTo(t[0], t[1])
    g.lineTo(t[2], t[3])
    g.lineTo(t[4], t[5])
    g.closePath()
    g.fillStyle = f.color
    g.fill()
  }
  g.restore()
}

export const crumbTri = (rnd: RNG) => {
  const s = 1.5 + rnd() * 1.8
  const a = rnd() * TAU
  return [0, 1, 2].flatMap((k) => {
    const aa = a + (k * TAU) / 3 + (rnd() - 0.5) * 1.2
    const rr = s * (0.6 + rnd() * 0.5)
    return [Math.cos(aa) * rr, Math.sin(aa) * rr]
  })
}
