// Crispy Squish / 脆皮捏捏: a wax-dipped squishy on a pastel mat. Press and hold; the shell crackles off.
// Phase 1 (render gate): mat, sphere sprite, plates and cracks, cut faces, filling with beads and bulges, flakes,
// and ?shot= states driven through the real damage model. No sound, no UI yet.
// Cozy rules: springs, contact shadows, small sounds. No shake / flash / hit-stop / additive particles.
import { Ball, GONE, LOOSE, type Pointer } from './crunch/ball'
import { type Flake, drawFlake, newWorld, stepFlakes } from './crunch/flakes'
import { COLORWAYS, bakeMat, bakeShadow } from './crunch/sprite'
import { clamp, makeCanvas, mulberry32 } from './crunch/util'

export interface GameApi {
  dispose(): void
}
export interface GameHooks {
  onFirst(): void
}

const params = new URLSearchParams(location.search)
const DEV = import.meta.env.DEV
const SEED = DEV && params.has('seed') ? Number(params.get('seed')) >>> 0 || 7 : (Math.random() * 1e9) >>> 0
const SHOT = DEV ? params.get('shot') : null

declare global {
  interface Window {
    __toy?: Record<string, unknown>
  }
}

export function startGame(canvas: HTMLCanvasElement, hooks: GameHooks): GameApi {
  const ctx = canvas.getContext('2d', { alpha: false })!
  let w = 0
  let h = 0
  let dpr = 1
  let R = 136
  let cx = 0
  let cy = 0
  let mat: HTMLCanvasElement | null = null
  let shadow: HTMLCanvasElement | null = null
  const world = newWorld()
  const rnd = mulberry32(SEED ^ 0x5bd1e995)
  let ballN = 0
  const colorIdx = params.get('color') ? Math.max(0, COLORWAYS.findIndex((c) => c.id === params.get('color'))) : 0
  let ball = new Ball(COLORWAYS[colorIdx % COLORWAYS.length], SEED, ballN, DEV ? params.get('label') || '' : '')
  const ptrs: Pointer[] = []
  let pv = { x: 0, y: 0 }
  let time = 0
  let frozen = false
  let first = true
  let pendingInput = -1
  let inputToDrawMs = -1

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    w = window.innerWidth
    h = window.innerHeight
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    canvas.style.width = w + 'px'
    canvas.style.height = h + 'px'
    R = Math.round(clamp(Math.min(w, h) * 0.33, 96, 190))
    cx = w / 2
    cy = 0.5 * h
    mat = bakeMat(w, h, dpr, cy, R)
    shadow = bakeShadow(R, dpr)
    ball.bake(R, dpr)
    world.backCanvas = makeCanvas(w * dpr, h * dpr)
    world.frontCanvas = makeCanvas(w * dpr, h * dpr)
  }
  resize()

  const stamp = (f: Flake) => {
    const c = f.land < 1 ? world.backCanvas : world.frontCanvas
    if (!c) return
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawFlake(g, f, cx + f.x * R, cy + f.y * R, true)
  }

  const step = (dt: number) => {
    time += dt
    ball.hold(ptrs, dt)
    const maxP = ptrs.reduce((m, p) => Math.max(m, p.p), 0)
    if (ptrs.length) ball.setSquash(maxP)
    ball.step(dt, world, pv)
    stepFlakes(world, dt, rnd, stamp)
    pv.x *= Math.exp(-10 * dt)
    pv.y *= Math.exp(-10 * dt)
  }

  const render = () => {
    const g = ctx
    g.setTransform(1, 0, 0, 1, 0, 0)
    if (mat) g.drawImage(mat, 0, 0)
    if (world.backCanvas) g.drawImage(world.backCanvas, 0, 0)
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (shadow) ball.drawShadow(g, shadow, cx, cy, R)
    ball.draw(g, cx, cy, R, ptrs, time)
    g.setTransform(1, 0, 0, 1, 0, 0)
    if (world.frontCanvas) g.drawImage(world.frontCanvas, 0, 0)
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    for (const f of world.fly) drawFlake(g, f, cx + f.x * R, cy + f.y * R, f.stage > 0)
    if (pendingInput >= 0) {
      inputToDrawMs = performance.now() - pendingInput
      pendingInput = -1
    }
  }

  // ---------- input ----------
  const toBall = (e: PointerEvent) => ({ x: (e.clientX - cx) / R, y: (e.clientY - cy) / R })
  const onDown = (e: PointerEvent) => {
    if (frozen) return
    const p = toBall(e)
    if (first) {
      first = false
      hooks.onFirst()
    }
    if (Math.hypot(p.x, p.y) > 1.02 || ball.collapsed) return
    pendingInput = performance.now()
    const ptr: Pointer = { id: e.pointerId, x: p.x, y: p.y, p: 0, over: 0, vx: 0, vy: 0, fixedP: null }
    ptrs.push(ptr)
    canvas.setPointerCapture?.(e.pointerId)
    ball.press(ptr)
    render() // the dent and the first cracks are in the handler's own frame
  }
  const onMove = (e: PointerEvent) => {
    const ptr = ptrs.find((p) => p.id === e.pointerId)
    if (!ptr) return
    const p = toBall(e)
    pv = { x: clamp((p.x - ptr.x) * 60, -6, 6), y: clamp((p.y - ptr.y) * 60, -6, 6) }
    ptr.x = p.x
    ptr.y = p.y
  }
  const onUp = (e: PointerEvent) => {
    const i = ptrs.findIndex((p) => p.id === e.pointerId)
    if (i < 0) return
    ptrs.splice(i, 1)
    if (!ptrs.length) ball.release()
  }
  canvas.addEventListener('pointerdown', onDown)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
  window.addEventListener('resize', resize)
  const noMenu = (e: Event) => e.preventDefault()
  canvas.addEventListener('contextmenu', noMenu)

  // ---------- loop ----------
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

  // ---------- dev harness and ?shot= states ----------
  const run = (secs: number, each?: () => boolean) => {
    const dt = 1 / 60
    for (let t = 0; t < secs; t += dt) {
      step(dt)
      if (each && each()) break
    }
  }
  const hold = (x: number, y: number, fixedP: number | null = null) => {
    const ptr: Pointer = { id: 900 + ptrs.length, x, y, p: 0, over: 0, vx: 0, vy: 0, fixedP }
    ptrs.push(ptr)
    ball.press(ptr)
    return ptr
  }
  const releaseAll = () => {
    ptrs.length = 0
    ball.release()
  }
  const counts = () => {
    const e = ball.set.edges
    return {
      g: +ball.g.toFixed(2),
      gone: ball.state.filter((s) => s === GONE).length,
      loose: ball.state.filter((s) => s === LOOSE).length,
      cracks: e.filter((x) => x.open >= 0.15 && ball.state[x.a] !== GONE && ball.state[x.b] !== GONE).length,
      hair: e.filter((x) => x.open > 0 && x.open < 0.15).length,
      beads: e.filter((x) => x.beadT >= 0 && ball.state[x.a] !== GONE && ball.state[x.b] !== GONE).length,
      flying: world.fly.length,
      rested: world.rested,
      stuck: ball.stuck.length,
      sides: ball.set.plates.map((p) => p.sides).sort((a, b) => a - b).join(''),
      t: +time.toFixed(2),
    }
  }
  const shot = (name: string) => {
    switch (name) {
      case 'fresh':
        run(0.1)
        break
      case 'first': {
        hold(-0.12, -0.18, 0.02)
        run(0.07)
        break
      }
      case 'beads': {
        const p = hold(0.4, -0.34, 0.5)
        run(3, () => (ball.state.filter((s) => s === LOOSE).length >= 3 && ball.set.edges.filter((e) => e.open >= 0.72).length >= 4) || ball.dmg.some((d) => d > 0.95))
        p.fixedP = 0
        const keep = ball.dmg.slice()
        run(0.3, () => {
          ball.dmg.splice(0, keep.length, ...keep)
          return false
        })
        p.fixedP = 0.5
        p.p = 0.5
        break
      }
      case 'half': {
        hold(-0.42, 0.08)
        run(6, () => ball.g >= 0.45)
        releaseAll()
        run(0.05)
        break
      }
      case 'collapse': {
        hold(0, 0)
        run(6, () => ball.collapsed)
        releaseAll()
        run(0.22)
        break
      }
      case 'blob': {
        hold(0, 0)
        run(6, () => ball.collapsed)
        releaseAll()
        run(3.5)
        break
      }
    }
    frozen = true
    render()
  }

  if (DEV) {
    window.__toy = {
      seed: SEED,
      get inputToDrawMs() {
        return inputToDrawMs
      },
      get R() {
        return R
      },
      get cx() {
        return cx
      },
      get cy() {
        return cy
      },
      ready: true,
      counts,
      freeze() {
        frozen = true
      },
      thaw() {
        frozen = false
        last = performance.now()
      },
      advance(dt: number) {
        frozen = true
        run(dt)
        render()
      },
      newBall() {
        ballN++
        ball = new Ball(COLORWAYS[ballN % COLORWAYS.length], SEED + ballN, ballN)
        ball.bake(R, dpr)
      },
    }
    if (SHOT) shot(SHOT)
  }

  return {
    dispose() {
      cancelAnimationFrame(raf)
      canvas.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('resize', resize)
      canvas.removeEventListener('contextmenu', noMenu)
    },
  }
}
