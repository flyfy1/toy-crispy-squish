// One crispy ball: plates and cracks (state + pressure/damage model) and its drawing, layers L2 to L9 of the spec.
// Unit coordinates: R = 1, origin at the ball centre, y down.
import { type Flake, type FlakeWorld, crumbTri, makePieceArt } from './flakes'
import { type PlateSet, buildPlates } from './plates'
import { type Colorway, L, type Sprite, bakeSphere } from './sprite'
import { INK, type P, type RNG, Spring, TAU, clamp, mix, mulberry32, pathPoly, polyArea, polyCentroid, segDist, smooth } from './util'

export const INTACT = 0
export const LOOSE = 1
export const GONE = 2

const LOOSE_AT = 0.55
const COLLAPSE_G = 0.6

export interface Pointer {
  id: number
  x: number // ball units
  y: number
  p: number
  over: number
  vx: number
  vy: number
  fixedP: number | null // shots inject p directly
}

interface Stuck {
  art: ReturnType<typeof makePieceArt>
  x: number // unit, in filler space (before the slump transform)
  y: number
  th: number
}

export interface BallEvents {
  ticks: number
  snaps: number
  bulges: number
}

export class Ball {
  set: PlateSet
  dmg: number[]
  state: number[]
  lift: Spring[]
  tx: Spring[]
  ty: Spring[]
  glint: number[]
  breakAt: number[]
  bulge: (Spring | null)[]
  stuck: Stuck[] = []
  sprite!: Sprite
  rnd: RNG
  t = 0
  collapsed = false
  collapseAt = -1
  gone = 0
  sx = new Spring(1, 1, 90, 11)
  sy = new Spring(1, 1, 90, 11)
  sag = new Spring(0, 0, 90, 11)
  sqx = new Spring(1, 1, 320, 16)
  sqy = new Spring(1, 1, 320, 16)
  glitter: { x: number; y: number; r: number; ph: number; per: number; gold: boolean }[] = []
  ev: BallEvents = { ticks: 0, snaps: 0, bulges: 0 }
  lastPress: P = { x: 0, y: 0 }
  bottomPlate = -1
  conf: number[] = []

  constructor(
    public cw: Colorway,
    public seed: number,
    public index: number,
    public label = '',
  ) {
    this.set = buildPlates(seed)
    const n = this.set.plates.length
    this.dmg = new Array(n).fill(0)
    this.state = new Array(n).fill(INTACT)
    this.lift = this.set.plates.map(() => new Spring(0, 0, 300, 10))
    this.tx = this.set.plates.map(() => new Spring(0, 0, 300, 10))
    this.ty = this.set.plates.map(() => new Spring(0, 0, 300, 10))
    this.glint = new Array(n).fill(0)
    this.breakAt = new Array(n).fill(-1)
    this.bulge = new Array(n).fill(null)
    this.rnd = mulberry32(seed * 977 + 3)
    const gr = mulberry32(seed * 13 + 1)
    for (let i = 0; i < 70; i++) {
      const a = gr() * TAU
      const r = Math.sqrt(gr()) * 0.95
      this.glitter.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, r: 0.8 + gr() * 1.0, ph: gr() * TAU, per: 0.6 + gr(), gold: gr() < 0.4 })
    }
    let best = 1e9
    this.set.plates.forEach((p, i) => {
      const d = Math.hypot(p.c.x, p.c.y - 0.97)
      if (d < best) {
        best = d
        this.bottomPlate = i
      }
    })
  }

  bake(R: number, dpr: number) {
    this.sprite = bakeSphere(R, dpr, this.cw, this.seed, this.label)
  }

  get g() {
    return this.gone / this.set.plates.length
  }

  // ---------- pressure and damage (section 5) ----------

  /** pointerdown on the shell: tap damage, 3 to 5 nearest edges open to 0.3 at once. */
  press(ptr: Pointer) {
    this.lastPress = { x: ptr.x, y: ptr.y }
    const { plates, edges } = this.set
    plates.forEach((pl, i) => {
      if (this.state[i] === GONE) return
      const d = Math.hypot(pl.c.x - ptr.x, pl.c.y - ptr.y)
      if (d < 0.45) this.addDamage(i, Math.min(0.4, 0.8 * (1 - d / 0.45)), ptr)
    })
    const near = edges
      .map((e, i) => ({ i, d: segDist(ptr.x, ptr.y, e.pts[0].x, e.pts[0].y, e.pts[3].x, e.pts[3].y) }))
      .filter((o) => this.state[edges[o.i].a] !== GONE && this.state[edges[o.i].b] !== GONE)
      .sort((a, b) => a.d - b.d)
    const k = 3 + Math.floor(this.rnd() * 3)
    for (let j = 0; j < Math.min(k, near.length); j++) this.openEdge(near[j].i, 0.3, ptr)
    this.updateEdges(ptr)
  }

  private openEdge(i: number, v: number, ptr: P | null) {
    const e = this.set.edges[i]
    if (v <= e.open) return
    if (e.open === 0 && ptr) {
      const d0 = Math.hypot(e.pts[0].x - ptr.x, e.pts[0].y - ptr.y)
      const d1 = Math.hypot(e.pts[3].x - ptr.x, e.pts[3].y - ptr.y)
      e.fromEnd = d0 <= d1 ? 0 : 1
    }
    if (e.open < 0.15 && v >= 0.15) this.ev.ticks++
    if (e.open < 0.6 && v >= 0.6) this.ev.ticks++
    e.open = v
  }

  private addDamage(i: number, v: number, ptr: P) {
    if (this.state[i] === GONE) return
    this.dmg[i] = Math.min(1, this.dmg[i] + v)
    if (this.state[i] === INTACT && this.dmg[i] >= LOOSE_AT) this.loosen(i, ptr)
  }

  private loosen(i: number, from: P) {
    const pl = this.set.plates[i]
    this.state[i] = LOOSE
    this.lift[i].target = 1
    let dx = pl.c.x - from.x
    let dy = pl.c.y - from.y
    const d = Math.hypot(dx, dy) || 1
    const a = this.rnd() * TAU
    dx = dx / d + Math.cos(a) * 0.7
    dy = dy / d + Math.sin(a) * 0.7
    const m = Math.hypot(dx, dy) || 1
    this.tx[i].target = dx / m
    this.ty[i].target = dy / m
    this.glint[i] = 1
  }

  /** Hold damage for one step from the active pointers. */
  hold(ptrs: Pointer[], dt: number) {
    if (this.collapsed) return
    const { plates } = this.set
    for (const ptr of ptrs) {
      if (ptr.fixedP !== null) ptr.p = ptr.fixedP
      else ptr.p = Math.min(1, ptr.p + 1.1 * dt)
      if (ptr.p >= 1) ptr.over += dt
      const rho = Math.min(1.6, 0.3 + 0.45 * ptr.p + 0.5 * ptr.over)
      this.lastPress = { x: ptr.x, y: ptr.y }
      plates.forEach((pl, i) => {
        if (this.state[i] === GONE) return
        const reach = 1 - Math.hypot(pl.c.x - ptr.x, pl.c.y - ptr.y) / rho
        if (reach <= 0) return
        let f = 1
        if (ptrs.length >= 2) {
          const o = ptrs[0] === ptr ? ptrs[1] : ptrs[0]
          if (segDist(pl.c.x, pl.c.y, ptr.x, ptr.y, o.x, o.y) < 0.5) f = 1.5
        }
        this.dmg[i] = Math.min(1, this.dmg[i] + reach * ptr.p * 2.6 * dt * f)
        if (this.state[i] === INTACT && this.dmg[i] >= LOOSE_AT) this.loosen(i, ptr)
      })
    }
    if (ptrs.length) this.updateEdges(ptrs[0])
  }

  /** open = max(open, larger damage of the two plates); plates at damage 1 break. */
  updateEdges(ptr: P | null) {
    const { edges } = this.set
    // open follows the larger damage of the two plates, remapped so that tap damage (<= 0.4) only draws hairlines:
    // the 3 to 5 edges opened by pointerdown stay the visible first cracks (see the hand-off note)
    edges.forEach((e, i) => this.openEdge(i, openOf(Math.max(this.dmg[e.a], this.dmg[e.b])), ptr))
    for (let i = 0; i < this.dmg.length; i++) if (this.state[i] !== GONE && this.dmg[i] >= 1) this.pendingBreak.push(i)
  }

  pendingBreak: number[] = []

  /** Springs, reveals, breaks, collapse wave. Breaking needs the flake world and the pointer velocity. */
  step(dt: number, wd: FlakeWorld, pv: P) {
    this.t += dt
    const { plates, edges } = this.set
    // collapse wave
    if (this.collapsed) {
      for (let i = 0; i < plates.length; i++) if (this.state[i] !== GONE && this.breakAt[i] >= 0 && this.t >= this.breakAt[i]) this.pendingBreak.push(i)
    }
    const broke = [...new Set(this.pendingBreak)]
    this.pendingBreak.length = 0
    for (const i of broke) if (this.state[i] !== GONE) this.breakPlate(i, wd, pv)
    if (!this.collapsed && this.g >= COLLAPSE_G) this.startCollapse()

    for (let i = 0; i < plates.length; i++) {
      this.lift[i].step(dt)
      this.tx[i].step(dt)
      this.ty[i].step(dt)
      this.glint[i] = Math.max(0, this.glint[i] - dt / 0.09)
      this.bulge[i]?.step(dt)
    }
    // a dome only stands proud while shell around it squeezes it; with the neighbours gone it sinks into the body
    plates.forEach((pl, i) => {
      const b = this.bulge[i]
      if (!b) return
      let att = 0
      for (const ei of pl.edges) {
        const e = edges[ei]
        if (this.state[e.a === i ? e.b : e.a] !== GONE) att++
      }
      const conf = pl.edges.length ? att / pl.edges.length : 0
      this.conf[i] = conf
      b.target = conf > 0 ? 0.3 + 0.7 * Math.sqrt(conf) : 0
    })
    for (const e of edges) {
      if (e.open > 0) e.shown = Math.min(1, e.shown + dt / 0.05)
      if (e.open >= 0.6 && this.state[e.a] !== GONE && this.state[e.b] !== GONE) e.beadT = Math.max(0, e.beadT) + dt
    }
    const g = this.g
    this.sx.target = 1 + 0.16 * g
    this.sy.target = 1 - 0.14 * g
    this.sag.target = 0.1 * g
    this.sx.step(dt)
    this.sy.step(dt)
    this.sag.step(dt)
    this.sqx.step(dt)
    this.sqy.step(dt)
  }

  setSquash(p: number) {
    this.sqy.target = 1 - 0.05 * p
    this.sqx.target = 1 + 0.035 * p
  }

  /** Pointer released: loose plates settle 30% back. */
  release() {
    for (let i = 0; i < this.state.length; i++) if (this.state[i] === LOOSE) this.lift[i].target = 0.7
    this.setSquash(0)
  }

  private startCollapse() {
    this.collapsed = true
    this.collapseAt = this.t
    const lp = this.lastPress
    const rest = this.set.plates
      .map((pl, i) => ({ i, d: Math.hypot(pl.c.x - lp.x, pl.c.y - lp.y) }))
      .filter((o) => this.state[o.i] !== GONE)
      .sort((a, b) => a.d - b.d)
    let prev = this.t
    for (const o of rest) {
      const at = Math.max(this.t + o.d / 2.2, prev + 0.025)
      this.breakAt[o.i] = at
      prev = at
    }
  }

  private breakPlate(i: number, wd: FlakeWorld, pv: P) {
    const { plates } = this.set
    const pl = plates[i]
    this.state[i] = GONE
    this.dmg[i] = 1
    this.gone++
    this.ev.snaps++
    this.ev.bulges++
    const b = new Spring(0, 1, 220, 9)
    this.bulge[i] = b
    // edges of this plate count as fully open
    for (const ei of pl.edges) this.set.edges[ei].open = 1
    // tilt kick to the four nearest attached plates
    plates
      .map((q, j) => ({ j, d: Math.hypot(q.c.x - pl.c.x, q.c.y - pl.c.y) }))
      .filter((o) => o.j !== i && this.state[o.j] !== GONE)
      .sort((a, b2) => a.d - b2.d)
      .slice(0, 4)
      .forEach((o) => {
        const q = plates[o.j]
        const dx = q.c.x - pl.c.x
        const dy = q.c.y - pl.c.y
        const d = Math.hypot(dx, dy) || 1
        this.tx[o.j].v += (dx / d) * 0.4 * 18
        this.ty[o.j].v += (dy / d) * 0.4 * 18
      })
    this.shatter(i, wd, pv)
  }

  /** Split the plate into 3 to 6 fan pieces; ~40% stick on the filler, the rest fly. Plus crumbs. */
  private shatter(i: number, wd: FlakeWorld, pv: P) {
    const rnd = this.rnd
    const pl = this.set.plates[i]
    const poly = pl.poly
    const n = 3 + Math.floor(rnd() * 2)
    const c0 = polyCentroid(poly)
    // jittered interior point
    const cen = { x: c0.x + (rnd() - 0.5) * Math.sqrt(pl.area) * 0.35, y: c0.y + (rnd() - 0.5) * Math.sqrt(pl.area) * 0.35 }
    // split the outline into n contiguous runs of roughly equal length
    const per: number[] = []
    let tot = 0
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k]
      const b = poly[(k + 1) % poly.length]
      per.push(Math.hypot(b.x - a.x, b.y - a.y))
      tot += per[k]
    }
    const pieces: P[][] = []
    let k = 0
    const start = Math.floor(rnd() * poly.length)
    for (let s = 0; s < n; s++) {
      const target = (tot / n) * (0.75 + rnd() * 0.5)
      const run: P[] = [cen, poly[(start + k) % poly.length]]
      let acc = 0
      while (k < poly.length && (acc < target || s === n - 1)) {
        acc += per[(start + k) % poly.length]
        k++
        run.push(poly[(start + k) % poly.length])
        if (k >= poly.length) break
      }
      if (run.length >= 3 && polyArea(run) > 1e-4) pieces.push(run)
      if (k >= poly.length) break
    }
    // one piece of every other plate sticks on the filling (the spec's 40% buried the blob in shards)
    const nStick = this.gone % 3 === 1 ? 1 : 0
    const order = pieces.map((_, j) => j).sort(() => rnd() - 0.5)
    const tilt = { x: this.tx[i].x, y: this.ty[i].x }
    const nn = pl.n
    const nx = nn[0] + tilt.x * 0.5
    const ny = nn[1] + tilt.y * 0.5
    const nz = nn[2]
    const nl = Math.hypot(nx, ny, nz)
    const d = (nx * L[0] + ny * L[1] + nz * L[2]) / nl - (nn[0] * L[0] + nn[1] * L[1] + nn[2] * L[2])
    order.forEach((j, idx) => {
      const piece = pieces[j]
      const pc = polyCentroid(piece)
      // each piece is turned its own way: a little brighter or darker than the plate it came from
      const shade = clamp((d > 0 ? d * 1.6 : d * 1.2) * 0.6 + (rnd() - 0.5) * 0.36, -0.3, 0.35)
      if (idx < nStick) {
        // shrink 15% about its centroid and stick to the filler
        const small = piece.map((p) => ({ x: pc.x + (p.x - pc.x) * 0.85, y: pc.y + (p.y - pc.y) * 0.85 }))
        const art = makePieceArt(this.sprite, small, this.cw.base, this.cw.filler, shade * 0.5)
        this.stuck.push({ art, x: pc.x, y: pc.y, th: (rnd() - 0.5) * 0.7 })
        return
      }
      const art = makePieceArt(this.sprite, piece, this.cw.base, this.cw.filler, shade)
      const sp = 0.6 + rnd() * 1.0
      const ln = Math.hypot(nn[0], nn[1]) || 1
      const ox = nn[0] / ln
      const oy = nn[1] / ln
      const upper = pc.y < 0
      wd.fly.push(this.flake(art, pc, ox * sp + pv.x * 0.2 + (rnd() - 0.5) * 0.3, oy * sp + pv.y * 0.2 - 0.4, upper, rnd))
    })
    const crumbs = 3 + Math.floor(rnd() * 3)
    for (let j = 0; j < crumbs; j++) {
      const pc = { x: c0.x + (rnd() - 0.5) * Math.sqrt(pl.area), y: c0.y + (rnd() - 0.5) * Math.sqrt(pl.area) }
      const sp = 0.6 + rnd() * 1.0
      const a = Math.atan2(nn[1], nn[0]) + (rnd() - 0.5) * 1.4
      const f = this.flake(null, pc, Math.cos(a) * sp + pv.x * 0.2, Math.sin(a) * sp + pv.y * 0.2 - 0.4, pc.y < 0, rnd)
      const shade = rnd()
      f.color = shade < 0.3 ? mix(this.cw.base, '#FFFFFF', 0.35) : shade < 0.75 ? this.cw.base : mix(this.cw.base, INK, 0.25)
      wd.fly.push(f)
    }
  }

  private flake(art: Flake['art'], at: P, vx: number, vy: number, upper: boolean, rnd: RNG): Flake {
    const u = rnd()
    const land = 0.85 + 0.65 * (upper ? u * u : Math.sqrt(u))
    const spin = (3 + rnd() * 6) * (rnd() < 0.5 ? -1 : 1)
    return {
      art,
      color: '',
      tri: art ? [] : crumbTri(rnd),
      x: at.x,
      y: at.y,
      vx,
      vy,
      th: 0,
      w: spin,
      ph: rnd() * 0.6,
      wp: (3 + rnd() * 6) * (rnd() < 0.5 ? -1 : 1),
      land,
      stage: 0,
      slide: 0,
      flat: 0,
      back: rnd() < 0.3,
      ball: this.index,
    }
  }

  // ---------- drawing ----------

  /** Contact shadow (L2), drawn on the mat in screen space before the ball. */
  drawShadow(g: CanvasRenderingContext2D, shadow: HTMLCanvasElement, cx: number, cy: number, R: number) {
    const W = 2.6 * R
    const H = 0.9 * R
    const sx = this.sx.x * this.sqx.x
    g.drawImage(shadow, cx + 0.06 * R - (W * sx) / 2, cy + R - H / 2, W * sx, H)
  }

  /** L3 to L7 and L9, in screen space; pointers in ball units for the dent. */
  draw(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, ptrs: Pointer[], time: number) {
    const { plates, edges } = this.set
    const st = this.state
    g.save()
    // squash about the contact point
    g.translate(cx, cy + R)
    g.scale(this.sqx.x, this.sqy.x)
    g.translate(0, -R)
    const S = 2 * R + 2 * this.sprite.pad
    const spX = -R - this.sprite.pad
    const anyDamage = this.gone > 0 || edges.some((e) => e.open > 0.45)

    // L3: filler body (ellipse + bulge circles), only once something can show through
    const fsx = this.sx.x
    const fsy = this.sy.x
    // the filling sits on the mat: its bottom stays put while it slumps (sx up, sy down), so the centre sinks
    const fsag = 0.965 * R - 0.93 * R * fsy
    const slump = clamp((fsx - 1) / 0.16, 0, 1.2)
    const bodyPath = () => {
      const a = 0.93 * R * fsx
      const b = 0.93 * R * fsy
      const N = 56
      for (let k = 0; k <= N; k++) {
        const th = (k / N) * TAU
        const c = Math.cos(th)
        const sn = Math.sin(th)
        // a soft thing on a table: flatter underneath, a little wider low down, gently lumpy
        const wob = 1 + slump * (0.022 * Math.sin(3 * th + this.seed) + 0.013 * Math.sin(5 * th + 2 * this.seed))
        const x = a * c * (1 + 0.08 * slump * Math.max(0, sn)) * wob
        const y = (sn > 0 ? b * Math.pow(sn, 1 - 0.4 * slump) : b * sn * wob) + fsag
        if (k === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
      g.closePath()
    }
    const fillerPath = (scaleBulge: number) => {
      g.beginPath()
      bodyPath()
      if (scaleBulge > 0)
        plates.forEach((pl, i) => {
          const b = this.bulge[i]
          if (!b) return
          const r = 0.55 * Math.sqrt(pl.area) * Math.max(0, b.x) * R * scaleBulge
          if (r < 0.5) return
          const x = pl.c.x * R * fsx
          const y = pl.c.y * R * fsy + fsag
          g.moveTo(x + r, y)
          g.arc(x, y, r, 0, TAU)
        })
    }
    const fillerGrad = () => {
      const gr = g.createRadialGradient(-0.3 * R, -0.35 * R + fsag, 0, -0.3 * R, -0.35 * R + fsag, 1.25 * R * fsx)
      gr.addColorStop(0, mix(this.cw.filler, '#FFFFFF', 0.5))
      gr.addColorStop(0.5, this.cw.filler)
      gr.addColorStop(1, mix(this.cw.filler, '#3A2A40', 0.28))
      return gr
    }
    if (anyDamage) {
      // the filling is inside the shell: outside the disc it only shows next to rim holes
      g.save()
      if (!this.collapsed) {
        g.beginPath()
        g.arc(0, 0, R, 0, TAU)
        plates.forEach((pl, i) => {
          if (st[i] === GONE && pl.rim) pathPoly(g, pl.poly.map((p) => ({ x: p.x * 1.35, y: p.y * 1.35 })), R)
        })
        g.clip()
      }
      fillerPath(1)
      g.fillStyle = fillerGrad()
      g.fill()
      fillerPath(1)
      g.clip()
      this.drawGlitter(g, R, time, fsx, fsy, fsag)
      // the shell's shadow inside the holes, cast to the lower right
      if (this.gone > 0) {
        g.beginPath()
        plates.forEach((pl, i) => {
          if (st[i] !== GONE) pathPoly(g, pl.poly, R, 0.025 * R, 0.035 * R)
        })
        g.fillStyle = 'rgba(58,30,50,0.22)'
        g.fill()
      }
      g.restore()
    }

    // L5: intact plates, one clip, one sprite draw
    const still = (i: number) => st[i] === INTACT && Math.abs(this.tx[i].x) + Math.abs(this.ty[i].x) + this.lift[i].x < 0.004
    g.save()
    g.beginPath()
    let anyIntact = false
    plates.forEach((pl, i) => {
      if (!still(i)) return
      anyIntact = true
      pathPoly(g, pl.poly, R)
    })
    if (this.bottomPlate >= 0 && still(this.bottomPlate)) g.rect(-0.6 * R, 0.85 * R, 1.2 * R, 0.25 * R)
    if (anyIntact) {
      g.clip()
      g.drawImage(this.sprite.canvas, spX, spX, S, S)
    }
    g.restore()

    // cut faces inside the holes: the wall of each neighbouring plate, light or dark by facing
    if (this.gone > 0) {
      plates.forEach((pl, i) => {
        if (st[i] !== GONE) return
        g.save()
        g.beginPath()
        pathPoly(g, pl.poly, R)
        g.clip()
        for (const ei of pl.edges) {
          const e = edges[ei]
          const other = e.a === i ? e.b : e.a
          if (st[other] === GONE) continue
          // the wall faces from the attached plate into the hole
          let fx = pl.c.x - e.mid.x
          let fy = pl.c.y - e.mid.y
          const fl = Math.hypot(fx, fy) || 1
          fx /= fl
          fy /= fl
          const lit = fx * L[0] + fy * L[1]
          g.beginPath()
          g.moveTo(e.pts[0].x * R, e.pts[0].y * R)
          for (let k = 1; k < 4; k++) g.lineTo(e.pts[k].x * R, e.pts[k].y * R)
          g.lineWidth = 0.07 * R
          g.lineJoin = 'round'
          g.strokeStyle = lit > 0 ? mix(this.cw.base, '#FFF6EA', 0.45) : mix(this.cw.base, INK, 0.22)
          g.stroke()
          // a thin dark seam where the wall meets the filling
          g.lineWidth = 0.07 * R + 2
          g.strokeStyle = 'rgba(58,30,50,0.18)'
          g.globalCompositeOperation = 'destination-over'
          g.stroke()
          g.globalCompositeOperation = 'source-over'
        }
        g.restore()
      })
    }

    // L6: cracks
    const ulx = -Math.SQRT1_2
    const uly = -Math.SQRT1_2
    for (const e of edges) {
      if (e.open <= 0 || st[e.a] === GONE || st[e.b] === GONE) continue
      const pts = partial(e.pts, e.shown, e.fromEnd)
      if (pts.length < 2) continue
      const line = (off: number, nx: number, ny: number) => {
        g.beginPath()
        g.moveTo((pts[0].x + nx * off) * R, (pts[0].y + ny * off) * R)
        for (let k = 1; k < pts.length; k++) g.lineTo((pts[k].x + nx * off) * R, (pts[k].y + ny * off) * R)
      }
      const dx = e.pts[3].x - e.pts[0].x
      const dy = e.pts[3].y - e.pts[0].y
      const len = Math.hypot(dx, dy) || 1
      let nx = -dy / len
      let ny = dx / len
      if (nx * ulx + ny * uly < 0) {
        nx = -nx
        ny = -ny
      } // n points to the upper-left side
      g.lineCap = 'round'
      g.lineJoin = 'round'
      if (e.open < 0.15) {
        line(0, nx, ny)
        g.lineWidth = 1
        g.strokeStyle = `rgba(60,30,45,${(e.open / 0.15) * 0.5})`
        g.stroke()
        continue
      }
      // a groove, lit from the upper left: dark gap; at the bottom of a wide crack, the filling shows;
      // the upper-left lip falls into shadow, the lower-right lip (a cut face turned to the light) catches it
      const w = 1 + e.open * 0.045 * R
      const deep = smooth(0.35, 1, e.open)
      line(0, nx, ny)
      g.lineWidth = w
      g.strokeStyle = mix(this.cw.filler, '#24131E', 0.72)
      g.stroke()
      if (deep > 0) {
        line(-0.15 * w / R, nx, ny)
        g.lineWidth = Math.max(0.8, w * 0.5 * deep)
        g.strokeStyle = mix(this.cw.filler, INK, 0.3, deep)
        g.stroke()
      }
      const off = (w / 2 + 0.5) / R
      line(off, nx, ny)
      g.lineWidth = 1
      g.strokeStyle = 'rgba(60,30,45,0.45)'
      g.stroke()
      line(-off, nx, ny)
      g.lineWidth = 1.2
      g.strokeStyle = mix(this.cw.base, '#FFFFFF', 0.6, 0.85)
      g.stroke()
    }

    // L5b: loose (and wobbling) plates: shadow, side wall, lifted face, normal shading, glint
    plates.forEach((pl, i) => {
      if (st[i] === GONE || still(i)) return
      const lift = this.lift[i].x
      const tx = this.tx[i].x
      const ty = this.ty[i].x
      const nn = pl.n
      const ox = (nn[0] * lift * 0.07 + tx * 0.03) * R
      const oy = (nn[1] * lift * 0.07 + ty * 0.03) * R
      const sc = 1 - 0.03 * lift
      const cX = pl.c.x * R
      const cY = pl.c.y * R
      const shifted = pl.poly.map((p) => ({ x: (cX + (p.x * R - cX) * sc + ox) / R, y: (cY + (p.y * R - cY) * sc + oy) / R }))
      // soft contact shadow of the lifted plate on what is under it
      if (lift > 0.02) {
        g.beginPath()
        pathPoly(g, pl.poly, R, 0.012 * R * lift, 0.018 * R * lift)
        g.fillStyle = `rgba(58,30,50,${0.2 * Math.min(1, lift)})`
        g.fill()
      }
      // side wall: quads between the seated outline and the lifted outline
      if (lift > 0.02) {
        for (let k = 0; k < pl.poly.length; k++) {
          const a = pl.poly[k]
          const b = pl.poly[(k + 1) % pl.poly.length]
          const a2 = shifted[k]
          const b2 = shifted[(k + 1) % shifted.length]
          const ex = b.x - a.x
          const ey = b.y - a.y
          const el = Math.hypot(ex, ey) || 1
          const lit = (ey / el) * L[0] + (-ex / el) * L[1]
          g.beginPath()
          g.moveTo(a.x * R, a.y * R)
          g.lineTo(b.x * R, b.y * R)
          g.lineTo(b2.x * R, b2.y * R)
          g.lineTo(a2.x * R, a2.y * R)
          g.closePath()
          g.fillStyle = lit > 0 ? mix(this.cw.base, '#FFF6EA', 0.45) : mix(this.cw.base, INK, 0.22)
          g.fill()
        }
      }
      g.save()
      g.beginPath()
      pathPoly(g, shifted, R)
      g.clip()
      g.translate(cX + ox, cY + oy)
      g.scale(sc, sc)
      g.translate(-cX, -cY)
      g.drawImage(this.sprite.canvas, spX, spX, S, S)
      const nx = nn[0] + tx * 0.5
      const ny = nn[1] + ty * 0.5
      const nz = nn[2]
      const nl = Math.hypot(nx, ny, nz)
      const d = (nx * L[0] + ny * L[1] + nz * L[2]) / nl - (nn[0] * L[0] + nn[1] * L[1] + nn[2] * L[2])
      if (d > 0) g.fillStyle = `rgba(255,255,255,${clamp(d * 1.6, 0, 0.4)})`
      else g.fillStyle = mix(INK, INK, 0, clamp(-d * 1.2, 0, 0.2))
      g.fillRect(-R * 2, -R * 2, R * 4, R * 4)
      if (this.glint[i] > 0) {
        g.fillStyle = `rgba(255,255,255,${0.5 * this.glint[i]})`
        g.fillRect(-R * 2, -R * 2, R * 4, R * 4)
      }
      g.restore()
      // crisp lip: a light line on the upper-left facing edges of the lifted plate
      if (lift > 0.1) {
        g.beginPath()
        for (let k = 0; k < shifted.length; k++) {
          const a = shifted[k]
          const b = shifted[(k + 1) % shifted.length]
          const ex = b.x - a.x
          const ey = b.y - a.y
          const el = Math.hypot(ex, ey) || 1
          if ((ey / el) * L[0] + (-ex / el) * L[1] > 0.25) {
            g.moveTo(a.x * R, a.y * R)
            g.lineTo(b.x * R, b.y * R)
          }
        }
        g.lineWidth = 1
        g.strokeStyle = 'rgba(255,255,255,0.7)'
        g.stroke()
      }
    })

    // beads: filling squeezing out of the widest cracks between attached plates
    for (const e of edges) {
      if (e.beadT < 0 || st[e.a] === GONE || st[e.b] === GONE) continue
      this.drawBeads(g, e, R)
    }

    // bulges: the filling domes out of every hole, standing proud of the shell. Drawn as one mass:
    // one body gradient, one inner shading for the whole outline, a wet highlight per dome.
    if (this.gone > 0) {
      const domes: { x: number; y: number; r: number; c: number }[] = []
      plates.forEach((pl, i) => {
        const b = this.bulge[i]
        if (!b) return
        // a little larger than the hole, so the filling mushrooms over the cut edge
        const r = 0.7 * Math.sqrt(pl.area) * Math.max(0, b.x) * R
        if (r < 1) return
        domes.push({ x: pl.c.x * R * fsx, y: pl.c.y * R * fsy + fsag, r, c: this.conf[i] ?? 0 })
      })
      const domePath = (dx = 0, dy = 0) => {
        g.beginPath()
        for (const d of domes) {
          g.moveTo(d.x + dx + d.r, d.y + dy)
          g.arc(d.x + dx, d.y + dy, d.r, 0, TAU)
        }
      }
      if (domes.length) {
        // where a dome overhangs the shell it casts a shadow on the wax and gets an outline shading;
        // over the bare filling it simply merges with the body
        const shellClip = () => {
          g.beginPath()
          plates.forEach((pl, i) => {
            if (st[i] !== GONE) pathPoly(g, pl.poly, R)
          })
          g.clip()
        }
        g.save()
        shellClip()
        domePath(0.035 * R, 0.05 * R)
        g.fillStyle = 'rgba(58,30,50,0.16)'
        g.fill()
        domePath(0.012 * R, 0.018 * R)
        g.fillStyle = 'rgba(58,30,50,0.16)'
        g.fill()
        g.restore()
        g.save()
        domePath()
        g.fillStyle = fillerGrad()
        g.fill()
        g.clip()
        this.drawGlitter(g, R, time, fsx, fsy, fsag)
        shellClip()
        // inner shading of the whole outline: dark along lower-right edges, light along upper-left edges
        const ring = (dx: number, dy: number, color: string, blur: number) => {
          g.save()
          g.shadowColor = color
          g.shadowBlur = blur
          g.shadowOffsetX = dx
          g.shadowOffsetY = dy
          g.beginPath()
          g.rect(-3 * R, -3 * R, 6 * R, 6 * R)
          for (const d of domes) {
            g.moveTo(d.x + d.r, d.y)
            g.arc(d.x, d.y, d.r, 0, TAU, true)
          }
          g.fillStyle = '#000'
          g.fill('evenodd')
          g.restore()
        }
        ring(-0.025 * R, -0.035 * R, mix(this.cw.filler, '#3A2A40', 0.4, 0.5), 0.05 * R)
        ring(0.02 * R, 0.025 * R, 'rgba(255,255,255,0.55)', 0.03 * R)
        g.restore()
        // wet highlights
        for (const d of domes) {
          if (d.r < 2.5 || d.c < 0.4) continue
          g.beginPath()
          g.ellipse(d.x - 0.32 * d.r, d.y - 0.4 * d.r, 0.34 * d.r, 0.17 * d.r, -0.55, 0, TAU)
          g.fillStyle = `rgba(255,255,255,${0.75 * Math.min(1, d.c * 1.6)})`
          g.fill()
        }
      }
      if (this.g > 0.5) {
        const k = smooth(0.5, 0.9, this.g)
        const hx = -0.32 * R * fsx
        const hy = -0.4 * R * fsy + fsag
        g.save()
        g.translate(hx, hy)
        g.rotate(-0.45)
        g.scale(1, 0.45)
        const hg = g.createRadialGradient(0, 0, 0, 0, 0, 0.24 * R)
        hg.addColorStop(0, `rgba(255,255,255,${0.75 * k})`)
        hg.addColorStop(0.55, `rgba(255,255,255,${0.35 * k})`)
        hg.addColorStop(1, 'rgba(255,255,255,0)')
        g.fillStyle = hg
        g.beginPath()
        g.arc(0, 0, 0.24 * R, 0, TAU)
        g.fill()
        g.restore()
      }
    }

    // L4: flakes stuck on the filling
    for (const s of this.stuck) {
      // stuck pieces sit on the filling's surface, inside its (smaller, slumped) outline
      const x = s.x * 0.85 * R * fsx
      const y = s.y * 0.85 * R * fsy + fsag
      const a = s.art
      g.save()
      g.translate(x, y)
      g.rotate(s.th)
      g.drawImage(a.sil, -a.ox + 1.5, -a.oy + 2, a.w, a.h)
      g.drawImage(a.front, -a.ox, -a.oy, a.w, a.h)
      g.globalAlpha = 0.6
      g.drawImage(a.flat, -a.ox, -a.oy, a.w, a.h)
      g.globalAlpha = 1
      g.restore()
    }

    // L9: dent under each finger (dark toward the light inside the dent, a light lip on the far side)
    for (const p of ptrs) {
      const amt = 0.55 + 0.45 * p.p
      const x = p.x * R
      const y = p.y * R
      const rr = 0.28 * R
      // the dent's upper-left wall turns away from the light: shade offset that way
      const dg = g.createRadialGradient(x - 0.06 * R, y - 0.07 * R, 0, x - 0.02 * R, y - 0.02 * R, rr)
      dg.addColorStop(0, `rgba(58,42,64,${0.34 * amt})`)
      dg.addColorStop(0.6, `rgba(58,42,64,${0.12 * amt})`)
      dg.addColorStop(1, 'rgba(58,42,64,0)')
      g.fillStyle = dg
      g.beginPath()
      g.arc(x, y, rr, 0, TAU)
      g.fill()
      if (this.onFiller(p)) continue
      // its lower-right wall faces the light: a soft bright crescent
      const lg = g.createRadialGradient(x - 0.05 * R, y - 0.06 * R, rr * 0.55, x - 0.05 * R, y - 0.06 * R, rr * 1.05)
      lg.addColorStop(0, 'rgba(255,255,255,0)')
      lg.addColorStop(0.6, `rgba(255,255,255,${0.2 * amt})`)
      lg.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = lg
      g.beginPath()
      g.arc(x, y, rr, 0, TAU)
      g.fill()
    }
    g.restore()
  }

  /** Is this point (ball units) over bare filling (a gone plate or outside the shell)? */
  onFiller(p: P) {
    if (Math.hypot(p.x, p.y) > 1) return this.gone > 0
    const { plates } = this.set
    let best = 0
    let bd = 1e9
    plates.forEach((pl, i) => {
      const d = Math.hypot(pl.c.x - p.x, pl.c.y - p.y)
      if (d < bd) {
        bd = d
        best = i
      }
    })
    return this.state[best] === GONE
  }

  private drawGlitter(g: CanvasRenderingContext2D, R: number, time: number, fsx: number, fsy: number, fsag: number) {
    for (const s of this.glitter) {
      const a = 0.2 + 0.8 * (0.5 + 0.5 * Math.sin(s.ph + (time * TAU) / s.per))
      const x = s.x * 0.93 * R * fsx
      const y = s.y * 0.93 * R * fsy + fsag
      g.fillStyle = s.gold ? mix(this.cw.glitter, this.cw.glitter, 0, a) : `rgba(255,255,255,${a})`
      g.beginPath()
      g.arc(x, y, s.r, 0, TAU)
      g.fill()
      if (a > 0.85 && s.r > 1.3) {
        // the brightest grains flash a tiny cross
        g.fillRect(x - s.r * 2.2, y - 0.35, s.r * 4.4, 0.7)
        g.fillRect(x - 0.35, y - s.r * 2.2, 0.7, s.r * 4.4)
      }
    }
  }

  private drawBeads(g: CanvasRenderingContext2D, e: PlateSet['edges'][number], R: number) {
    // a lumpy ribbon of filling squeezed out along the crack: overlapping blobs, drawn as one tube
    const n = Math.max(3, Math.round(e.len / 0.022))
    const w = 1 + e.open * 0.045 * R
    const rs = mulberry32((e.beadSeed * 1000) | 0)
    const ph1 = rs() * TAU
    const ph2 = rs() * TAU
    const blobs: { x: number; y: number; r: number }[] = []
    for (let k = 0; k <= n; k++) {
      const u = k / n
      // the paste comes out of the middle first and spreads to the ends; one overshoot as it swells
      const delay = Math.abs(u - 0.5) * 0.3
      const tt = clamp((e.beadT - delay) / 0.2, 0, 1)
      if (tt <= 0) continue
      const lump = 0.82 + 0.16 * Math.sin(u * 9 + ph1) + 0.1 * Math.sin(u * 21 + ph2)
      const endFade = Math.sin(Math.PI * clamp(u * 0.9 + 0.05, 0, 1)) ** 0.6
      const r = (0.62 * w + 0.014 * R) * lump * endFade * easeOutBack(tt) * smooth(0.58, 0.75, e.open)
      if (r < 0.7) continue
      const p = along(e.pts, u)
      blobs.push({ x: p.x * R, y: p.y * R, r })
    }
    if (!blobs.length) return
    const path = (dx: number, dy: number, s: number) => {
      g.beginPath()
      for (const b of blobs) {
        g.moveTo(b.x + dx * b.r + b.r * s, b.y + dy * b.r)
        g.arc(b.x + dx * b.r, b.y + dy * b.r, b.r * s, 0, TAU)
      }
    }
    path(0.3, 0.45, 1.02)
    g.fillStyle = 'rgba(58,30,50,0.22)'
    g.fill()
    path(0, 0, 1)
    g.fillStyle = mix(this.cw.filler, '#3A2A40', 0.22)
    g.fill()
    path(-0.12, -0.16, 0.78)
    g.fillStyle = this.cw.filler
    g.fill()
    path(-0.3, -0.36, 0.42)
    g.fillStyle = mix(this.cw.filler, '#FFFFFF', 0.4)
    g.fill()
    // a wet pinpoint on some lumps
    for (let k = 1; k < blobs.length; k += 3) {
      const b = blobs[k]
      if (b.r < 1.6) continue
      g.beginPath()
      g.arc(b.x - 0.36 * b.r, b.y - 0.42 * b.r, Math.max(0.6, 0.2 * b.r), 0, TAU)
      g.fillStyle = 'rgba(255,255,255,0.85)'
      g.fill()
    }
  }
}

/** Edge opening for a plate damage: hairline up to 0.42 (a tap), a full crack at 1. */
const openOf = (d: number) => (d >= 1 ? 1 : d <= 0.42 ? d * 0.33 : 0.14 + ((d - 0.42) / 0.58) * 0.86)

const easeOutBack = (t: number) => {
  const c1 = 2.2
  const c3 = c1 + 1
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
}


/** Point at fraction u along a polyline (by length). */
function along(pts: P[], u: number): P {
  const seg: number[] = []
  let tot = 0
  for (let k = 0; k < pts.length - 1; k++) {
    seg.push(Math.hypot(pts[k + 1].x - pts[k].x, pts[k + 1].y - pts[k].y))
    tot += seg[k]
  }
  let d = u * tot
  for (let k = 0; k < seg.length; k++) {
    if (d <= seg[k] || k === seg.length - 1) {
      const t = seg[k] > 0 ? Math.min(1, d / seg[k]) : 0
      return { x: pts[k].x + (pts[k + 1].x - pts[k].x) * t, y: pts[k].y + (pts[k + 1].y - pts[k].y) * t }
    }
    d -= seg[k]
  }
  return pts[pts.length - 1]
}

/** The first `shown` fraction of the polyline, starting from end 0 or end 1. */
function partial(pts: P[], shown: number, from: 0 | 1): P[] {
  if (shown >= 1) return pts
  const src = from === 0 ? pts : [...pts].reverse()
  const out: P[] = [src[0]]
  const end = along(src, shown)
  // include whole segments up to the cut
  let tot = 0
  const lens: number[] = []
  for (let k = 0; k < src.length - 1; k++) {
    lens.push(Math.hypot(src[k + 1].x - src[k].x, src[k + 1].y - src[k].y))
    tot += lens[k]
  }
  let acc = 0
  for (let k = 0; k < lens.length; k++) {
    acc += lens[k]
    if (acc < shown * tot) out.push(src[k + 1])
    else break
  }
  out.push(end)
  return out
}
