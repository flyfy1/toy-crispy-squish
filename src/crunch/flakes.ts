// Wax flakes: plate pieces cut from the sphere sprite (their own highlight and cut faces), plus crumbs.
// They fly, tumble, bounce once, slide and lie flat on the mat. At rest they are stamped into a back or front canvas.
// Positions are in ball units (R = 1, origin at the ball centre) so the physics does not depend on screen size.
import { L, type Sprite } from './sprite'
import { INK, type P, type RNG, TAU, clamp, makeCanvas, mix, pathPoly, polyCentroid } from './util'

export interface PieceArt {
  front: HTMLCanvasElement
  back: HTMLCanvasElement
  sil: HTMLCanvasElement
  flat: HTMLCanvasElement // face up on the mat: evenly lit matte wax
  side: HTMLCanvasElement // the piece's outline in the colour of its cut face: drawn offset behind it, it is the wax's thickness
  t: number // thickness, CSS px
  ox: number // CSS px from canvas origin to the piece's centroid
  oy: number
  w: number // CSS px
  h: number
}

/** Render one piece (unit polygon) of the given sprite to small canvases: face, inner side, silhouette. */
export function makePieceArt(sp: Sprite, poly: P[], base: string, filler: string, shade: number): PieceArt {
  const { R, dpr, pad } = sp
  const cen = polyCentroid(poly)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of poly) {
    x0 = Math.min(x0, p.x)
    y0 = Math.min(y0, p.y)
    x1 = Math.max(x1, p.x)
    y1 = Math.max(y1, p.y)
  }
  const m = 3
  const w = (x1 - x0) * R + 2 * m
  const h = (y1 - y0) * R + 2 * m
  const ox = (cen.x - x0) * R + m
  const oy = (cen.y - y0) * R + m
  const local = poly.map((p) => ({ x: (p.x - cen.x) * R, y: (p.y - cen.y) * R }))
  const band = Math.max(1.5, 0.035 * R)
  const mk = (face: 'front' | 'back' | 'sil' | 'side' | 'flat') => {
    const c = makeCanvas(w * dpr, h * dpr)
    const g = c.getContext('2d')!
    g.scale(dpr, dpr)
    g.translate(ox, oy)
    g.beginPath()
    pathPoly(g, local)
    if (face === 'sil') {
      g.fillStyle = 'rgba(120,70,60,0.35)'
      g.fill()
      return c
    }
    if (face === 'side') {
      g.fillStyle = mix(base, INK, 0.32)
      g.fill()
      return c
    }
    g.save()
    g.clip()
    if (face === 'front') {
      const S = 2 * R + 2 * pad
      g.drawImage(sp.canvas, -cen.x * R - R - pad, -cen.y * R - R - pad, S, S)
      if (shade > 0) g.fillStyle = `rgba(255,255,255,${shade})`
      else g.fillStyle = mix(INK, INK, 0, -shade)
      if (shade !== 0) g.fillRect(-w, -h, 2 * w, 2 * h)
    } else if (face === 'flat') {
      // lying flat it faces up, so the whole chip takes the same light: matte pastel, lighter to the upper left
      const lg = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2)
      lg.addColorStop(0, mix(base, '#FFFFFF', 0.32))
      lg.addColorStop(1, mix(base, INK, 0.06))
      g.fillStyle = lg
      g.fillRect(-w, -h, 2 * w, 2 * h)
    } else {
      // the inside of the shell: matte, a little stained by the filling
      g.fillStyle = mix(base, filler, 0.18)
      g.fillRect(-w, -h, 2 * w, 2 * h)
      g.fillStyle = mix(base, INK, 0.25, 0.25)
      g.fillRect(-w, -h, 2 * w, 2 * h)
    }
    // cut faces: a bevel band on every edge, light where the edge faces the light, dark where it faces away
    for (let i = 0; i < local.length; i++) {
      const a = local[i]
      const b = local[(i + 1) % local.length]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const len = Math.hypot(dx, dy)
      if (len < 0.5) continue
      // outward normal of a counter-clockwise (screen: y down) polygon
      const nx = dy / len
      const ny = -dx / len
      const lit = nx * L[0] + ny * L[1]
      g.beginPath()
      g.moveTo(a.x, a.y)
      g.lineTo(b.x, b.y)
      g.lineWidth = band * 2
      g.strokeStyle = lit > 0 ? mix(base, '#FFF6EA', 0.45) : mix(base, INK, 0.24)
      g.stroke()
    }
    g.restore()
    return c
  }
  return { front: mk('front'), back: mk('back'), sil: mk('sil'), side: mk('side'), flat: mk('flat'), t: Math.max(1.5, 0.016 * R), ox, oy, w, h }
}

export interface Flake {
  art: PieceArt | null // null for a crumb
  color: string // crumb colour
  tri: number[] // crumb triangle, CSS px around 0
  x: number
  y: number
  vx: number
  vy: number
  th: number // in-plane angle
  w: number // in-plane spin
  ph: number // tumble phase
  wp: number // tumble speed
  land: number // landing line (ball units)
  stage: 0 | 1 | 2 // flying, bounced, sliding
  slide: number
  flat: number // 0 flying .. 1 lying flat
  back: boolean // shows the inner side when at rest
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

const G = 5.5

export function stepFlakes(wd: FlakeWorld, dt: number, rnd: RNG, stamp: (f: Flake) => void) {
  for (let i = wd.fly.length - 1; i >= 0; i--) {
    const f = wd.fly[i]
    if (f.stage === 0 || f.stage === 1) {
      f.vy += G * dt
      f.x += f.vx * dt
      f.y += f.vy * dt
      f.th += f.w * dt
      f.ph += f.wp * dt
      if (f.vy > 0 && f.y >= f.land) {
        // a flake must not come to rest inside the ball's silhouette on the back band (it would vanish behind it)
        if (f.stage === 0 && f.land < 1.02 && Math.abs(f.x) < Math.sqrt(Math.max(0, 1 - f.land * f.land)) + 0.08) {
          f.land = 1.02 + rnd() * 0.45
          continue
        }
        f.y = f.land
        if (f.stage === 0 && f.art) {
          f.stage = 1
          f.vy = -f.vy * 0.25
          f.vx *= 0.55
          f.w *= 0.5
          wd.landTicks++
        } else {
          f.stage = 2
          f.vy = 0
          const dist = 0.05 + rnd() * 0.15
          const dir = Math.sign(f.vx) || 1
          f.vx = dir * Math.max(Math.abs(f.vx), 0.4)
          f.slide = (f.vx * f.vx) / (2 * dist) // deceleration that stops it after `dist`
        }
      }
    } else {
      // slide to a stop over f.slide (constant deceleration)
      const sp = Math.abs(f.vx)
      const dec = f.slide
      const nsp = Math.max(0, sp - dec * dt)
      f.x += Math.sign(f.vx) * (sp + nsp) * 0.5 * dt
      f.vx = Math.sign(f.vx) * nsp
      f.th += f.w * dt * (nsp / Math.max(sp, 1e-6))
      f.w *= Math.exp(-8 * dt)
      if (nsp <= 0.02) {
        f.flat = 1
        stamp(f)
        wd.fly.splice(i, 1)
        wd.rested++
        continue
      }
    }
    if (f.stage >= 1) f.flat = clamp(f.flat + dt / 0.12, 0, 1)
  }
}

/** Draw one flake at screen position (CSS px). */
export function drawFlake(g: CanvasRenderingContext2D, f: Flake, sx: number, sy: number, shadow: boolean) {
  const flat = f.flat
  const yScale = 1 - 0.55 * flat
  let fx = Math.cos(f.ph)
  // flying: tumbling foreshortening; landing eases to lying flat, face up or down
  const cos = fx
  fx = Math.sign(fx || 1) * Math.max(0.25, Math.abs(fx))
  fx = fx * (1 - flat) + (f.back ? -1 : 1) * flat
  const showBack = flat > 0.5 ? f.back : cos < 0
  g.save()
  g.translate(sx, sy)
  g.scale(1, yScale)
  g.rotate(f.th)
  g.scale(Math.abs(fx), 1)
  if (f.art) {
    const a = f.art
    if (shadow) g.drawImage(a.sil, -a.ox + 2, -a.oy + 2 / yScale, a.w, a.h)
    // thickness: the cut-face silhouette pushed toward the lower right (screen space), behind the face
    const sx2 = a.t
    const sy2 = (a.t * 1.3) / yScale
    const c = Math.cos(-f.th)
    const s = Math.sin(-f.th)
    const lx = (c * sx2 - s * sy2) / Math.abs(fx)
    const ly = s * sx2 + c * sy2
    g.drawImage(a.side, -a.ox + lx, -a.oy + ly, a.w, a.h)
    g.drawImage(a.side, -a.ox + lx * 0.5, -a.oy + ly * 0.5, a.w, a.h)
    g.drawImage(showBack ? a.back : a.front, -a.ox, -a.oy, a.w, a.h)
    if (flat > 0 && !showBack) {
      g.globalAlpha = flat
      g.drawImage(a.flat, -a.ox, -a.oy, a.w, a.h)
      g.globalAlpha = 1
    }
  } else {
    const t = f.tri
    if (shadow) {
      g.beginPath()
      g.moveTo(t[0] + 1.2, t[1] + 1.5)
      g.lineTo(t[2] + 1.2, t[3] + 1.5)
      g.lineTo(t[4] + 1.2, t[5] + 1.5)
      g.closePath()
      g.fillStyle = 'rgba(120,70,60,0.3)'
      g.fill()
    }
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
  const s = 2 + rnd() * 3
  const a = rnd() * TAU
  return [0, 1, 2].flatMap((k) => {
    const aa = a + (k * TAU) / 3 + (rnd() - 0.5) * 1.2
    const rr = s * (0.6 + rnd() * 0.5)
    return [Math.cos(aa) * rr, Math.sin(aa) * rr]
  })
}
