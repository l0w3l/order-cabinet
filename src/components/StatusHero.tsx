import { ArrowRight, CircleAlert, CircleCheck } from 'lucide-react'
import type { ActionKind, ScenarioAction } from '../domain/scenarios'
import type { OrderView } from '../domain/orderView'
import { DownloadLink } from './DownloadLink'
import { Stepper } from './Stepper'
import styles from './StatusHero.module.css'

interface StatusHeroProps {
  view: OrderView
  onAction: (kind: ActionKind) => void
}

/** Главный блок страницы: что происходит сейчас, что дальше и нужно ли что-то делать. */
export function StatusHero({ view, onAction }: StatusHeroProps) {
  const { action } = view
  const progressPercent = Math.round((view.progressValue ?? 0) * 100)

  return (
    <section className={styles.hero} aria-labelledby="status-title" data-testid="status-hero">
      <div className={styles.eyebrowRow}>
        <span className={styles.eyebrow}>Текущий статус</span>
        {action.required ? (
          <span className={styles.attention} data-testid="attention-chip">
            <CircleAlert size={13} aria-hidden="true" />
            Требуется ваше действие
          </span>
        ) : (
          <span className={styles.calm}>
            <CircleCheck size={14} aria-hidden="true" />
            Действий не требуется
          </span>
        )}
      </div>

      <h2 id="status-title" className={styles.title} data-testid="status-title">
        {view.statusTitle}
      </h2>
      <p className={styles.lead}>{view.statusLead}</p>

      {view.showProgress && view.progressLabel && (
        <div className={styles.progress}>
          <div className={styles.progressHead}>
            <span>{view.progressLabel}</span>
            <span className={styles.progressPercent}>{progressPercent}%</span>
          </div>
          <div
            className={styles.progressTrack}
            role="progressbar"
            aria-label={view.progressLabel}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
          >
            <span className={styles.progressFill} style={{ width: `${progressPercent}%` }} />
          </div>
          {view.progressRemaining && (
            <p className={styles.progressRemaining}>{view.progressRemaining}</p>
          )}
        </div>
      )}

      <p className={styles.next}>
        <ArrowRight size={16} aria-hidden="true" className={styles.nextIcon} />
        <span>
          <span className={styles.nextLabel}>Что дальше: </span>
          {view.whatNext}
        </span>
      </p>

      <div className={styles.stepperWrap}>
        <Stepper steps={view.steps} />
      </div>

      {action.required ? (
        <RequiredActionBanner action={action} view={view} onAction={onAction} />
      ) : (
        <div className={styles.bannerCalm} data-testid="action-banner" data-action-required="false">
          <CircleCheck size={18} aria-hidden="true" className={styles.bannerIconCalm} />
          <div>
            <p className={styles.bannerTitleCalm}>{action.title}</p>
            <p className={styles.bannerTextCalm}>{action.text}</p>
          </div>
        </div>
      )}
    </section>
  )
}

function RequiredActionBanner({
  action,
  view,
  onAction,
}: {
  action: ScenarioAction
  view: OrderView
  onAction: (kind: ActionKind) => void
}) {
  return (
    <div className={styles.bannerRequired} data-testid="action-banner" data-action-required="true">
      <div className={styles.bannerIcon} aria-hidden="true">
        <CircleAlert size={21} />
      </div>
      <div>
        <p className={styles.bannerTitle}>{action.title}</p>
        <p className={styles.bannerText}>{action.text}</p>
      </div>
      <div className={styles.bannerActions}>
        {action.primary &&
          (action.primary.kind === 'download' ? (
            <DownloadLink invoice={view.invoice} variant="onDark" />
          ) : (
            <button
              type="button"
              className={styles.actionPrimary}
              onClick={() => onAction(action.primary!.kind)}
              data-testid="primary-action"
            >
              {action.primary.label}
            </button>
          ))}
        {action.secondary &&
          (action.secondary.kind === 'download' ? (
            <DownloadLink invoice={view.invoice} variant="onGold" />
          ) : (
            <button
              type="button"
              className={styles.actionSecondary}
              onClick={() => onAction(action.secondary!.kind)}
              data-testid="secondary-action"
            >
              {action.secondary.label}
            </button>
          ))}
      </div>
    </div>
  )
}
