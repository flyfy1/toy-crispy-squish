// Crispy Squish / 脆皮捏捏: a crumb-fried squishy on greaseproof paper. Press and hold: the panko crust
// crazes, chunks snap off and tumble onto the paper, the milky filling underneath squishes. When the crust
// is off, the filling is yours to squeeze; then a fresh one.
// Canvas 2D. The crust is one baked texture cut into ragged cells (fry/crust.ts), so it is seamless until it cracks.
import { BH, bakeCrust, bakeFilling, bakeSprite, buildCells, clamp, inside, makeCanvas, mulberry32, pathPoly, type Cell, type P, type Sprite } from './fry/crust'
import { buzz, sfx } from './fry/sound'

export interface GameApi {
  dispose(): void
  next(): void
  snap(): HTMLCanvasElement | null
}
export interface GameHooks {
  onFirst(): void
  onPress(): void
  /** the crust is all off: blocks so far, seconds from the first press on this block */
  onDone(n: number, secs: number): void
}

const Q = new URLSearchParams(location.search)
const DEV = import.meta.env.DEV
const SHOT = Q.get('shot')

interface Ptr {
  id: number
  x: number // local
  y: number
  p: number // pressure 0..1
  held: number // s
}
interface Bit {
  cell: number // -1 for a crumb
  x: number // screen px
  f: number // floor y, screen px
  z: number // height, px
  vx: number
  vf: number
  vz: number
  th: number
  w: number
  ph: number // flip angle
  wp: number
  size: number
  col: string
  bounces: number
}

const CRUMB_COLS = ['#E3A445', '#D08A33', '#F0C066', '#B8702A', '#C98235', '#F6D58A']

export function startGame(canvas: HTMLCanvasElement, hooks: GameHooks): GameApi {
  const ctx = canvas.getContext('2d', { alpha: false })!
  let w = 0
  let h = 0
  let dpr = 1
  let S = 150
  let cx = 0
  let base = 0 // screen y of the block's floor line
  let bg: HTMLCanvasElement | null = null
  let back: HTMLCanvasElement | null = null
  let front: HTMLCanvasElement | null = null
  let seed = DEV && Q.has('seed') ? Number(Q.get('seed')) >>> 0 : (Math.random() * 1e9) >>> 0
  let rnd = mulberry32(seed)

  // ---------- the block ----------
  let cells: Cell[] = []
  let sprites: Sprite[] = []
  let gone: boolean[] = []
  let dmg: number[] = []
  let cracked: boolean[] = []
  let stuck: { x: number; y: number; s: number; a: number; col: string }[] = []
  let left = 0
  let phase: 'crust' | 'clearing' | 'bare' = 'crust'
  let clearT = 0
  let firstPress = -1
  let blocks = 0
  let sq = 0 // squash
  let sqv = 0
  let dropZ = 0 // a new block falling in, units
  let dropV = 0
  let pressT = 0 // total time pressed, for the oil stain
  let debrisFade = 1
  const ptrs: Ptr[] = []
  const bits: Bit[] = []
  let first = true
  let frozen = false
  let time = 0

  const layout = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    w = window.innerWidth
    h = window.innerHeight
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    canvas.style.width = w + 'px'
    canvas.style.height = h + 'px'
    S = Math.round(clamp(Math.min(w * 0.4, h * 0.3), 110, 230))
    cx = Q.get('og') === '1' ? w * 0.66 : w / 2
    base = h * 0.5 + BH * S * 0.9
    bg = bakeBg()
    back = makeCanvas(w * dpr, h * dpr)
    front = makeCanvas(w * dpr, h * dpr)
  }

  let filling: ReturnType<typeof bakeFilling> | null = null
  const bake = () => {
    filling = bakeFilling(S, dpr, seed)
    const crust = bakeCrust(S, dpr, seed)
    const r2 = mulberry32(seed ^ 0x2545f491)
    sprites = cells.map((c) => bakeSprite(c, crust, dpr, r2))
  }

  const newBlock = () => {
    rnd = mulberry32(seed)
    cells = buildCells(seed, 60)
    gone = cells.map(() => false)
    dmg = cells.map(() => 0)
    cracked = cells.map(() => false)
    stuck = []
    left = cells.length
    phase = 'crust'
    firstPress = -1
    bake()
  }

  // ---------- background: a light wood table, a sheet of greaseproof paper ----------
  function bakeBg() {
    const c = makeCanvas(w * dpr, h * dpr)
    const g = c.getContext('2d')!
    g.scale(dpr, dpr)
    const tb = g.createLinearGradient(0, 0, 0, h)
    tb.addColorStop(0, '#EEDDC4')
    tb.addColorStop(1, '#E2CBAA')
    g.fillStyle = tb
    g.fillRect(0, 0, w, h)
    const r = mulberry32(77)
    // wood grain: long, faint, slightly wavy lines
    for (let i = 0; i < 70; i++) {
      const y = r() * h
      g.strokeStyle = `rgba(150,105,60,${0.03 + r() * 0.05})`
      g.lineWidth = 0.6 + r() * 1.6
      g.beginPath()
      g.moveTo(-10, y)
      for (let x = 0; x <= w + 20; x += 40) g.lineTo(x, y + Math.sin(x * 0.006 + i) * 6 + (r() - 0.5) * 1.5)
      g.stroke()
    }
    // the paper: a square, a little turned, with a soft shadow and two fold lines
    const pw = Math.min(w * 0.92, S * 2.9)
    const ph = pw * 0.92
    g.save()
    g.translate(cx, base - BH * S * 0.75)
    g.rotate(-0.045)
    g.shadowColor = 'rgba(90,60,30,0.18)'
    g.shadowBlur = 14
    g.shadowOffsetY = 4
    g.fillStyle = '#FAF5EA'
    g.beginPath()
    g.moveTo(-pw / 2, -ph / 2)
    // a slightly wavy torn top edge (it came off a roll)
    for (let x = -pw / 2; x <= pw / 2; x += 6) g.lineTo(x, -ph / 2 + (r() - 0.5) * 1.6)
    g.lineTo(pw / 2, ph / 2)
    g.lineTo(-pw / 2, ph / 2)
    g.closePath()
    g.fill()
    g.shadowColor = 'transparent'
    const sh = g.createLinearGradient(-pw / 2, -ph / 2, pw / 2, ph / 2)
    sh.addColorStop(0, 'rgba(255,255,255,0.5)')
    sh.addColorStop(1, 'rgba(225,212,190,0.35)')
    g.fillStyle = sh
    g.fillRect(-pw / 2, -ph / 2, pw, ph)
    g.strokeStyle = 'rgba(170,150,120,0.16)'
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(-pw / 2, ph * 0.08)
    g.lineTo(pw / 2, ph * 0.02)
    g.moveTo(pw * 0.1, -ph / 2)
    g.lineTo(pw * 0.14, ph / 2)
    g.stroke()
    g.restore()
    return c
  }

  // ---------- local <-> screen ----------
  const sx = () => 1 + 0.55 * sq
  const sy = () => 1 - sq
  const floorY = () => base - dropZ * S
  const toScreen = (p: P) => ({ x: cx + p.x * S * sx(), y: floorY() - (BH - p.y) * S * sy() })
  const toLocal = (X: number, Y: number) => ({ x: (X - cx) / (S * sx()), y: BH - (floorY() - Y) / (S * sy()) })

  // ---------- breaking ----------
  const pop = (i: number, from: P | null) => {
    if (gone[i]) return
    gone[i] = true
    left--
    const c = cells[i]
    const sc = toScreen(c.c)
    // aim each chip at a spot on the paper around the block (sides and front, rarely behind), then throw it there
    const G = 7.5 * S
    const fx = from ? (c.c.x - from.x) * 0.5 : 0
    const throwTo = (spread: number, ring: number, ringJ: number) => {
      const a = Math.atan2(Math.max(c.c.y * 1.4, -0.25) + (rnd() - 0.5) * spread, c.c.x + fx + (rnd() - 0.5) * spread)
      const f0 = base - 0.3 * S + (c.c.y / BH) * 0.25 * S
      const z0 = Math.max(2, f0 - sc.y)
      const vz = S * (0.25 + rnd() * 0.75)
      const T = (vz + Math.sqrt(vz * vz + 2 * G * z0)) / G
      const tx = clamp(cx + Math.cos(a) * S * (ring + rnd() * ringJ), 14, w - 14)
      const tf = base - 0.3 * S + Math.sin(a) * S * (0.42 + rnd() * 0.3) * (ring / 1.05)
      return { x: sc.x, f: sc.y + z0, z: z0, vx: (tx - sc.x) / T, vf: (tf - (sc.y + z0)) / T, vz }
    }
    bits.push({
      cell: i,
      ...throwTo(0.5, 1.02, 0.42),
      th: 0,
      w: (rnd() - 0.5) * 9,
      ph: 0,
      wp: (rnd() - 0.5) * (rnd() < 0.7 ? 5 : 14),
      size: c.r,
      col: '',
      bounces: 0,
    })
    const n = 5 + ((rnd() * 6) | 0)
    for (let k = 0; k < n; k++) {
      const t = throwTo(1.6, 0.9, 0.7)
      bits.push({
        cell: -1,
        ...t,
        x: t.x + (rnd() - 0.5) * c.r * S,
        vz: t.vz * (0.6 + rnd() * 0.8),
        th: rnd() * 6,
        w: (rnd() - 0.5) * 20,
        ph: 0,
        wp: 0,
        size: 0.9 + rnd() * 2.4,
        col: CRUMB_COLS[(rnd() * CRUMB_COLS.length) | 0],
        bounces: 0,
      })
    }
    // a few crumbs stay stuck to the filling
    const m = rnd() < 0.5 ? 1 : 0
    for (let k = 0; k < m; k++) {
      const a = rnd() * Math.PI * 2
      const rr = rnd() * c.r * 0.7
      const x = c.c.x + Math.cos(a) * rr
      const y = c.c.y + Math.sin(a) * rr
      if (inside(x, y) > 0.04) stuck.push({ x, y, s: 0.008 + rnd() * 0.012, a: rnd() * 3, col: CRUMB_COLS[(rnd() * CRUMB_COLS.length) | 0] })
    }
    for (const j of c.nb) if (!gone[j]) dmg[j] = Math.min(0.95, dmg[j] + 0.14)
    sqv += 0.35 // a little give each time a chunk lets go
    sfx.snap(clamp(c.r / 0.22, 0.6, 1.2))
    buzz(14, 40)
  }

  const step = (dt: number) => {
    time += dt
    // drop-in of a new block
    if (dropZ > 0 || dropV !== 0) {
      dropV -= 14 * dt
      dropZ += dropV * dt
      if (dropZ <= 0) {
        dropZ = 0
        if (dropV < -1.2) {
          sqv += -dropV * 0.12
          sfx.thump()
          buzz(10)
        }
        dropV = 0
      }
    }
    if (debrisFade < 1) debrisFade = Math.min(1, debrisFade + dt * 3)
    // pressure and damage
    const soft = phase === 'bare' ? 1 : left / cells.length
    for (const p of ptrs) {
      p.p = Math.min(1, p.p + dt / 0.3)
      p.held += dt
    }
    if (ptrs.length) pressT += dt
    if (phase === 'crust' && ptrs.length) {
      const spread = ptrs.length > 1 ? 0.25 : 0
      for (let i = 0; i < cells.length; i++) {
        if (gone[i]) continue
        let add = 0
        for (const p of ptrs) {
          const ri = 0.2 + 0.8 * Math.min(1, p.held / 2.6) + spread
          const d = Math.hypot(cells[i].c.x - p.x, cells[i].c.y - p.y)
          add += 1.45 * p.p * Math.exp(-((d / ri) ** 2))
        }
        // the whole crust crazes a little under any squeeze
        const before = dmg[i]
        dmg[i] += (dt * add) / cells[i].tough
        if (dmg[i] < 0.5) dmg[i] += dt * 0.18 * ptrs[0].p * (0.5 + rnd())
        if (!cracked[i] && dmg[i] > 0.32) {
          cracked[i] = true
          sfx.crackle(0.8 + rnd() * 0.4)
          buzz(6, 60)
        }
        if (before < 1 && dmg[i] >= 1) pop(i, ptrs[0])
      }
      if (left <= Math.ceil(cells.length * 0.16)) {
        phase = 'clearing'
        clearT = 0
      }
    }
    if (phase === 'clearing') {
      clearT -= dt
      if (clearT <= 0) {
        // the stragglers let go one by one, the loose ones first
        let bi = -1
        for (let i = 0; i < cells.length; i++) if (!gone[i] && (bi < 0 || dmg[i] > dmg[bi])) bi = i
        if (bi >= 0) {
          pop(bi, ptrs[0] ?? null)
          clearT = 0.055
        } else {
          phase = 'bare'
          blocks++
          const secs = firstPress >= 0 ? Math.max(0.1, time - firstPress) : 0
          buzz([18, 40, 28], 0)
          hooks.onDone(blocks, Math.round(secs * 10) / 10)
        }
      }
    }
    // squash: the crust holds the shape; the filling gives
    const target = (phase === 'bare' ? 0.035 : 0) + (ptrs.length ? Math.max(...ptrs.map((p) => p.p)) * (0.035 + 0.2 * (1 - soft) + (phase === 'bare' ? 0.06 : 0)) : 0)
    sqv += (target - sq) * 260 * dt
    sqv *= Math.exp(-(phase === 'bare' ? 7 : 14) * dt)
    sq = clamp(sq + sqv * dt, -0.12, 0.32)
    // chips and crumbs
    const G = 7.5 * S
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i]
      b.vz -= G * dt
      b.z += b.vz * dt
      b.x += b.vx * dt
      b.f += b.vf * dt
      b.th += b.w * dt
      b.ph += b.wp * dt
      if (b.z <= 0) {
        b.z = 0
        if (b.vz < -S * 0.5 && b.bounces < 2) {
          b.vz = -b.vz * (b.cell >= 0 ? 0.28 : 0.35)
          b.vx *= 0.45
          b.vf *= 0.45
          b.w *= 0.4
          // land flat: face up or face down, whichever is nearer
          if (b.cell >= 0) {
            const tgt = Math.round(b.ph / Math.PI) * Math.PI
            b.wp = (tgt - b.ph) * 8
            if (b.bounces === 0) sfx.tick()
          }
          b.bounces++
        } else {
          if (b.cell >= 0) b.ph = Math.round(b.ph / Math.PI) * Math.PI
          stamp(b)
          bits.splice(i, 1)
        }
      }
    }
  }

  // ---------- drawing ----------
  const drawBit = (g: CanvasRenderingContext2D, b: Bit) => {
    const y = b.f - b.z
    if (b.cell < 0) {
      g.save()
      g.translate(b.x, y)
      g.rotate(b.th)
      g.fillStyle = 'rgba(110,60,20,0.35)'
      g.fillRect(-b.size / 2 + 0.6, -b.size / 3 + 0.8, b.size, b.size * 0.66)
      g.fillStyle = b.col
      g.fillRect(-b.size / 2, -b.size / 3, b.size, b.size * 0.66)
      g.restore()
      return
    }
    const c = cells[b.cell]
    const sp = sprites[b.cell]
    const cp = Math.cos(b.ph)
    // shadow on the paper (not while it is over the block: the block is in the way)
    const lift = clamp(b.z / (S * 1.2), 0, 1)
    if (b.f < base - 0.05 * S && Math.abs(b.x - cx) < S * 0.98) g.fillStyle = 'rgba(0,0,0,0)'
    else g.fillStyle = `rgba(110,70,30,${0.22 * (1 - lift)})`
    g.beginPath()
    g.ellipse(b.x + 2, b.f + 2, c.r * S * (0.75 + lift * 0.3), c.r * S * 0.3, 0, 0, Math.PI * 2)
    g.fill()
    g.save()
    g.translate(b.x, y)
    g.rotate(b.th)
    // the chip's thickness: its fried edge peeks out below as it tilts
    const th = 3.2 + c.r * S * 0.025
    g.save()
    g.scale(1, Math.max(0.12, Math.abs(cp)))
    g.fillStyle = cp > 0 ? '#8E4E17' : '#B97B33'
    pathPoly(g, c.poly.map((p) => ({ x: p.x - c.c.x, y: p.y - c.c.y })), S, 0, th / Math.max(0.12, Math.abs(cp)))
    g.fill()
    g.restore()
    g.scale(1, Math.max(0.06, Math.abs(cp)) * (cp < 0 ? 1 : 1))
    const img = cp >= 0 ? sp.chip : sp.under
    g.drawImage(img, -sp.ox / dpr, -sp.oy / dpr, img.width / dpr, img.height / dpr)
    g.restore()
  }

  function stamp(b: Bit) {
    const c = b.f >= base - 0.05 * S || Math.abs(b.x - cx) > S * 0.98 ? front : back
    if (!c) return
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawBit(g, b)
  }

  const render = () => {
    const g = ctx
    g.setTransform(1, 0, 0, 1, 0, 0)
    if (bg) g.drawImage(bg, 0, 0)
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    // the oil stain the block leaves on the paper, a little bigger each time
    const oil = Math.min(0.34, 0.05 + blocks * 0.035 + pressT * 0.008)
    const og = g.createRadialGradient(cx, base - BH * S * 0.3, 0, cx, base - BH * S * 0.3, S * (1.05 + Math.min(0.4, blocks * 0.05)))
    og.addColorStop(0, `rgba(222,180,100,${oil})`)
    og.addColorStop(0.7, `rgba(222,180,100,${oil * 0.6})`)
    og.addColorStop(1, 'rgba(222,180,100,0)')
    g.fillStyle = og
    g.beginPath()
    g.ellipse(cx, base - BH * S * 0.3, S * 1.3, S * 0.75, 0, 0, Math.PI * 2)
    g.fill()
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalAlpha = debrisFade
    if (back) g.drawImage(back, 0, 0)
    g.globalAlpha = 1
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    // contact shadow
    const fy = floorY()
    const shw = S * sx() * (1 - Math.min(0.5, dropZ * 0.3))
    const cs = g.createRadialGradient(cx, base, 0, cx, base, shw * 1.1)
    cs.addColorStop(0, `rgba(90,55,20,${0.38 - Math.min(0.3, dropZ * 0.2)})`)
    cs.addColorStop(1, 'rgba(90,55,20,0)')
    g.fillStyle = cs
    g.beginPath()
    g.ellipse(cx, base, shw * 1.1, S * 0.16, 0, 0, Math.PI * 2)
    g.fill()

    // block, in local units
    const kx = S * sx()
    const ky = S * sy()
    g.setTransform(dpr * kx, 0, 0, dpr * ky, dpr * cx, dpr * (fy - BH * ky))
    if (filling) {
      const fc = filling.canvas
      const fk = filling.k
      if (left > 0) g.drawImage(fc, -1.2, -BH - 0.2, fc.width / fk, fc.height / fk)
      else {
        // bare: the filling bulges at the waist when squeezed and wobbles back (drawn in thin strips)
        const N = 90
        const y0 = -BH - 0.06
        const y1 = BH + 0.02
        for (let j = 0; j < N; j++) {
          const ya = y0 + ((y1 - y0) * j) / N
          const yb = y0 + ((y1 - y0) * (j + 1)) / N
          const ym = (ya + yb) / 2
          const prof = Math.sin(clamp((ym + BH) / (2 * BH), 0, 1) * Math.PI) ** 1.4 * (0.6 + 0.4 * ((ym + BH) / (2 * BH)))
          const bx = 1 + sq * 0.75 * prof
          const sy0 = Math.floor((ya + BH + 0.2) * fk)
          const sy1 = Math.ceil((yb + BH + 0.2) * fk) + 1
          g.drawImage(fc, 0, sy0, fc.width, sy1 - sy0, -1.2 * bx, sy0 / fk - BH - 0.2, (fc.width / fk) * bx, (sy1 - sy0) / fk)
        }
      }
    }
    for (const s of stuck) {
      g.save()
      g.translate(s.x, s.y)
      g.rotate(s.a)
      g.fillStyle = 'rgba(120,70,20,0.3)'
      g.fillRect(-s.s + 0.003, -s.s * 0.6 + 0.004, s.s * 2, s.s * 1.2)
      g.fillStyle = s.col
      g.fillRect(-s.s, -s.s * 0.6, s.s * 2, s.s * 1.2)
      g.restore()
    }
    if (left > 0) {
      // the crust's bed (hides hairline seams) with its shadow onto the filling
      g.save()
      g.shadowColor = 'rgba(110,60,15,0.42)'
      g.shadowBlur = 7 * dpr
      g.shadowOffsetX = 1 * dpr
      g.shadowOffsetY = 3 * dpr
      g.fillStyle = '#B9752D'
      g.beginPath()
      for (let i = 0; i < cells.length; i++) {
        if (gone[i]) continue
        const p = cells[i].poly
        g.moveTo(p[0].x, p[0].y)
        for (let j = 1; j < p.length; j++) g.lineTo(p[j].x, p[j].y)
        g.closePath()
      }
      g.fill()
      g.restore()
      g.lineJoin = 'round'
      g.lineWidth = 1.2 / S
      g.strokeStyle = '#B9752D'
      g.stroke()
      // cracked cells: a dark crack bed and a pale broken edge
      for (let i = 0; i < cells.length; i++) {
        if (gone[i] || !cracked[i]) continue
        g.fillStyle = '#4E260A'
        pathPoly(g, cells[i].poly)
        g.fill()
      }
      for (let i = 0; i < cells.length; i++) {
        if (gone[i]) continue
        const c = cells[i]
        const sp = sprites[i]
        const cr = cracked[i] ? clamp((dmg[i] - 0.32) / 0.6, 0.15, 1) : 0
        g.save()
        if (cr > 0) {
          const s = 1 - 0.045 * cr - 0.012
          g.translate(c.c.x, c.c.y - 0.008 * cr)
          g.scale(s, s)
          g.translate(-c.c.x, -c.c.y)
          // the broken side of the crust: pale crumb, a little below the top
          g.fillStyle = '#E9C47A'
          pathPoly(g, c.poly, 1, 0, 0.014)
          g.fill()
        }
        const k = S * dpr
        g.drawImage(sp.top, c.c.x - sp.ox / k, c.c.y - sp.oy / k, sp.top.width / k, sp.top.height / k)
        g.restore()
      }
    }
    // the finger: a soft dent with a lit lip (deep in the bare filling, shallow on the crust)
    for (const p of ptrs) {
      const bare = left === 0
      const r = (bare ? 0.24 : 0.18) + 0.08 * p.p
      const a = (bare ? 0.26 : 0.1) * p.p
      const dg = g.createRadialGradient(p.x - 0.02, p.y - 0.04, 0, p.x, p.y, r)
      dg.addColorStop(0, `rgba(140,95,40,${a})`)
      dg.addColorStop(0.6, `rgba(140,95,40,${a * 0.45})`)
      dg.addColorStop(1, 'rgba(140,95,40,0)')
      g.fillStyle = dg
      g.beginPath()
      g.ellipse(p.x, p.y, r, r * 0.8, 0, 0, Math.PI * 2)
      g.fill()
      if (bare) {
        // the lip the dent pushes up, catching the light on its far side
        g.strokeStyle = `rgba(255,255,248,${0.55 * p.p})`
        g.lineWidth = 0.022
        g.beginPath()
        g.ellipse(p.x, p.y + 0.01, r * 0.78, r * 0.6, 0, 0.15 * Math.PI, 0.85 * Math.PI)
        g.stroke()
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalAlpha = debrisFade
    if (front) g.drawImage(front, 0, 0)
    g.globalAlpha = 1
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    for (const b of bits) drawBit(g, b)
  }

  // ---------- input ----------
  const onDown = (e: PointerEvent) => {
    if (frozen) return
    sfx.unlock()
    if (first) {
      first = false
      hooks.onFirst()
    }
    const p = toLocal(e.clientX, e.clientY)
    if (inside(p.x, p.y) < -0.12 || dropZ > 0.05) return
    if (phase === 'crust' && firstPress < 0) firstPress = time
    ptrs.push({ id: e.pointerId, x: p.x, y: p.y, p: 0.15, held: 0 })
    canvas.setPointerCapture?.(e.pointerId)
    if (phase === 'bare' || left < cells.length * 0.5) sfx.squelch(phase === 'bare' ? 1 : 0.6)
    hooks.onPress()
  }
  const onMove = (e: PointerEvent) => {
    const ptr = ptrs.find((q) => q.id === e.pointerId)
    if (!ptr) return
    const p = toLocal(e.clientX, e.clientY)
    const d = Math.hypot(p.x - ptr.x, p.y - ptr.y)
    ptr.x = clamp(p.x, -1, 1)
    ptr.y = clamp(p.y, -BH, BH)
    ptr.held += d * 0.8 // dragging around spreads it faster
  }
  const onUp = (e: PointerEvent) => {
    const i = ptrs.findIndex((q) => q.id === e.pointerId)
    if (i >= 0) ptrs.splice(i, 1)
  }
  canvas.addEventListener('pointerdown', onDown)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
  const onResize = () => {
    layout()
    bake()
  }
  window.addEventListener('resize', onResize)
  const noMenu = (e: Event) => e.preventDefault()
  canvas.addEventListener('contextmenu', noMenu)

  layout()
  newBlock()

  let raf = 0
  let last = performance.now()
  const tick = (now: number) => {
    const dt = Math.min(0.033, (now - last) / 1000)
    last = now
    if (!frozen) {
      step(dt)
      render()
    }
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)

  const next = () => {
    seed = (seed * 1103515245 + 12345) >>> 0
    debrisFade = 0
    back?.getContext('2d')!.clearRect(0, 0, back.width, back.height)
    front?.getContext('2d')!.clearRect(0, 0, front.width, front.height)
    bits.length = 0
    ptrs.length = 0
    newBlock()
    dropZ = 2.4
    dropV = 0
  }

  const snap = () => {
    const W = Math.round(S * 2.8)
    const H = Math.round(S * 2.4)
    const c = makeCanvas(W * dpr, H * dpr)
    c.getContext('2d')!.drawImage(canvas, (cx - W / 2) * dpr, (base - BH * S - S * 0.8) * dpr, W * dpr, H * dpr, 0, 0, W * dpr, H * dpr)
    return c
  }

  // ---------- dev: ?shot= states driven through the real model ----------
  if (DEV) {
    const run = (secs: number) => {
      for (let t = 0; t < secs; t += 1 / 60) step(1 / 60)
    }
    const hold = (x: number, y: number) => {
      const p: Ptr = { id: 900 + ptrs.length, x, y, p: 0.15, held: 0 }
      ptrs.push(p)
      if (firstPress < 0) firstPress = time
      return p
    }
    const win = window as unknown as { __toy: unknown }
    win.__toy = {
      run,
      hold,
      release: () => (ptrs.length = 0),
      render,
      next,
      freeze: () => (frozen = true),
      state: () => ({ left, phase, bits: bits.length, blocks, S, cx, base }),
    }
    if (SHOT) {
      if (SHOT === 'crack') {
        hold(-0.15, -0.1)
        run(0.55)
      } else if (SHOT === 'chips') {
        hold(0.3, -0.15)
        run(1.25)
      } else if (SHOT === 'half') {
        hold(-0.25, 0)
        run(1.9)
        ptrs.length = 0
        run(0.12)
      } else if (SHOT === 'bare') {
        hold(0, 0)
        run(6)
        ptrs.length = 0
        run(1.5)
      } else if (SHOT === 'squeeze') {
        hold(0, 0)
        run(6)
        ptrs.length = 0
        run(1.5)
        hold(0.1, -0.1)
        run(0.4)
      } else if (SHOT === 'next') {
        hold(0, 0)
        run(6)
        ptrs.length = 0
        run(1)
        next()
        run(1.2)
      }
      frozen = true
      render()
    }
  }

  return {
    next,
    snap,
    dispose() {
      cancelAnimationFrame(raf)
      canvas.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('resize', onResize)
      canvas.removeEventListener('contextmenu', noMenu)
    },
  }
}
