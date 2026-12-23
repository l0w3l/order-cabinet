import { ArrowRight, CircleAlert, CircleCheck } from 'lucide-react'
import type { ActionKind, ScenarioAction } from '../domain/scenarios'
import type { OrderView } from '../domain/orderView'
import { useAnimatedNumber } from '../hooks/useAnimatedNumber'
import { DownloadLink } from './DownloadLink'
import { Stepper } from './Stepper'
import styles from './StatusHero.module.css'

interface StatusHeroProps {
  view: OrderView
  onAction: (kind: ActionKind) => void
}

/** Главный блок страницы: текущий статус, прогресс, орб и следующее действие. */
export function StatusHero({ view, onAction }: StatusHeroProps) {
  const { action } = view
  const progressPercent = Math.round((view.progressValue ?? 0) * 100)
  const eyebrow =
    view.scenarioId === 'delivered'
      ? 'Заявка завершена'
      : view.scenarioId === 'clarification' || view.scenarioId === 'offer_ready'
        ? 'Нужен ваш ответ'
        : 'Заявка в работе'

  return (
    <section className={styles.hero} aria-labelledby="status-title" data-testid="status-hero" data-scenario={view.scenarioId}>
      <div className={styles.heroGrid}>
        <div className={styles.copy}>
          <div className={styles.eyebrowRow}>
            <span className={styles.eyebrow} data-testid="status-eyebrow">{eyebrow}</span>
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

          <h2 key={view.scenarioId} id="status-title" className={styles.title} data-testid="status-title">
            {view.statusTitle}
          </h2>
          <p key={`${view.scenarioId}-lead`} className={styles.lead}>{view.statusLead}</p>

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
              {view.progressRemaining && <p className={styles.progressRemaining}>{view.progressRemaining}</p>}
            </div>
          )}

          <p className={styles.next}>
            <ArrowRight size={16} aria-hidden="true" className={styles.nextIcon} />
            <span>
              <span className={styles.nextLabel}>Что дальше: </span>
              {view.whatNext}
            </span>
          </p>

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

          <div className={styles.stepperWrap}>
            <Stepper steps={view.steps} />
          </div>
        </div>

        <StatusOrb matched={view.matchedCount} total={view.totalCount} current={view.scenarioId === 'clarification'} />
      </div>
    </section>
  )
}

function StatusOrb({ matched, total, current }: { matched: number; total: number; current: boolean }) {
  const percent = total ? Math.round((matched / total) * 100) : 0
  const animatedMatched = useAnimatedNumber(matched, 680) ?? matched
  const radius = 74
  const circumference = 2 * Math.PI * radius

  return (
    <div className={styles.orb} aria-label={`Подобрано ${matched} из ${total}`} data-orb-state={current ? 'attention' : 'default'}>
      <svg viewBox="0 0 180 180" aria-hidden="true">
        <circle className={styles.orbTrack} cx="90" cy="90" r={radius} />
        <circle
          className={styles.orbProgress}
          cx="90"
          cy="90"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={circumference - (circumference * percent) / 100}
        />
        {Array.from({ length: total }, (_, index) => {
          const angle = (index / Math.max(total, 1)) * Math.PI * 2 - Math.PI / 2
          const x = 90 + Math.cos(angle) * 74
          const y = 90 + Math.sin(angle) * 74
          return (
            <circle
              key={index}
              className={index < matched ? styles.orbDotDone : styles.orbDotPending}
              cx={x}
              cy={y}
              r="3.5"
            />
          )
        })}
      </svg>
      <div className={styles.orbLabel}>
        <strong className="num">
           {animatedMatched}<span>/</span>{total}
        </strong>
        <span>{current ? 'ждём ответа' : 'позиций'}</span>
      </div>
    </div>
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
