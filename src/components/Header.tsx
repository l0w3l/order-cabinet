import { Play, Sparkles } from 'lucide-react'
import { Brand } from './Brand'
import styles from './Header.module.css'

interface HeaderProps {
  scenarioLabel: string
  onStartDemo: () => void
  demoOpen: boolean
}

export function Header({ scenarioLabel, onStartDemo, demoOpen }: HeaderProps) {
  return (
    <header className={styles.header}>
      <div className={`container ${styles.inner}`}>
        <a href="./" className={styles.homeLink} title="К заявке — сбросить демо-сценарий">
          <Brand />
          <span className="srOnly">— к заявке (сбросить демо-сценарий)</span>
        </a>

        <div className={styles.right}>
          <button
            type="button"
            className={styles.scenarioButton}
            onClick={onStartDemo}
            aria-expanded={demoOpen}
            data-testid="open-scenarios"
          >
            <span className={styles.playIcon}><Play size={13} fill="currentColor" aria-hidden="true" /></span>
            <span className={styles.labelFull}>Демо-тур</span>
            <span className={styles.labelShort}>Демо</span>
            <span className={styles.sep}>·</span>
            <span className={styles.current}>{scenarioLabel}</span>
            <Sparkles size={15} aria-hidden="true" className={styles.chevron} />
            <span className="srOnly">— открыть демо-тур</span>
          </button>
        </div>
      </div>
    </header>
  )
}
