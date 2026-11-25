// Shell plates: a seeded, Lloyd-relaxed Voronoi diagram of the front hemisphere, clipped to the disc.
// Everything here is in unit coordinates (R = 1, origin at the ball centre), so a resize never rebuilds it.
import { type P, type RNG, TAU, mulberry32, polyArea, polyCentroid } from './util'

export const PLATE_N = 46
const DISC_SEGS = 128

/** A polygon vertex with the tag of the segment that starts at it: neighbour cell index, or -1 for the rim. */
type TV = { x: number; y: number; tag: number }

export interface Edge {
  a: number // plate on one side
  b: number // plate on the other side
  pts: P[] // 4-point jittered polyline, shared by both plates
  len: number
  mid: P
  open: number // 0..1, never decreases
  shown: number // reveal progress 0..1 along the polyline
  fromEnd: 0 | 1 // which end the reveal starts from (nearer the pressure)
  beadT: number // seconds since open crossed 0.6 (-1 before)
  beadSeed: number
}

export interface Plate {
  poly: P[] // drawn outline (jittered), unit coords
  c: P // centroid
  n: [number, number, number] // sphere normal at the centroid
  area: number
  sides: number
  edges: number[] // indices into edges (interior edges only)
  rim: boolean
}

export interface PlateSet {
  plates: Plate[]
  edges: Edge[]
  meanArea: number
}

function discPoly(): TV[] {
  const out: TV[] = []
  for (let i = 0; i < DISC_SEGS; i++) {
    const a = (i / DISC_SEGS) * TAU
    out.push({ x: Math.cos(a), y: Math.sin(a), tag: -1 })
  }
  return out
}

/** Keep the side of the bisector of s and o that contains s; new segments on the cut line get tag j. */
function clipHalf(poly: TV[], s: P, o: P, j: number): TV[] {
  const nx = o.x - s.x
  const ny = o.y - s.y
  const mx = (o.x + s.x) / 2
  const my = (o.y + s.y) / 2
  const f = (v: P) => (v.x - mx) * nx + (v.y - my) * ny // <= 0 inside
  const out: TV[] = []
  for (let k = 0; k < poly.length; k++) {
    const A = poly[k]
    const B = poly[(k + 1) % poly.length]
    const fa = f(A)
    const fb = f(B)
    const inA = fa <= 0
    const inB = fb <= 0
    if (inA && inB) out.push(A)
    else if (inA && !inB) {
      const t = fa / (fa - fb)
      out.push(A)
      out.push({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, tag: j })
    } else if (!inA && inB) {
      const t = fa / (fa - fb)
      out.push({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, tag: A.tag })
    }
  }
  return out
}

function cells(seeds: P[]): TV[][] {
  const disc = discPoly()
  return seeds.map((s, i) => {
    let poly = disc
    for (let j = 0; j < seeds.length; j++) {
      if (j === i) continue
      poly = clipHalf(poly, s, seeds[j], j)
      if (poly.length < 3) break
    }
    return poly
  })
}

/** Smallest interior angle (degrees) at Voronoi vertices (tag changes), ignoring rim-to-rim vertices. */
function minAngle(poly: TV[]): number {
  let m = 180
  const n = poly.length
  for (let k = 0; k < n; k++) {
    const prev = poly[(k - 1 + n) % n]
    const cur = poly[k]
    if (prev.tag === cur.tag) continue
    if (prev.tag === -1 && cur.tag === -1) continue
    // direction along the incoming segment and the outgoing segment; for rim segments use the tangent
    const nxt = poly[(k + 1) % n]
    const ax = prev.x - cur.x
    const ay = prev.y - cur.y
    const bx = nxt.x - cur.x
    const by = nxt.y - cur.y
    const d = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) + 1e-12)
    m = Math.min(m, (Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI)
  }
  return m
}

function sideCount(poly: TV[]): number {
  // each Voronoi segment is one side; a run of rim segments is one side
  let s = 0
  for (let k = 0; k < poly.length; k++) {
    const prev = poly[(k - 1 + poly.length) % poly.length]
    if (poly[k].tag !== -1 || prev.tag !== -1) s++
  }
  return s
}

function sample(rnd: RNG): P[] {
  const pts: P[] = []
  while (pts.length < PLATE_N) {
    // uniform on the front hemisphere, projected orthographically
    const z = rnd()
    const a = rnd() * TAU
    const r = Math.sqrt(1 - z * z)
    pts.push({ x: r * Math.cos(a), y: r * Math.sin(a) })
  }
  return pts
}

function score(cs: TV[][]): number {
  const areas = cs.map((c) => polyArea(c))
  const mean = areas.reduce((a, b) => a + b, 0) / areas.length
  let bad = 0
  cs.forEach((c, i) => {
    if (c.length < 3 || areas[i] < 0.25 * mean) bad += 10
    const ma = minAngle(c)
    if (ma < 25) bad += 1 + (25 - ma) / 25
    const sides = sideCount(c)
    if (sides < 4 || sides > 7) bad += 1
  })
  return bad
}

export function buildPlates(seed: number): PlateSet {
  let best: { cs: TV[][]; seeds: P[]; bad: number } | null = null
  for (let attempt = 0; attempt < 40; attempt++) {
    const rnd = mulberry32(seed * 7919 + attempt * 104729 + 1)
    let seeds = sample(rnd)
    let cs = cells(seeds)
    for (let it = 0; it < 2; it++) {
      seeds = cs.map((c, i) => (c.length >= 3 ? polyCentroid(c) : seeds[i]))
      cs = cells(seeds)
    }
    const bad = score(cs)
    if (!best || bad < best.bad) best = { cs, seeds, bad }
    if (bad === 0) break
  }
  const cs = best!.cs
  const rnd = mulberry32(seed * 31 + 5)

  // shared, jittered interior edges
  const edges: Edge[] = []
  const key = new Map<string, number>()
  cs.forEach((c, i) => {
    for (let k = 0; k < c.length; k++) {
      const j = c[k].tag
      if (j < 0 || j < i) continue
      const A = c[k]
      const B = c[(k + 1) % c.length]
      const dx = B.x - A.x
      const dy = B.y - A.y
      const len = Math.hypot(dx, dy)
      if (len < 1e-6) continue
      const nx = -dy / len
      const ny = dx / len
      const j1 = (rnd() * 2 - 1) * 0.06 * len
      const j2 = (rnd() * 2 - 1) * 0.06 * len
      const t1 = 0.3 + rnd() * 0.08
      const t2 = 0.62 + rnd() * 0.08
      const pts: P[] = [
        { x: A.x, y: A.y },
        { x: A.x + dx * t1 + nx * j1, y: A.y + dy * t1 + ny * j1 },
        { x: A.x + dx * t2 + nx * j2, y: A.y + dy * t2 + ny * j2 },
        { x: B.x, y: B.y },
      ]
      key.set(`${i},${j}`, edges.length)
      edges.push({ a: i, b: j, pts, len, mid: { x: A.x + dx / 2, y: A.y + dy / 2 }, open: 0, shown: 0, fromEnd: 0, beadT: -1, beadSeed: rnd() * 1000 })
    }
  })

  const plates: Plate[] = cs.map((c, i) => {
    const poly: P[] = []
    const myEdges: number[] = []
    let rim = false
    for (let k = 0; k < c.length; k++) {
      const j = c[k].tag
      if (j < 0) {
        rim = true
        poly.push({ x: c[k].x, y: c[k].y })
        continue
      }
      const ei = i < j ? key.get(`${i},${j}`) : key.get(`${j},${i}`)
      if (ei === undefined) {
        poly.push({ x: c[k].x, y: c[k].y })
        continue
      }
      const e = edges[ei]
      myEdges.push(ei)
      if (i < j) poly.push(e.pts[0], e.pts[1], e.pts[2])
      else poly.push(e.pts[3], e.pts[2], e.pts[1])
    }
    const cen = polyCentroid(poly)
    const r2 = Math.min(0.995, cen.x * cen.x + cen.y * cen.y)
    return { poly, c: cen, n: [cen.x, cen.y, Math.sqrt(1 - r2)], area: polyArea(poly), sides: sideCount(c), edges: myEdges, rim }
  })
  const meanArea = plates.reduce((a, p) => a + p.area, 0) / plates.length
  return { plates, edges, meanArea }
}
