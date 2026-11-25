import { useEffect, useRef } from 'react'
import { MoreMenu } from './components/MoreMenu'
import { applyMeta } from './i18n'
import { startAnalytics, track } from './analytics'
import { startGame } from './game'

// Phase 1 (render gate): the canvas and the shared pills only. GA is wired as in toy-glass-smash.
export default function App() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    applyMeta('crunch')
    startAnalytics('crunch')
    const g = startGame(ref.current!, {
      onFirst() {
        track('play_start')
      },
    })
    return () => g.dispose()
  }, [])
  return (
    <>
      <canvas ref={ref} />
      <MoreMenu current="crunch" />
    </>
  )
}
