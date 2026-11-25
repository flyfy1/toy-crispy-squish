// Baked art: the intact wax ball (sphere sprite), the mat, the contact shadow.
// The plates are cut from the sphere sprite, so colour and highlight always match where a piece came from.
import { INK, type RNG, TAU, makeCanvas, mix, mulberry32 } from './util'

export type ColorId = 'mint' | 'peach' | 'lilac' | 'butter' | 'apple'
export interface Colorway {
  id: ColorId
  base: string
  filler: string
  glitter: string
}
export const COLORWAYS: Colorway[] = [
  { id: 'mint', base: '#A8E0C8', filler: '#FF8FB0', glitter: '#FFE9A8' },
  { id: 'peach', base: '#FFC2A8', filler: '#8FD3FF', glitter: '#C9F1FF' },
  { id: 'lilac', base: '#C9B8F0', filler: '#FFE08A', glitter: '#FFF6D0' },
  { id: 'butter', base: '#FFE39A', filler: '#B9A3F5', glitter: '#E9E0FF' },
  { id: 'apple', base: '#E8463C', filler: '#FFF1C9', glitter: '#FFD36B' },
]

/** Light direction (upper left, toward the viewer). */
export const L: [number, number, number] = (() => {
  const v = [-0.5, -0.6, 0.62]
  const n = Math.hypot(v[0], v[1], v[2])
  return [v[0] / n, v[1] / n, v[2] / n] as [number, number, number]
})()

let noiseTile: HTMLCanvasElement | null = null
/** 128 px value-noise tile around mid grey, for the orange-peel texture of dipped wax. */
function getNoise(): HTMLCanvasElement {
  if (noiseTile) return noiseTile
  const N = 128
  const c = makeCanvas(N, N)
  const g = c.getContext('2d')!
  const img = g.createImageData(N, N)
  const rnd = mulberry32(99)
  const G = 32
  const grid: number[] = []
  for (let i = 0; i < G * G; i++) grid.push(rnd())
  const at = (x: number, y: number) => grid[((y + G) % G) * G + ((x + G) % G)]
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      // two octaves of smooth value noise plus a little fine grain
      let v = 0
      let amp = 0.65
      let freq = G / N
      for (let o = 0; o < 2; o++) {
        const fx = x * freq
        const fy = y * freq
        const ix = Math.floor(fx)
        const iy = Math.floor(fy)
        const tx = fx - ix
        const ty = fy - iy
        const sx = tx * tx * (3 - 2 * tx)
        const sy = ty * ty * (3 - 2 * ty)
        const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx
        const b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx
        v += (a + (b - a) * sy) * amp
        amp *= 0.5
        freq *= 2
      }
      v = v / 0.975 + (rnd() - 0.5) * 0.15
      const k = 255 * (0.965 + 0.035 * Math.max(0, Math.min(1, v)))
      const i = (y * N + x) * 4
      img.data[i] = img.data[i + 1] = img.data[i + 2] = k
      img.data[i + 3] = 255
    }
  g.putImageData(img, 0, 0)
  noiseTile = c
  return c
}

export interface Sprite {
  canvas: HTMLCanvasElement
  /** pixel offset of the ball centre inside the canvas (CSS px) */
  pad: number
  R: number
  dpr: number
}

/** Bake the intact ball at 2R + 2·pad square, device resolution. */
export function bakeSphere(R: number, dpr: number, cw: Colorway, seed: number, label = ''): Sprite {
  const pad = Math.ceil(0.12 * R) + 8
  const size = 2 * R + 2 * pad
  const c = makeCanvas(size * dpr, size * dpr)
  const g = c.getContext('2d')!
  g.scale(dpr, dpr)
  g.translate(R + pad, R + pad)
  const rnd = mulberry32(seed * 131 + 17)
  const base = cw.base
  const hasFilter = 'filter' in g

  const FOOT_Y = 0.955 * R // the flattened base
  const ballPath = () => {
    g.beginPath()
    g.arc(0, 0, R, 0, TAU)
  }

  // 5a. wax foot: the little puddle the ball sat in while the dip set (behind the body, sticks out as a lip)
  {
    g.save()
    const fw = 0.45 * R
    const fy = FOOT_Y + 0.005 * R
    g.beginPath()
    g.ellipse(0, fy, fw, 0.032 * R, 0, 0, TAU)
    const fg = g.createLinearGradient(0, fy - 0.03 * R, 0, fy + 0.03 * R)
    fg.addColorStop(0, mix(base, '#FFFFFF', 0.25))
    fg.addColorStop(0.45, mix(base, INK, 0.18))
    fg.addColorStop(1, mix(base, INK, 0.38))
    g.fillStyle = fg
    g.fill()
    g.restore()
  }

  // clip to the ball, flattened at the base
  g.save()
  ballPath()
  g.clip()
  g.beginPath()
  g.rect(-R - 2, -R - 2, 2 * R + 4, FOOT_Y + R + 2)
  g.clip()

  // 1. body
  {
    const gr = g.createRadialGradient(-0.32 * R, -0.38 * R, 0, -0.32 * R, -0.38 * R, 1.35 * R)
    gr.addColorStop(0, mix(base, '#FFFFFF', 0.55))
    gr.addColorStop(0.45, mix(base, base, 0))
    gr.addColorStop(0.85, mix(base, INK, 0.3))
    gr.addColorStop(1, mix(base, INK, 0.42))
    g.fillStyle = gr
    g.fillRect(-R - 2, -R - 2, 2 * R + 4, 2 * R + 4)
  }

  // 2. translucent rim glow inside the lower-right edge (light coming through the wax)
  const crescent = (r0: number, r1: number, a0: number, a1: number, color: string, alpha: number, blur: number) => {
    g.save()
    if (hasFilter) g.filter = `blur(${blur}px)`
    g.globalAlpha = alpha
    g.beginPath()
    g.arc(0, 0, r1, (a0 * Math.PI) / 180, (a1 * Math.PI) / 180)
    g.arc(0, 0, r0, (a1 * Math.PI) / 180, (a0 * Math.PI) / 180, true)
    g.closePath()
    g.fillStyle = color
    g.fill()
    g.restore()
  }
  crescent(0.86 * R, 1.02 * R, 20, 110, mix(base, '#FFFFFF', 0.35), 0.26, 0.05 * R)
  // 3. bounce light from the mat
  crescent(0.84 * R, 1.02 * R, 60, 150, '#FFE9DC', 0.16, 0.05 * R)

  // 5b. second-dip line: a latitude seen from slightly above, so it smiles; wobbly where the wax ran
  {
    const yOf = (x: number) => -0.2 * R + 0.17 * R * Math.sqrt(Math.max(0, 1 - (x / R) ** 2)) + 0.03 * R * Math.sin((3 * x) / R + 0.8)
    const line = (dy: number) => {
      g.beginPath()
      for (let i = 0; i <= 60; i++) {
        const x = -R + (2 * R * i) / 60
        const y = yOf(x) + dy
        if (i === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
    }
    // the second coat is a touch thicker: very slightly lighter above the line
    g.save()
    line(0)
    g.lineTo(R, -R)
    g.lineTo(-R, -R)
    g.closePath()
    g.fillStyle = mix(base, '#FFFFFF', 0.5, 0.06)
    g.fill()
    g.restore()
    g.lineCap = 'round'
    line(1.4)
    g.strokeStyle = mix(base, INK, 0.35, 0.45)
    g.lineWidth = 1
    g.stroke()
    line(0)
    g.strokeStyle = mix(base, '#FFFFFF', 0.3, 0.55)
    g.lineWidth = 1.5
    g.stroke()
  }

  // 5c. a frozen drip at the lower left
  {
    g.save()
    const a = (128 * Math.PI) / 180
    const x = Math.cos(a) * 0.86 * R
    const y = Math.sin(a) * 0.86 * R - 0.06 * R
    g.translate(x, y)
    g.rotate(0.12)
    const w = 0.07 * R
    const h = 0.16 * R
    g.beginPath()
    g.moveTo(-w * 0.45, -h * 0.6)
    g.bezierCurveTo(-w * 0.4, -h * 0.1, -w * 0.62, h * 0.18, -w * 0.5, h * 0.3)
    g.arc(0, h * 0.3, w * 0.5, Math.PI, 0, true)
    g.bezierCurveTo(w * 0.62, h * 0.18, w * 0.4, -h * 0.1, w * 0.45, -h * 0.6)
    g.closePath()
    const dg = g.createLinearGradient(-w * 0.5, 0, w * 0.5, 0)
    dg.addColorStop(0, mix(base, '#FFFFFF', 0.35))
    dg.addColorStop(0.55, mix(base, INK, 0.12))
    dg.addColorStop(1, mix(base, INK, 0.32))
    g.fillStyle = dg
    g.fill()
    // its own tiny highlight and a shadow under its tip
    g.beginPath()
    g.ellipse(-w * 0.18, h * 0.22, w * 0.12, h * 0.12, 0, 0, TAU)
    g.fillStyle = 'rgba(255,255,255,0.55)'
    g.fill()
    g.beginPath()
    g.ellipse(w * 0.1, h * 0.62, w * 0.42, w * 0.16, 0, 0, TAU)
    g.fillStyle = mix(base, INK, 0.45, 0.25)
    g.fill()
    g.restore()
  }

  // 5d. pinhole air bubbles
  for (let i = 0; i < 30; i++) {
    const a = rnd() * TAU
    const rr = Math.sqrt(rnd()) * 0.9 * R
    const x = Math.cos(a) * rr
    const y = Math.sin(a) * rr
    const r = 0.6 + rnd() * 0.8
    g.beginPath()
    g.arc(x - 0.6, y - 0.6, r, 0, TAU)
    g.fillStyle = 'rgba(255,255,255,0.4)'
    g.fill()
    g.beginPath()
    g.arc(x, y, r * 0.8, 0, TAU)
    g.fillStyle = mix(base, INK, 0.5, 0.38)
    g.fill()
  }

  // 6. orange peel
  {
    g.save()
    g.globalCompositeOperation = 'multiply'
    const pat = g.createPattern(getNoise(), 'repeat')!
    pat.setTransform(new DOMMatrix().scale(1 / dpr))
    g.fillStyle = pat
    g.fillRect(-R - 2, -R - 2, 2 * R + 4, 2 * R + 4)
    g.restore()
  }

  // 7. label (piped icing), baked so it breaks with the plates
  if (label) drawLabel(g, R, base, label)

  // 4. soft specular: a window with a mullion, a bloom, a far pinpoint (last, so it sits on top of the icing too)
  {
    g.save()
    const bl = g.createRadialGradient(-0.4 * R, -0.46 * R, 0, -0.4 * R, -0.46 * R, 0.4 * R)
    bl.addColorStop(0, 'rgba(255,255,255,0.25)')
    bl.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = bl
    g.fillRect(-R, -R, 2 * R, 2 * R)
    g.translate(-0.4 * R, -0.46 * R)
    g.rotate((-25 * Math.PI) / 180)
    if (hasFilter) g.filter = `blur(${Math.max(1, 0.03 * R * 0.6)}px)`
    const W = 0.3 * R
    const H = 0.2 * R
    const gap = 0.02 * R
    const split = -W / 2 + W * 0.6
    g.fillStyle = 'rgba(255,255,255,0.8)'
    roundRect(g, -W / 2, -H / 2, split - gap / 2 + W / 2, H, 0.06 * R)
    g.fill()
    roundRect(g, split + gap / 2, -H / 2, W / 2 - split - gap / 2, H, 0.05 * R)
    g.fill()
    g.restore()
    g.beginPath()
    g.arc(0.3 * R, 0.42 * R, 0.03 * R, 0, TAU)
    g.fillStyle = 'rgba(255,255,255,0.35)'
    g.fill()
  }
  g.restore()
  return { canvas: c, pad, R, dpr }
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2)
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}

/** Piped icing on the curved shell: each glyph squeezed toward the rim. */
function drawLabel(g: CanvasRenderingContext2D, R: number, base: string, text: string) {
  g.save()
  let size = 0.26 * R
  const font = (s: number) => `800 ${s}px system-ui, "PingFang SC", "Hiragino Sans", "Noto Sans CJK SC", sans-serif`
  g.font = font(size)
  const chars = [...text]
  const widths = () => chars.map((ch) => g.measureText(ch).width)
  let ws = widths()
  let total = ws.reduce((a, b) => a + b, 0)
  if (total > 1.5 * R) {
    size *= (1.5 * R) / total
    g.font = font(size)
    ws = widths()
    total = ws.reduce((a, b) => a + b, 0)
  }
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const cy = 0.1 * R
  let x = -total / 2
  chars.forEach((ch, i) => {
    const cx = x + ws[i] / 2
    x += ws[i]
    // the text is laid out along the surface: arc length cx maps to x = R sin(cx/R), glyphs narrow by cos
    const a = Math.max(-1.45, Math.min(1.45, cx / R))
    const k = Math.max(0.12, Math.cos(a))
    const px = Math.sin(a) * R
    g.save()
    g.translate(px, cy + (1 - k) * 0.12 * R)
    g.scale(k, 1)
    g.fillStyle = mix(base, INK, 0.4, 0.55)
    g.fillText(ch, 0.015 * R, 0.02 * R)
    g.fillStyle = '#FFFDF8'
    g.fillText(ch, 0, 0)
    // raised icing: a light line along the top of the stroke
    g.save()
    g.beginPath()
    g.rect(-ws[i], -size * 0.5, ws[i] * 2, size * 0.22)
    g.clip()
    g.fillStyle = 'rgba(255,255,255,0.5)'
    g.fillText(ch, -0.006 * R, -0.008 * R)
    g.restore()
    g.restore()
  })
  g.restore()
}

/** Mat: cream-to-blush gradient, a receding dot grid, a soft window-light patch. */
export function bakeMat(w: number, h: number, dpr: number, cy: number, R: number): HTMLCanvasElement {
  const c = makeCanvas(w * dpr, h * dpr)
  const g = c.getContext('2d')!
  g.scale(dpr, dpr)
  const gr = g.createLinearGradient(0, 0, 0, h)
  gr.addColorStop(0, '#FFF6EC')
  gr.addColorStop(1, '#FBE3D6')
  g.fillStyle = gr
  g.fillRect(0, 0, w, h)
  // window light, upper left of the ball
  g.save()
  if ('filter' in g) g.filter = 'blur(40px)'
  g.translate(w / 2 - 0.9 * R, cy - 1.05 * R)
  g.rotate(-0.42)
  g.globalAlpha = 0.35
  g.fillStyle = '#FFFFFF'
  roundRect(g, -0.9 * R, -0.45 * R, 1.8 * R, 0.9 * R, 0.2 * R)
  g.fill()
  g.restore()
  // dot grid; rows compress below the ball's middle so the surface reads as going back
  const pitch = 22
  const turn = cy + 0.6 * R
  g.fillStyle = 'rgba(243,205,189,0.5)'
  const rows: number[] = []
  for (let y = turn; y > -pitch; y -= pitch) rows.push(y)
  for (let y = turn + pitch * 0.55, step = pitch * 0.55; y < h + pitch; y += step, step = Math.min(pitch, step * 1.06)) rows.push(y)
  for (const y of rows) {
    const sq = y > turn ? 0.75 : 1
    for (let x = ((w / 2) % pitch) - pitch; x < w + pitch; x += pitch) {
      g.beginPath()
      g.ellipse(x, y, 1.5, 1.5 * sq, 0, 0, TAU)
      g.fill()
    }
  }
  return c
}

/** Contact shadow sprite: one blurred ellipse, scaled per frame. */
export function bakeShadow(R: number, dpr: number): HTMLCanvasElement {
  const W = 2.6 * R
  const H = 0.9 * R
  const c = makeCanvas(W * dpr, H * dpr)
  const g = c.getContext('2d')!
  g.scale(dpr, dpr)
  g.translate(W / 2, H / 2)
  if ('filter' in g) g.filter = `blur(${0.08 * R}px)`
  g.beginPath()
  g.ellipse(0, 0, 0.95 * R, 0.16 * R, 0, 0, TAU)
  g.fillStyle = 'rgba(120,70,60,0.28)'
  g.fill()
  // a tight, darker core right under the base
  if ('filter' in g) g.filter = `blur(${0.025 * R}px)`
  g.beginPath()
  g.ellipse(-0.04 * R, -0.04 * R, 0.42 * R, 0.045 * R, 0, 0, TAU)
  g.fillStyle = 'rgba(110,60,55,0.32)'
  g.fill()
  return c
}

export const pick = <T,>(rnd: RNG, a: T[]) => a[Math.floor(rnd() * a.length)]
