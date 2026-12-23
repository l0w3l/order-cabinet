import { Play, Sparkles } from 'lucide-react'
import { Brand } from './Brand'
import styles from './Header.module.css'

interface HeaderProps {
  onStartDemo: () => void
  demoOpen: boolean
}

export function Header({ onStartDemo, demoOpen }: HeaderProps) {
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
            title="Автопоказ всех 7 состояний заявки с паузой и перемоткой"
          >
            <span className={styles.playIcon}><Play size={13} fill="currentColor" aria-hidden="true" /></span>
            <span className={styles.labelFull}>Демо-тур · все состояния</span>
            <span className={styles.labelShort}>Демо-тур</span>
            <Sparkles size={15} aria-hidden="true" className={styles.chevron} />
            <span className="srOnly">— открыть все состояния заявки в демо-туре</span>
          </button>
        </div>
      </div>
    </header>
  )
}
