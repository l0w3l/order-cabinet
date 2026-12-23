import { Check } from 'lucide-react'
import type { StepView } from '../domain/orderView'
import { cx } from '../lib/cx'
import styles from './Stepper.module.css'

interface StepperProps {
  steps: StepView[]
}

const STATE_SUFFIX: Record<StepView['state'], string> = {
  done: ' — пройдено',
  current: ' — текущий этап',
  upcoming: ' — впереди',
}

/** Шкала этапов обработки заявки: пройденные, текущий и предстоящие. */
export function Stepper({ steps }: StepperProps) {
  return (
    <ol className={styles.stepper} aria-label="Этапы обработки заявки">
      {steps.map((step, index) => (
        <li
          key={step.id}
          className={cx(styles.step, styles[step.state])}
          aria-current={step.state === 'current' ? 'step' : undefined}
          data-step={step.id}
          data-state={step.state}
        >
          <span className={styles.marker} aria-hidden="true">
            {step.state === 'done' ? <Check size={15} strokeWidth={3.2} /> : index + 1}
          </span>
          <span className={styles.label}>
            {step.shortLabel}
            <span className="srOnly">{STATE_SUFFIX[step.state]}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}
