import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { DEMO_TOUR_ORDER, SCENARIOS, type ScenarioId } from '../domain/scenarios'
import { cx } from '../lib/cx'
import styles from './DemoPlayer.module.css'

const TOUR_INTERVAL = 4500

interface DemoPlayerProps {
  open: boolean
  current: ScenarioId
  playing: boolean
  onPlayingChange: (playing: boolean) => void
  onSelect: (id: ScenarioId, shouldScroll?: boolean) => void
  onClose: () => void
  onOpenDetails: () => void
}

export function DemoPlayer({
  open,
  current,
  playing,
  onPlayingChange,
  onSelect,
  onClose,
  onOpenDetails,
}: DemoPlayerProps) {
  const [timelineOpen, setTimelineOpen] = useState(true)
  const [progress, setProgress] = useState(0)
  const elapsedRef = useRef(0)
  const startedRef = useRef<number | null>(null)
  const currentIndex = Math.max(0, DEMO_TOUR_ORDER.indexOf(current))
  const currentScenario = SCENARIOS[current]

  useEffect(() => {
    if (!open || !playing) return

    const started = performance.now() - elapsedRef.current
    startedRef.current = started
    const update = () => {
      const nextProgress = Math.min(1, (performance.now() - started) / TOUR_INTERVAL)
      elapsedRef.current = nextProgress * TOUR_INTERVAL
      setProgress(nextProgress)
    }
    const progressTimer = window.setInterval(update, 50)
    const stepTimer = window.setTimeout(() => {
      const next = currentIndex + 1
      if (next >= DEMO_TOUR_ORDER.length) {
        setProgress(1)
        elapsedRef.current = TOUR_INTERVAL
        onPlayingChange(false)
        return
      }
      elapsedRef.current = 0
      setProgress(0)
      onSelect(DEMO_TOUR_ORDER[next]!, false)
    }, Math.max(0, TOUR_INTERVAL - elapsedRef.current))

    return () => {
      window.clearInterval(progressTimer)
      window.clearTimeout(stepTimer)
    }
  }, [open, playing, currentIndex, onPlayingChange, onSelect])

  const select = (id: ScenarioId) => {
    onSelect(id, false)
    setProgress(0)
    elapsedRef.current = 0
  }

  const togglePlay = () => {
    if (playing && startedRef.current !== null) {
      const elapsed = Math.min(TOUR_INTERVAL, performance.now() - startedRef.current)
      elapsedRef.current = elapsed
      setProgress(elapsed / TOUR_INTERVAL)
    }
    if (!playing && currentIndex === DEMO_TOUR_ORDER.length - 1) {
      onSelect(DEMO_TOUR_ORDER[0]!, false)
      setProgress(0)
      elapsedRef.current = 0
    }
    onPlayingChange(!playing)
  }

  const move = (delta: number) => {
    const next = Math.min(DEMO_TOUR_ORDER.length - 1, Math.max(0, currentIndex + delta))
    select(DEMO_TOUR_ORDER[next]!)
  }

  if (!open) return null

  return (
    <aside className={styles.player} data-testid="demo-player" aria-label="Демо-тур заявки">
      <div className={styles.dock}>
        <div className={styles.dockControls}>
          <button type="button" className={styles.iconButton} onClick={() => move(-1)} aria-label="Предыдущий шаг" disabled={currentIndex === 0}>
            <ChevronLeft size={18} />
          </button>
          <button type="button" className={styles.playButton} onClick={togglePlay} data-testid="demo-play" aria-label={playing ? 'Пауза демо-тура' : 'Запустить демо-тур'}>
            {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
            <span className={styles.playLabel}>{playing ? 'Пауза' : 'Запустить'}</span>
          </button>
          <button type="button" className={styles.iconButton} onClick={() => move(1)} aria-label="Следующий шаг" disabled={currentIndex === DEMO_TOUR_ORDER.length - 1}>
            <ChevronRight size={18} />
          </button>
        </div>

        <div className={styles.currentStep} aria-live="polite">
          <span className={styles.kicker}>{currentIndex + 1} / {DEMO_TOUR_ORDER.length}</span>
          <strong>{currentScenario.menuLabel}</strong>
          <span className={styles.note}>{currentScenario.menuNote}</span>
        </div>

        <div className={styles.dockActions}>
          <button type="button" className={styles.detailsButton} onClick={onOpenDetails} aria-haspopup="dialog" aria-label="Все состояния"><RotateCcw size={14} /> <span>Все состояния</span></button>
          <button type="button" className={styles.closeButton} onClick={onClose} aria-label="Свернуть демо-тур"><X size={16} /><span className={styles.closeLabel}>Свернуть</span></button>
        </div>

        <div className={styles.track} aria-hidden="true"><span style={{ width: `${progress * 100}%` }} /></div>
        <button type="button" className={styles.timelineToggle} onClick={() => setTimelineOpen((value) => !value)} aria-expanded={timelineOpen}>
          Шаги тура <span>{timelineOpen ? 'Скрыть' : 'Показать'}</span>
        </button>
        <ol className={cx(styles.steps, timelineOpen ? styles.stepsOpen : styles.stepsClosed)} aria-label="Шаги демо-тура" aria-hidden={!timelineOpen}>
          {DEMO_TOUR_ORDER.map((id, index) => (
            <li key={id}>
              <button type="button" onClick={() => select(id)} className={cx(styles.stepButton, id === current && styles.stepActive)} aria-current={id === current ? 'step' : undefined} aria-label={`Шаг ${index + 1}: ${SCENARIOS[id].menuLabel}`}>
                <span>{index + 1}</span><small>{SCENARIOS[id].menuLabel}</small>
              </button>
            </li>
          ))}
        </ol>
        <span className="srOnly" aria-live="polite">{currentScenario.menuLabel}: {currentScenario.menuNote}</span>
      </div>
    </aside>
  )
}
