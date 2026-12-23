import { ChevronDown, FlaskConical, SlidersHorizontal } from 'lucide-react'
import { Brand } from './Brand'
import styles from './Header.module.css'

interface HeaderProps {
  scenarioLabel: string
  onOpenScenarios: () => void
}

export function Header({ scenarioLabel, onOpenScenarios }: HeaderProps) {
  return (
    <header className={styles.header}>
      <div className={`container ${styles.inner}`}>
        <Brand />

        <div className={styles.right}>
          <span className={styles.demoChip}>
            <FlaskConical size={14} aria-hidden="true" />
            Учебный прототип
          </span>

          <button
            type="button"
            className={styles.scenarioButton}
            onClick={onOpenScenarios}
            aria-haspopup="dialog"
            data-testid="open-scenarios"
          >
            <SlidersHorizontal size={16} aria-hidden="true" className={styles.scenarioIcon} />
            <span className={styles.labelFull}>Сценарии демо</span>
            <span className={styles.labelShort}>Сценарии</span>
            <span className={styles.sep}>·</span>
            <span className={styles.current}>{scenarioLabel}</span>
            <ChevronDown size={16} aria-hidden="true" className={styles.chevron} />
            <span className="srOnly">— открыть панель сценариев демо</span>
          </button>
        </div>
      </div>
    </header>
  )
}
