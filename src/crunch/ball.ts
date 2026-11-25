// One crispy ball: plates and cracks (state + pressure/damage model) and its drawing, layers L2 to L9 of the spec.
// Unit coordinates: R = 1, origin at the ball centre, y down.
import { type Chip, type Flake, type FlakeWorld, MAX_AIRBORNE, airborne, crumbTri } from './flakes'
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
  poly: P[] // unit coords, already pulled toward the hinge
  hinge: P
  curl: Spring // 0 lying on the filling .. 1 curled well up
  axis: number // hinge -> free edge direction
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
  sqx = new Spring(1, 1, 320, 16)
  sqy = new Spring(1, 1, 320, 16)
  glitter: { x: number; y: number; r: number; ph: number; per: number; gold: boolean }[] = []
  ev: BallEvents = { ticks: 0, snaps: 0, bulges: 0 }
  lastPress: P = { x: 0, y: 0 }
  bottomPlate = -1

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
    for (const s of this.stuck) s.curl.step(dt)
    for (const e of edges) if (e.open > 0) e.shown = Math.min(1, e.shown + dt / 0.05)
    // the soft body stays about the shell's size; once the shell is gone it settles a little lower and wider
    const g = this.g
    this.sx.target = 1 + 0.08 * g
    this.sy.target = 1 - 0.07 * g
    this.sx.step(dt)
    this.sy.step(dt)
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
    // the filling puffs out through the new hole (one overshoot)
    this.bulge[i] = new Spring(0, 1, 220, 9)
    for (const ei of pl.edges) this.set.edges[ei].open = 1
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

  /** Split the plate into 2 or 3 thin chips. Most stay hinged at the crack and curl up; a few pop off and drop. */
  private shatter(i: number, wd: FlakeWorld, pv: P) {
    const rnd = this.rnd
    const pl = this.set.plates[i]
    const poly = pl.poly
    const n = 2 + (rnd() < 0.5 ? 1 : 0)
    const c0 = polyCentroid(poly)
    const cen = { x: c0.x + (rnd() - 0.5) * Math.sqrt(pl.area) * 0.3, y: c0.y + (rnd() - 0.5) * Math.sqrt(pl.area) * 0.3 }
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
      const target = (tot / n) * (0.8 + rnd() * 0.4)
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
    const nn = pl.n
    const ln = Math.hypot(nn[0], nn[1]) || 1
    for (const piece of pieces) {
      // hinge: the middle of the piece's outer run (where it is still held by the crack edge)
      const outer = piece.slice(1)
      const hinge = along(outer, 0.5)
      const pc = polyCentroid(piece)
      const fly = rnd() < 0.3 && airborne(wd) < MAX_AIRBORNE
      if (!fly) {
        const k2 = 0.72 + rnd() * 0.14
        const small = piece.map((p) => ({ x: hinge.x + (p.x - hinge.x) * k2, y: hinge.y + (p.y - hinge.y) * k2 }))
        const curl = new Spring(0, 0.35 + rnd() * 0.5, 160, 12)
        this.stuck.push({ poly: small, hinge, curl, axis: Math.atan2(pc.y - hinge.y, pc.x - hinge.x) })
        continue
      }
      const chip = this.chipOf(piece, pc, rnd)
      // a short drop: a nudge outward, mostly falling; drag keeps it within ~0.3 R
      const sp = 0.15 + rnd() * 0.3
      wd.fly.push(this.flake(chip, pc, (nn[0] / ln) * sp + pv.x * 0.08, (nn[1] / ln) * sp * 0.5 + pv.y * 0.08 - 0.25, rnd))
    }
    if (rnd() < 0.5) {
      const pc = { x: c0.x + (rnd() - 0.5) * Math.sqrt(pl.area), y: c0.y + (rnd() - 0.5) * Math.sqrt(pl.area) }
      const f = this.flake(null, pc, (rnd() - 0.5) * 0.4, -0.2, rnd)
      f.color = rnd() < 0.5 ? mix(this.cw.base, '#FFFFFF', 0.3) : this.cw.base
      wd.fly.push(f)
    }
  }

  private chipOf(piece: P[], pc: P, rnd: RNG): Chip {
    const R = this.sprite.R
    return {
      poly: piece.map((p) => ({ x: (p.x - pc.x) * R * 0.92, y: (p.y - pc.y) * R * 0.92 })),
      base: this.cw.base,
      under: mix(this.cw.base, this.cw.filler, 0.22),
      axis: rnd() * TAU,
    }
  }

  private flake(chip: Chip | null, at: P, vx: number, vy: number, rnd: RNG): Flake {
    return {
      chip,
      color: '',
      tri: chip ? [] : crumbTri(rnd),
      x: at.x,
      y: at.y,
      vx,
      vy,
      th: rnd() * TAU,
      w: (1.5 + rnd() * 3) * (rnd() < 0.5 ? -1 : 1),
      ph: rnd() * 0.6,
      wp: (2 + rnd() * 4) * (rnd() < 0.5 ? -1 : 1),
      land: 0.92 + rnd() * 0.3,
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

  /** Outward puff of the soft body at angle th (fraction of R): where rim plates are gone it swells 4 to 8%. */
  private puffAt(th: number) {
    let p = 0
    this.set.plates.forEach((pl, i) => {
      const b = this.bulge[i]
      if (!b || !pl.rim) return
      const a = Math.atan2(pl.c.y, pl.c.x)
      let d = Math.abs(th - a)
      if (d > Math.PI) d = TAU - d
      p = Math.max(p, Math.exp(-((d / 0.3) ** 2)) * b.x)
    })
    return 0.06 * p
  }

  /** L3 to L9, in screen space; pointers in ball units for the dent. */
  draw(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, ptrs: Pointer[], time: number) {
    const { plates, edges } = this.set
    const st = this.state
    g.save()
    g.translate(cx, cy + R)
    g.scale(this.sqx.x, this.sqy.x)
    g.translate(0, -R)
    const S = 2 * R + 2 * this.sprite.pad
    const spX = -R - this.sprite.pad
    const anyDamage = this.gone > 0 || edges.some((e) => e.open > 0.45)

    // L3: the soft body, the shell's size, bottom resting on the mat
    const fsx = this.sx.x
    const fsy = this.sy.x
    const BR = 0.985
    const fsag = 0.975 * R - BR * R * fsy
    const slump = clamp((fsx - 1) / 0.08, 0, 1.2)
    const fmap = (p: P) => ({ x: p.x * R * fsx, y: p.y * R * fsy + fsag })
    const bodyPath = () => {
      const N = 72
      g.beginPath()
      for (let k = 0; k <= N; k++) {
        const th = (k / N) * TAU
        const c = Math.cos(th)
        const sn = Math.sin(th)
        const puff = 1 + this.puffAt(th) + slump * (0.012 * Math.sin(3 * th + this.seed) + 0.008 * Math.sin(5 * th + 2 * this.seed))
        const a = BR * R * fsx * puff
        const b = BR * R * fsy * puff
        const x = a * c * (1 + 0.05 * slump * Math.max(0, sn))
        const y = (sn > 0 ? b * Math.pow(sn, 1 - 0.3 * slump) : b * sn) + fsag
        if (k === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
      g.closePath()
    }
    const holesPath = (scale = 1) => {
      g.beginPath()
      plates.forEach((pl, i) => {
        if (st[i] === GONE) pathPoly(g, scale === 1 ? pl.poly : pl.poly.map((p) => ({ x: p.x * scale, y: p.y * scale })), R)
      })
    }
    if (anyDamage) {
      g.save()
      if (!this.collapsed) {
        // inside the shell; outside the disc it only shows next to rim holes
        g.beginPath()
        g.arc(0, 0, R, 0, TAU)
        plates.forEach((pl, i) => {
          if (st[i] === GONE && pl.rim) pathPoly(g, pl.poly.map((p) => ({ x: p.x * 1.2, y: p.y * 1.2 })), R)
        })
        g.clip()
      }
      bodyPath()
      // matte satin: a gentle gradient, no wet highlights
      const gr = g.createRadialGradient(-0.3 * R, -0.35 * R + fsag, 0, -0.3 * R, -0.35 * R + fsag, 1.35 * R * fsx)
      gr.addColorStop(0, mix(this.cw.filler, '#FFFFFF', 0.3))
      gr.addColorStop(0.5, this.cw.filler)
      gr.addColorStop(1, mix(this.cw.filler, '#3A2A40', 0.22))
      g.fillStyle = gr
      g.fill()
      bodyPath()
      g.clip()
      // a broad satin sheen
      const sh = g.createRadialGradient(-0.34 * R, -0.42 * R + fsag, 0, -0.34 * R, -0.42 * R + fsag, 0.55 * R)
      sh.addColorStop(0, 'rgba(255,255,255,0.22)')
      sh.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = sh
      g.fillRect(-1.5 * R, -1.5 * R, 3 * R, 3 * R)
      this.drawGlitter(g, R, time, fsx, fsy, fsag)
      // the filling pushes out through each opening: pinched dark where it meets the shell edge, the puffed
      // middle catching the light. One shape for all holes, so neighbouring holes swell as one bulge.
      if (this.gone > 0 && !this.collapsed) {
        const amp = 1
        const ring = (dx: number, dy: number, color: string, blur: number) => {
          g.save()
          holesPath()
          g.clip()
          g.shadowColor = color
          g.shadowBlur = blur
          g.shadowOffsetX = dx
          g.shadowOffsetY = dy
          g.beginPath()
          g.rect(-3 * R, -3 * R, 6 * R, 6 * R)
          plates.forEach((pl, i) => {
            if (st[i] === GONE) pathPoly(g, [...pl.poly].reverse(), R)
          })
          g.fillStyle = '#000'
          g.fill()
          g.restore()
        }
        ring(-0.03 * R * amp, -0.04 * R * amp, mix(this.cw.filler, '#3A2A40', 0.5, 0.7), 0.07 * R)
        ring(0.025 * R, 0.03 * R, 'rgba(255,255,255,0.45)', 0.05 * R)
        // the thin shell casts a thin shadow into the opening
        g.beginPath()
        plates.forEach((pl, i) => {
          if (st[i] !== GONE) pathPoly(g, pl.poly, R, 0.01 * R, 0.015 * R)
        })
        g.fillStyle = 'rgba(58,30,50,0.2)'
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

    // the edge of a thin coat around each opening: a hairline of translucent wax
    if (this.gone > 0) {
      g.save()
      holesPath()
      g.clip()
      plates.forEach((pl, i) => {
        if (st[i] !== GONE) return
        for (const ei of pl.edges) {
          const e = edges[ei]
          if (st[e.a === i ? e.b : e.a] === GONE) continue
          g.beginPath()
          g.moveTo(e.pts[0].x * R, e.pts[0].y * R)
          for (let k = 1; k < 4; k++) g.lineTo(e.pts[k].x * R, e.pts[k].y * R)
          g.lineWidth = Math.max(2, 0.026 * R)
          g.lineJoin = 'round'
          g.strokeStyle = mix(this.cw.base, '#FFF6EA', 0.5, 0.9)
          g.stroke()
        }
      })
      g.restore()
    }

    // L6: cracks (fallback of section 9: a dark gap, and the filling's colour at the bottom of a wide one)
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
      }
      g.lineCap = 'round'
      g.lineJoin = 'round'
      if (e.open < 0.15) {
        line(0, nx, ny)
        g.lineWidth = 1
        g.strokeStyle = `rgba(60,30,45,${(e.open / 0.15) * 0.5})`
        g.stroke()
        continue
      }
      const w = 1 + e.open * 0.045 * R
      const deep = smooth(0.35, 1, e.open)
      line(0, nx, ny)
      g.lineWidth = w
      g.strokeStyle = mix(this.cw.filler, '#24131E', 0.72)
      g.stroke()
      if (deep > 0) {
        line((-0.15 * w) / R, nx, ny)
        g.lineWidth = Math.max(0.8, w * 0.6 * deep)
        g.strokeStyle = mix(this.cw.filler, INK, 0.2, deep)
        g.stroke()
      }
      const off = (w / 2 + 0.5) / R
      line(off, nx, ny)
      g.lineWidth = 1
      g.strokeStyle = 'rgba(60,30,45,0.4)'
      g.stroke()
      line(-off, nx, ny)
      g.lineWidth = 1
      g.strokeStyle = mix(this.cw.base, '#FFFFFF', 0.6, 0.8)
      g.stroke()
    }

    // L5b: loose plates: a thin coat lifting at the edge (soft shadow under it, a translucent rim)
    plates.forEach((pl, i) => {
      if (st[i] === GONE || still(i)) return
      const lift = this.lift[i].x
      const tx = this.tx[i].x
      const ty = this.ty[i].x
      const nn = pl.n
      const ox = (nn[0] * lift * 0.035 + tx * 0.018) * R
      const oy = (nn[1] * lift * 0.035 + ty * 0.018) * R
      const sc = 1 - 0.03 * lift
      const cX = pl.c.x * R
      const cY = pl.c.y * R
      const shifted = pl.poly.map((p) => ({ x: (cX + (p.x * R - cX) * sc + ox) / R, y: (cY + (p.y * R - cY) * sc + oy) / R }))
      if (lift > 0.02) {
        // the gap under the lifted coat shows the filling's colour, in shadow
        g.beginPath()
        pathPoly(g, pl.poly, R)
        g.fillStyle = mix(this.cw.filler, '#3A2A40', 0.45)
        g.fill()
        g.beginPath()
        pathPoly(g, shifted, R, 0.01 * R * lift, 0.016 * R * lift)
        g.fillStyle = `rgba(58,30,50,${0.22 * Math.min(1, lift)})`
        g.fill()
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
      if (d > 0) g.fillStyle = `rgba(255,255,255,${clamp(d * 1.6, 0, 0.25)})`
      else g.fillStyle = mix(INK, INK, 0, clamp(-d * 1.2, 0, 0.15))
      g.fillRect(-R * 2, -R * 2, R * 4, R * 4)
      if (this.glint[i] > 0) {
        g.fillStyle = `rgba(255,255,255,${0.35 * this.glint[i]})`
        g.fillRect(-R * 2, -R * 2, R * 4, R * 4)
      }
      g.restore()
      if (lift > 0.1) {
        g.beginPath()
        pathPoly(g, shifted, R)
        g.lineWidth = 1
        g.lineJoin = 'round'
        g.strokeStyle = mix(this.cw.base, '#FFFFFF', 0.6, 0.7)
        g.stroke()
      }
    })

    // L4: chips still hinged at the crack, curling up like peeling paint
    for (const s of this.stuck) {
      const cu = clamp(s.curl.x, 0, 1.2)
      const h = fmap(s.hinge)
      const ca = Math.cos(cu * 1.1) // foreshortening as it curls toward the viewer
      const ax = Math.cos(s.axis)
      const ay = Math.sin(s.axis)
      const pts = s.poly.map((p) => {
        const q = fmap(p)
        const vx = q.x - h.x
        const vy = q.y - h.y
        const along = vx * ax + vy * ay
        const across = -vx * ay + vy * ax
        const a2 = along * ca
        return { x: h.x + a2 * ax - across * ay, y: h.y + a2 * ay + across * ax }
      })
      // soft shadow under the free edge
      g.beginPath()
      pathPoly(g, pts, 1, 0.012 * R * cu + 0.5, 0.018 * R * cu + 0.8)
      g.fillStyle = `rgba(58,30,50,${0.1 + 0.14 * cu})`
      g.fill()
      let ext = 0
      for (const p of pts) ext = Math.max(ext, Math.hypot(p.x - h.x, p.y - h.y))
      g.beginPath()
      pathPoly(g, pts, 1)
      // concave side in shadow near the hinge, the curled-up free edge turned to the light
      const gr = g.createLinearGradient(h.x, h.y, h.x + ax * ext, h.y + ay * ext)
      gr.addColorStop(0, mix(this.cw.base, INK, 0.2))
      gr.addColorStop(0.5, mix(this.cw.base, '#FFFFFF', 0.12))
      gr.addColorStop(1, mix(this.cw.base, '#FFFFFF', 0.25 + 0.2 * cu))
      g.fillStyle = gr
      g.fill()
      g.lineWidth = 1
      g.lineJoin = 'round'
      g.strokeStyle = mix(this.cw.base, '#FFFFFF', 0.6, 0.7)
      g.stroke()
    }

    // L9: dent under each finger, also in the soft body
    for (const p of ptrs) {
      const amt = 0.55 + 0.45 * p.p
      const soft = this.onFiller(p) ? 1.3 : 1
      const x = p.x * R
      const y = p.y * R
      const rr = 0.28 * R * soft
      const dg = g.createRadialGradient(x - 0.06 * R, y - 0.07 * R, 0, x - 0.02 * R, y - 0.02 * R, rr)
      dg.addColorStop(0, `rgba(58,42,64,${0.36 * amt})`)
      dg.addColorStop(0.6, `rgba(58,42,64,${0.14 * amt})`)
      dg.addColorStop(1, 'rgba(58,42,64,0)')
      g.fillStyle = dg
      g.beginPath()
      g.arc(x, y, rr, 0, TAU)
      g.fill()
      const lg = g.createRadialGradient(x - 0.05 * R, y - 0.06 * R, rr * 0.55, x - 0.05 * R, y - 0.06 * R, rr * 1.05)
      lg.addColorStop(0, 'rgba(255,255,255,0)')
      lg.addColorStop(0.6, `rgba(255,255,255,${0.24 * amt})`)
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
    let best = 0
    let bd = 1e9
    this.set.plates.forEach((pl, i) => {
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
      const a = 0.15 + 0.7 * (0.5 + 0.5 * Math.sin(s.ph + (time * TAU) / s.per))
      const x = s.x * 0.95 * R * fsx
      const y = s.y * 0.95 * R * fsy + fsag
      g.fillStyle = s.gold ? mix(this.cw.glitter, this.cw.glitter, 0, a) : `rgba(255,255,255,${a})`
      g.beginPath()
      g.arc(x, y, s.r, 0, TAU)
      g.fill()
      if (a > 0.8 && s.r > 1.4) {
        g.fillRect(x - s.r * 2, y - 0.3, s.r * 4, 0.6)
        g.fillRect(x - 0.3, y - s.r * 2, 0.6, s.r * 4)
      }
    }
  }
}

/** Edge opening for a plate damage: hairline up to 0.42 (a tap), a full crack at 1. */
const openOf = (d: number) => (d >= 1 ? 1 : d <= 0.42 ? d * 0.33 : 0.14 + ((d - 0.42) / 0.58) * 0.86)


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
