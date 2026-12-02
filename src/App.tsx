import { useEffect, useRef, useState } from 'react'
import { MoreMenu, pillClass } from './components/MoreMenu'
import { Hint } from './components/Hint'
import { applyMeta, t, tx } from './i18n'
import { act, startAnalytics, track } from './analytics'
import { arrive, live, peakEvery, stats, trackLanding } from './share'
import { startGame, type GameApi } from './game'

const Q = new URLSearchParams(location.search)
const SHOT = import.meta.env.DEV && Q.has('shot')
const OG = SHOT && Q.get('og') === '1'

type Line = { text: string; id: number }

export default function App() {
  const ref = useRef<HTMLCanvasElement>(null)
  const api = useRef<GameApi | null>(null)
  const [touched, setTouched] = useState(false)
  const [count, setCount] = useState(0)
  const [line, setLine] = useState<Line | null>(null)
  const [next, setNext] = useState(false)
  const lineTimer = useRef<number | undefined>(undefined)

  const say = (text: string, ms = 3400) => {
    setLine({ text, id: Date.now() + Math.random() })
    window.clearTimeout(lineTimer.current)
    lineTimer.current = window.setTimeout(() => setLine(null), ms)
  }

  useEffect(() => {
    applyMeta('crunch')
    startAnalytics('crunch')
    trackLanding()
    // a portal visit (pan's walnuts, which must not be cracked): a tag under the counter pill (top-16 clears it), on the greaseproof paper
    arrive('crunch', ['top-16', 'bg-[#FFFBF0] text-[#4A3426] font-medium'])
    let pressed = false
    const g = startGame(ref.current!, {
      onFirst() {
        setTouched(true)
        track('play_start')
      },
      onPress() {
        pressed = true
        act('squeeze')
      },
      onDone(n, secs) {
        stats.n = n
        setCount(n)
        track('crunch_done', { n, secs_x10: Math.round(secs * 10) })
        say(n === 2 ? t('crunch_eat') : n === 5 ? t('crunch_paper') : tx('crunch_done', { t: secs.toFixed(1) }))
        window.setTimeout(() => setNext(true), 900)
        peakEvery('crunch', n, { snap: g.snap(), data: { n } })
      },
    })
    api.current = g
    live.snap = () => g.snap()
    live.data = () => ({ n: stats.n ?? 0 })
    // nobody has touched it yet: a nudge
    const idle = window.setTimeout(() => !pressed && !SHOT && say(t('crunch_pretty'), 3000), 7000)
    return () => {
      window.clearTimeout(idle)
      g.dispose()
    }
  }, [])

  const fresh = () => {
    setNext(false)
    api.current?.next()
    track('next_block', { n: count })
  }

  return (
    <>
      <canvas ref={ref} />
      {OG && (
        <div className="pointer-events-none fixed inset-y-0 left-0 flex w-[40%] flex-col justify-center gap-3 pl-[5%] text-[#4A3424]">
          <div className="text-[64px] font-extrabold leading-none tracking-tight">{t('name_crunch')}</div>
          <div className="max-w-[18ch] text-[24px] leading-snug text-[#4A3424]/75">{t('hint_crunch')}</div>
          <div className="mt-2 font-mono text-[18px] text-[#B8702A]">crunch.integ.life</div>
        </div>
      )}
      {!SHOT && count > 0 && (
        <div className="pointer-events-none fixed inset-x-0 top-3 z-10 flex justify-center select-none">
          <span className={`${pillClass('crunch')} tabular-nums`}>{tx('crunch_count', { n: count })}</span>
        </div>
      )}
      {!SHOT && line && (
        <div key={line.id} className="crunch-line pointer-events-none fixed inset-x-0 top-[4.5rem] z-10 flex justify-center px-6 select-none">
          <span className="max-w-[340px] rounded-2xl bg-[#FFF9F0]/88 px-3.5 py-1.5 text-center text-[16px] font-medium tracking-wide text-[#4A3424]/90 shadow-[0_4px_14px_rgba(74,58,44,.12)]">{line.text}</span>
        </div>
      )}
      {!SHOT && next && (
        <div className="fixed inset-x-0 bottom-[5.5rem] z-10 flex justify-center select-none" onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" onClick={fresh} className={`${pillClass('crunch')} crunch-pop px-5 text-[15px]`}>
            {t('crunch_next')}
          </button>
        </div>
      )}
      {!SHOT && <Hint text={t('hint_crunch')} hidden={touched} toy="crunch" />}
      {!SHOT && <MoreMenu current="crunch" />}
    </>
  )
}
