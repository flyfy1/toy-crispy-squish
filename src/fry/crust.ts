// Crispy Squish: the block's geometry and its baked looks. A rounded block, a panko crust cut into
// chunks (Voronoi cells with ragged, shared edges), a milky filling underneath. Local units: the block
// spans x in [-1, 1], y in [-BH, BH]; one unit is S CSS px.
export type P = { x: number; y: number }
export type RNG = () => number

export const BH = 0.68 // half height of the block
const CR = 0.4 // corner radius

export function mulberry32(seed: number): RNG {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

// ---------- value noise (smooth, deterministic) ----------
function hash(i: number, j: number, s: number) {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
export function noise(x: number, y: number, s = 0) {
  const i = Math.floor(x)
  const j = Math.floor(y)
  const fx = x - i
  const fy = y - j
  const u = fx * fx * (3 - 2 * fx)
  const v = fy * fy * (3 - 2 * fy)
  const a = hash(i, j, s)
  const b = hash(i + 1, j, s)
  const c = hash(i, j + 1, s)
  const d = hash(i + 1, j + 1, s)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

/** The block's outline (rounded rectangle), about n points, clockwise from the right. Scaled by k. */
export function outline(n: number, k = 1): P[] {
  const out: P[] = []
  const m = Math.max(3, Math.round(n / 4))
  const w = 1 - CR
  const h = BH - CR
  const corners: [number, number, number][] = [[w, h, 0], [-w, h, 0.5], [-w, -h, 1], [w, -h, 1.5]]
  for (const [qx, qy, a0] of corners)
    for (let i = 0; i <= m; i++) {
      const a = (a0 + (i / m) * 0.5) * Math.PI
      out.push({ x: (qx + Math.cos(a) * CR) * k, y: (qy + Math.sin(a) * CR) * k })
    }
  return out
}

/** Signed distance-ish: how far inside the rounded rect a point is (positive inside, in units). */
export function inside(x: number, y: number) {
  const qx = Math.abs(x) - (1 - CR)
  const qy = Math.abs(y) - (BH - CR)
  const ox = Math.max(qx, 0)
  const oy = Math.max(qy, 0)
  return CR - (Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0))
}

function clipHalf(poly: P[], s: P, o: P): P[] {
  // keep points closer to s than to o
  const mx = (s.x + o.x) / 2
  const my = (s.y + o.y) / 2
  const nx = o.x - s.x
  const ny = o.y - s.y
  const f = (p: P) => (p.x - mx) * nx + (p.y - my) * ny
  const out: P[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const fa = f(a)
    const fb = f(b)
    if (fa <= 0) out.push(a)
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) {
      const t = fa / (fa - fb)
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
    }
  }
  return out
}

export const centroid = (p: P[]): P => {
  let a = 0
  let x = 0
  let y = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[i]
    const r = p[(i + 1) % p.length]
    const c = q.x * r.y - r.x * q.y
    a += c
    x += (q.x + r.x) * c
    y += (q.y + r.y) * c
  }
  a *= 0.5
  return Math.abs(a) < 1e-9 ? p[0] : { x: x / (6 * a), y: y / (6 * a) }
}

export interface Cell {
  poly: P[] // ragged polygon, local units
  c: P // centroid
  r: number // rough radius
  nb: number[] // neighbours
  tough: number
}

/** The crust cut into chunks: jittered seeds, Voronoi cells clipped to the block, edges roughened by one
 *  shared displacement field so neighbours still meet exactly. */
export function buildCells(seed: number, count = 46): Cell[] {
  const rnd = mulberry32(seed)
  const seeds: P[] = []
  // best-candidate sampling: even but not a grid
  while (seeds.length < count) {
    let best: P | null = null
    let bd = -1
    for (let k = 0; k < 14; k++) {
      const p = { x: (rnd() * 2 - 1) * 1.02, y: (rnd() * 2 - 1) * BH * 1.02 }
      if (inside(p.x, p.y) < -0.02) continue
      let d = Infinity
      for (const s of seeds) d = Math.min(d, Math.hypot((s.x - p.x) * 1, (s.y - p.y) * 1.15))
      if (d > bd) {
        bd = d
        best = p
      }
    }
    if (best) seeds.push(best)
  }
  const base = outline(96)
  const raw = seeds.map((s) => {
    let poly = base
    for (const o of seeds) if (o !== s) poly = clipHalf(poly, s, o)
    return poly
  })
  const AMP = 0.028
  const F = 7.5
  const disp = (p: P): P => {
    const edge = clamp(1 - inside(p.x, p.y) / 0.05, 0, 1) // crumbs stick out more on the silhouette
    const a = AMP * (1 + edge * 0.25)
    const hx = noise(p.x * F, p.y * F, 11) - 0.5 + (noise(p.x * F * 3.1, p.y * F * 3.1, 13) - 0.5) * 0.55
    const hy = noise(p.x * F, p.y * F, 17) - 0.5 + (noise(p.x * F * 3.1, p.y * F * 3.1, 19) - 0.5) * 0.55
    return { x: p.x + hx * a * 2, y: p.y + hy * a * 2 }
  }
  const cells: Cell[] = raw.map((poly, i) => {
    const out: P[] = []
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k]
      const b = poly[(k + 1) % poly.length]
      const L = Math.hypot(b.x - a.x, b.y - a.y)
      const n = Math.max(1, Math.ceil(L / 0.035))
      for (let j = 0; j < n; j++) out.push(disp({ x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n }))
    }
    const c = centroid(out)
    let r = 0
    for (const p of out) r = Math.max(r, Math.hypot(p.x - c.x, p.y - c.y))
    return { poly: out, c, r, nb: [], tough: 0.75 + rnd() * 0.5 + (i % 7 === 0 ? 0.3 : 0) }
  })
  // neighbours: seeds whose cells share an edge (cheap test: close seeds)
  for (let i = 0; i < cells.length; i++)
    for (let j = i + 1; j < cells.length; j++) {
      const d = Math.hypot(seeds[i].x - seeds[j].x, seeds[i].y - seeds[j].y)
      if (d < 0.42) {
        cells[i].nb.push(j)
        cells[j].nb.push(i)
      }
    }
  return cells
}

// ---------- baking ----------

export function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil(w))
  c.height = Math.max(1, Math.ceil(h))
  return c
}

export function pathPoly(g: CanvasRenderingContext2D, p: P[], s = 1, ox = 0, oy = 0) {
  g.beginPath()
  g.moveTo(ox + p[0].x * s, oy + p[0].y * s)
  for (let i = 1; i < p.length; i++) g.lineTo(ox + p[i].x * s, oy + p[i].y * s)
  g.closePath()
}

const PAD = 1.2 // texture covers x in [-PAD, PAD]
/** Where the top face turns into the front face (local y). */
export const EDGE = BH - 0.36

/** Light on the block at a local point (a multiplier around 1). */
export function shadeAt(x: number, y: number, ins = inside(x, y)) {
  const e = (y - EDGE) / 0.07
  // top face: brighter toward the top left; rounded edge: a soft bright band; front face: shade, darker low
  let m: number
  if (e < -1) m = 1.06 - x * 0.07 - (y + BH) * 0.05
  else if (e < 1) {
    const t = (e + 1) / 2
    const top = 1.06 - x * 0.07 - (y + BH) * 0.05
    const front = 0.72 - x * 0.06
    m = top + (front - top) * t * t * (3 - 2 * t) + Math.sin(t * Math.PI) * 0.14
  } else m = 0.72 - x * 0.06 - ((y - EDGE - 0.07) / (BH - EDGE)) * 0.14
  // the sides turn away
  const side = clamp(1 - ins / 0.14, 0, 1)
  m *= 1 - side * side * 0.28
  // lumps
  m *= 1 + (noise(x * 6, y * 6, 31) - 0.5) * 0.14 + (noise(x * 15, y * 15, 37) - 0.5) * 0.08
  return m
}

/** The fried panko crust as one texture over the whole block (lit from the top left): a golden base,
 *  thousands of shard-like crumbs with their own little shadow and lit edge, darker fried bits, a few
 *  oil glints. Cells clip pieces out of it, so an intact crust is seamless. */
export function bakeCrust(S: number, dpr: number, seed: number) {
  const k = S * dpr
  const W = 2 * PAD * k
  const H = 2 * (BH + 0.2) * k
  const c = makeCanvas(W, H)
  const g = c.getContext('2d')!
  const rnd = mulberry32(seed ^ 0x9e3779b9)
  const X = (x: number) => (x + PAD) * k
  const Y = (y: number) => (y + BH + 0.2) * k
  // base
  const bg = g.createRadialGradient(X(-0.35), Y(-0.4), 0.05 * k, X(-0.1), Y(0), 1.45 * k)
  bg.addColorStop(0, '#E9AE52')
  bg.addColorStop(0.55, '#D18A33')
  bg.addColorStop(1, '#A3591B')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)
  // crumbs, many sizes; small ones first, the big shards on top
  const N = Math.round(4200 * (S / 150) ** 0.3)
  for (let i = 0; i < N; i++) {
    const big = i / N
    const x = (rnd() * 2 - 1) * PAD
    const y = (rnd() * 2 - 1) * (BH + 0.18)
    if (inside(x, y) < -0.08) continue
    const sz = (0.009 + rnd() * rnd() * 0.04 + big * 0.016) * k
    const ang = rnd() * Math.PI
    const el = 0.45 + rnd() * 0.55
    const nv = 4 + ((rnd() * 3) | 0)
    const pts: P[] = []
    for (let j = 0; j < nv; j++) {
      const a = (j / nv) * Math.PI * 2 + rnd() * 0.6
      const rr = sz * (0.6 + rnd() * 0.5)
      const lx = Math.cos(a) * rr
      const ly = Math.sin(a) * rr * el
      pts.push({ x: X(x) + lx * Math.cos(ang) - ly * Math.sin(ang), y: Y(y) + lx * Math.sin(ang) + ly * Math.cos(ang) })
    }
    // light: brighter toward the top left, darker toward the rim
    const lit = clamp(0.55 - x * 0.22 - y * 0.35 + (inside(x, y) - 0.15) * 0.6, 0, 1)
    const tone = clamp(lit * 0.75 + rnd() * 0.45, 0, 1)
    const dark = rnd() < 0.07
    // shadow under the crumb
    g.fillStyle = `rgba(92,42,6,${0.28 + (1 - lit) * 0.2})`
    pathPoly(g, pts, 1, 0.9 * dpr, 1.2 * dpr)
    g.fill()
    const r0 = dark ? 150 : 196 + tone * 52
    const g0 = dark ? 82 : 120 + tone * 82
    const b0 = dark ? 26 : 40 + tone * 70
    g.fillStyle = `rgb(${r0 | 0},${g0 | 0},${b0 | 0})`
    pathPoly(g, pts)
    g.fill()
    // lit edge on the top left of the crumb
    if (sz > 1.6 * dpr) {
      g.strokeStyle = `rgba(255,236,180,${0.18 + tone * 0.35})`
      g.lineWidth = Math.max(0.6, sz * 0.18)
      g.beginPath()
      const a0 = pts[0]
      const a1 = pts[1]
      g.moveTo(a0.x - 0.4 * dpr, a0.y - 0.4 * dpr)
      g.lineTo(a1.x - 0.4 * dpr, a1.y - 0.4 * dpr)
      g.stroke()
    }
  }
  // fried bits: soft darker patches (where it touched the pan)
  g.globalCompositeOperation = 'multiply'
  for (let i = 0; i < 16; i++) {
    const x = (rnd() * 2 - 1) * 1
    const y = (rnd() * 2 - 1) * BH
    const r = (0.08 + rnd() * 0.18) * k
    const rg = g.createRadialGradient(X(x), Y(y), 0, X(x), Y(y), r)
    rg.addColorStop(0, 'rgba(190,120,70,0.55)')
    rg.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = rg
    g.fillRect(X(x) - r, Y(y) - r, 2 * r, 2 * r)
  }
  g.globalCompositeOperation = 'source-over'
  // form: a block seen from a little above. A lit top face, a rounded edge catching the light, a front
  // face in shade, the sides turning away; lumpy, because batter is never flat.
  const img = g.getImageData(0, 0, c.width, c.height)
  const d = img.data
  for (let py = 0; py < c.height; py += 1) {
    const y = py / k - BH - 0.2
    for (let px = 0; px < c.width; px += 1) {
      const x = px / k - PAD
      const ins = inside(x, y)
      if (ins < -0.1) continue
      const m = shadeAt(x, y, ins)
      const i4 = (py * c.width + px) * 4
      // shade stays warm: red falls slowest, blue fastest (fried, not grey)
      d[i4] = Math.min(255, d[i4] * (m < 1 ? m ** 0.75 : m))
      d[i4 + 1] = Math.min(255, d[i4 + 1] * m)
      d[i4 + 2] = Math.min(255, d[i4 + 2] * (m < 1 ? m ** 1.4 : m))
    }
  }
  g.putImageData(img, 0, 0)
  // a soft sheen on the upper left (fried things glisten a little), and oil glints on crumb tips
  g.globalCompositeOperation = 'screen'
  const hl = g.createRadialGradient(X(-0.42), Y(-0.38), 0, X(-0.42), Y(-0.38), 0.55 * k)
  hl.addColorStop(0, 'rgba(255,214,140,0.28)')
  hl.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = hl
  g.fillRect(0, 0, W, H)
  g.globalCompositeOperation = 'source-over'
  for (let i = 0; i < 90; i++) {
    const x = (rnd() * 2 - 1) * 0.95
    const y = (rnd() * 2 - 1) * BH * 0.95
    if (inside(x, y) < 0.03) continue
    const lit = clamp(0.6 - x * 0.35 - y * 0.6, 0, 1)
    if (rnd() > lit) continue
    g.fillStyle = `rgba(255,248,225,${0.35 + rnd() * 0.45})`
    g.beginPath()
    g.ellipse(X(x), Y(y), (0.5 + rnd()) * dpr, (0.35 + rnd() * 0.5) * dpr, rnd() * 3, 0, Math.PI * 2)
    g.fill()
  }
  return { canvas: c, k, X, Y }
}

export interface Sprite {
  top: HTMLCanvasElement // the chunk as it sits on the block
  chip: HTMLCanvasElement // the chunk once off: a fried, browner edge
  under: HTMLCanvasElement // its underside: pale crumb with a smear of filling
  ox: number // sprite pixel of the cell centroid
  oy: number
}

/** One sprite set per cell, each centred on the cell's centroid. */
export function bakeSprite(cell: Cell, crust: ReturnType<typeof bakeCrust>, dpr: number, rnd: RNG): Sprite {
  const { k } = crust
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of cell.poly) {
    x0 = Math.min(x0, p.x)
    y0 = Math.min(y0, p.y)
    x1 = Math.max(x1, p.x)
    y1 = Math.max(y1, p.y)
  }
  const pad = 3 * dpr
  const w = (x1 - x0) * k + 2 * pad
  const h = (y1 - y0) * k + 2 * pad
  const ox = (cell.c.x - x0) * k + pad
  const oy = (cell.c.y - y0) * k + pad
  const local = cell.poly.map((p) => ({ x: (p.x - cell.c.x) * k + ox, y: (p.y - cell.c.y) * k + oy }))
  const mk = () => {
    const c = makeCanvas(w, h)
    return [c, c.getContext('2d')!] as const
  }
  const [top, gt] = mk()
  gt.save()
  pathPoly(gt, local)
  gt.clip()
  gt.drawImage(crust.canvas, -crust.X(x0) + pad, -crust.Y(y0) + pad)
  gt.restore()
  const [chip, gc] = mk()
  gc.drawImage(top, 0, 0)
  gc.save()
  pathPoly(gc, local)
  gc.clip()
  gc.strokeStyle = 'rgba(110,52,10,0.55)'
  gc.lineWidth = 2.4 * dpr
  pathPoly(gc, local)
  gc.stroke()
  gc.strokeStyle = 'rgba(250,226,160,0.5)'
  gc.lineWidth = 0.9 * dpr
  pathPoly(gc, local.map((p) => ({ x: p.x + (ox - p.x) * 0.06, y: p.y + (oy - p.y) * 0.06 })))
  gc.stroke()
  gc.restore()
  const [under, gu] = mk()
  gu.save()
  pathPoly(gu, local)
  gu.clip()
  gu.fillStyle = '#E2B464'
  gu.fillRect(0, 0, w, h)
  // pores of the fried batter
  for (let i = 0; i < (w * h) / (26 * dpr * dpr); i++) {
    gu.fillStyle = rnd() < 0.5 ? 'rgba(176,118,48,0.35)' : 'rgba(255,240,200,0.5)'
    gu.beginPath()
    gu.arc(rnd() * w, rnd() * h, (0.4 + rnd() * 1.1) * dpr, 0, Math.PI * 2)
    gu.fill()
  }
  // a smear of the filling it was stuck to
  const sm = gu.createRadialGradient(ox + (rnd() - 0.5) * w * 0.3, oy + (rnd() - 0.5) * h * 0.3, 0, ox, oy, Math.max(w, h) * 0.45)
  sm.addColorStop(0, 'rgba(255,248,228,0.6)')
  sm.addColorStop(0.6, 'rgba(255,246,222,0.25)')
  sm.addColorStop(1, 'rgba(255,246,222,0)')
  gu.fillStyle = sm
  gu.fillRect(0, 0, w, h)
  gu.strokeStyle = 'rgba(150,80,20,0.7)'
  gu.lineWidth = 2.2 * dpr
  pathPoly(gu, local)
  gu.stroke()
  gu.restore()
  return { top, chip, under, ox, oy }
}

/** The filling: milky custard, set soft. Satin, not glossy; fine pores; a thin film of batter left where
 *  the crust was (stronger toward the edges); the front face in soft shade. */
export function bakeFilling(S: number, dpr: number, seed: number) {
  const k = S * dpr
  const W = 2 * PAD * k
  const H = 2 * (BH + 0.2) * k
  const c = makeCanvas(W, H)
  const g = c.getContext('2d')!
  const rnd = mulberry32(seed ^ 0x51ed27)
  const X = (x: number) => (x + PAD) * k
  const Y = (y: number) => (y + BH + 0.2) * k
  const ol = outline(72, 0.965)
  g.save()
  pathPoly(g, ol.map((p) => ({ x: X(p.x), y: Y(p.y) })))
  g.clip()
  const fg = g.createRadialGradient(X(-0.3), Y(-0.3), 0.05 * k, X(0), Y(0.05), 1.15 * k)
  fg.addColorStop(0, '#FFFCF2')
  fg.addColorStop(0.6, '#FCF1D6')
  fg.addColorStop(1, '#EFDCAA')
  g.fillStyle = fg
  g.fillRect(0, 0, W, H)
  // batter film
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2
    const rr = 0.82 + rnd() * 0.25
    const x = Math.cos(a) * rr
    const y = Math.sin(a) * rr * BH
    const r = (0.04 + rnd() * 0.12) * k
    const rg = g.createRadialGradient(X(x), Y(y), 0, X(x), Y(y), r)
    rg.addColorStop(0, `rgba(226,170,80,${0.08 + rnd() * 0.1})`)
    rg.addColorStop(1, 'rgba(226,170,80,0)')
    g.fillStyle = rg
    g.fillRect(X(x) - r, Y(y) - r, 2 * r, 2 * r)
  }
  // pores
  for (let i = 0; i < 260; i++) {
    const x = (rnd() * 2 - 1) * 0.95
    const y = (rnd() * 2 - 1) * BH * 0.95
    const r = (0.6 + rnd() * 1.3) * dpr
    g.fillStyle = 'rgba(200,165,100,0.22)'
    g.beginPath()
    g.ellipse(X(x), Y(y), r, r * 0.8, 0, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = 'rgba(255,255,255,0.5)'
    g.beginPath()
    g.ellipse(X(x) - 0.4 * dpr, Y(y) - 0.5 * dpr, r * 0.5, r * 0.4, 0, 0, Math.PI * 2)
    g.fill()
  }
  // form: same light as the crust, softer
  const img = g.getImageData(0, 0, c.width, c.height)
  const d = img.data
  for (let py = 0; py < c.height; py++) {
    const y = py / k - BH - 0.2
    for (let px = 0; px < c.width; px++) {
      const i4 = (py * c.width + px) * 4
      if (d[i4 + 3] === 0) continue
      const x = px / k - PAD
      // softer than the crust: no lumps, no hard edge, just a rounded pillow in light
      const ins = inside(x, y)
      const side = clamp(1 - ins / 0.2, 0, 1)
      const m = (1.04 - x * 0.05 - clamp((y - EDGE + 0.12) / (BH - EDGE + 0.12), 0, 1) ** 1.6 * 0.17) * (1 - side * side * 0.16)
      d[i4] = Math.min(255, d[i4] * m)
      d[i4 + 1] = Math.min(255, d[i4 + 1] * m * (m < 1 ? 0.98 : 1))
      d[i4 + 2] = Math.min(255, d[i4 + 2] * m * (m < 1 ? 0.94 : 1))
    }
  }
  g.putImageData(img, 0, 0)
  const sat = g.createRadialGradient(X(-0.4), Y(-0.36), 0, X(-0.4), Y(-0.36), 0.55 * k)
  sat.addColorStop(0, 'rgba(255,255,255,0.55)')
  sat.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = sat
  g.fillRect(0, 0, W, H)
  g.restore()
  return { canvas: c, k, X, Y }
}
