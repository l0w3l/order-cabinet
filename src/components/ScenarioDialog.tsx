import { useState } from 'react'
import { Check, Copy, X } from 'lucide-react'
import {
  DEFAULT_SCENARIO,
  SCENARIOS,
  SCENARIO_ORDER,
  type ScenarioId,
} from '../domain/scenarios'
import { useModalDialog } from '../hooks/useModalDialog'
import { copyText } from '../lib/clipboard'
import { cx } from '../lib/cx'
import styles from './ScenarioDialog.module.css'

interface ScenarioDialogProps {
  open: boolean
  current: ScenarioId
  onSelect: (id: ScenarioId) => void
  onClose: () => void
  onNotify?: (message: string) => void
}

const mainIds = SCENARIO_ORDER.filter((id) => SCENARIOS[id].group === 'main')
const specialIds = SCENARIO_ORDER.filter((id) => SCENARIOS[id].group === 'special')

/** Три контрольные точки для быстрого показа проверяющему. */
const QUICK_POINTS: ReadonlyArray<{ id: ScenarioId; title: string; note: string }> = [
  { id: 'received', title: 'Как всё начинается', note: '0 из 10, счёта нет' },
  { id: 'clarification', title: 'Главное решение', note: 'вариант по позиции 10' },
  { id: 'offer_ready', title: 'Готово к оплате', note: '10 из 10 · 136 766 ₽' },
]

/** Переключатель демо-сценариев: позволяет оценить, как меняется интерфейс. */
export function ScenarioDialog({
  open,
  current,
  onSelect,
  onClose,
  onNotify,
}: ScenarioDialogProps) {
  const ref = useModalDialog(open)
  const [copiedScenario, setCopiedScenario] = useState<ScenarioId | null>(null)
  const copied = copiedScenario === current
  if (copiedScenario !== null && copiedScenario !== current) {
    setCopiedScenario(null)
  }

  const handleSelect = (id: ScenarioId) => {
    setCopiedScenario(null)
    onSelect(id)
  }

  const handleClose = () => {
    setCopiedScenario(null)
    onClose()
  }

  const copyLink = async () => {
    const url = new URL(window.location.href)
    url.searchParams.set('scenario', current)
    const ok = await copyText(url.toString())
    if (ok) {
      setCopiedScenario(current)
      onNotify?.('Ссылка на состояние скопирована')
    } else {
      onNotify?.('Не удалось скопировать ссылку — скопируйте адрес из строки браузера')
    }
  }

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      tabIndex={-1}
      aria-labelledby="scenario-dialog-title"
      onClose={handleClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) handleClose()
      }}
      data-testid="scenario-dialog"
    >
      <div className={styles.sheet}>
        <div className={styles.head}>
          <div>
            <p className={styles.eyebrow}>Демо-тур</p>
            <h2 id="scenario-dialog-title" className={styles.title}>
              Сценарии демо
            </h2>
          </div>
          <button type="button" className={styles.close} onClick={handleClose} aria-label="Закрыть">
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <p className={styles.lead}>
          Выберите состояние заявки — страница сразу покажет, как меняются статус, итог, счёт и
          действия покупателя. В реальном процессе переходы происходят после работы менеджера или
          оплаты.
        </p>

        <div className={styles.quick} aria-label="С чего начать показ">
          {QUICK_POINTS.map((point, index) => {
            const active = point.id === current
            return (
              <button
                key={point.id}
                type="button"
                className={cx(styles.quickButton, active && styles.quickActive)}
                onClick={() => handleSelect(point.id)}
                aria-current={active ? 'true' : undefined}
                data-testid={`checkpoint-${point.id}`}
              >
                <span className={styles.quickIndex} aria-hidden="true">
                  {index + 1}
                </span>
                <span className={styles.quickText}>
                  <strong>{point.title}</strong>
                  <small>{point.note}</small>
                </span>
              </button>
            )
          })}
        </div>

        <div className={styles.groups}>
          <div>
            <h3 className={styles.groupTitle}>Обработка заявки: основная цепочка</h3>
            <div className={styles.options}>
              {mainIds.map((id, index) => (
                <ScenarioOption
                  key={id}
                  id={id}
                  step={index + 1}
                  stepTotal={mainIds.length}
                  current={current}
                  onSelect={handleSelect}
                />
              ))}
            </div>
          </div>

          <div>
            <h3 className={styles.groupTitle}>Особый случай</h3>
            <div className={styles.options}>
              {specialIds.map((id) => (
                <ScenarioOption key={id} id={id} current={current} onSelect={handleSelect} />
              ))}
            </div>
          </div>
        </div>

        <div className={styles.footRow}>
          <p className={styles.foot}>
            Выбранное состояние сохраняется в адресе страницы — ссылкой на любой сценарий можно
            поделиться.
          </p>
          <button
            type="button"
            className={styles.copyButton}
            onClick={() => void copyLink()}
            data-testid="copy-scenario-link"
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? 'Ссылка скопирована' : 'Скопировать ссылку'}
          </button>
        </div>
      </div>
    </dialog>
  )
}

interface ScenarioOptionProps {
  id: ScenarioId
  current: ScenarioId
  onSelect: (id: ScenarioId) => void
  step?: number
  stepTotal?: number
}

function ScenarioOption({ id, current, onSelect, step, stepTotal }: ScenarioOptionProps) {
  const definition = SCENARIOS[id]
  const active = id === current

  return (
    <button
      type="button"
      className={cx(styles.option, active && styles.optionActive)}
      onClick={() => onSelect(id)}
      aria-current={active ? 'true' : undefined}
      data-scenario-option={id}
      data-testid={`scenario-option-${id}`}
    >
      <span className={styles.radio} aria-hidden="true">
        {active && <Check size={13} strokeWidth={3.2} />}
      </span>
      <span className={styles.optionBody}>
        <span className={styles.optionTop}>
          <span className={styles.optionLabel}>{definition.menuLabel}</span>
          {step && stepTotal ? (
            <span className={styles.tagStep}>
              Шаг {step} из {stepTotal}
            </span>
          ) : (
            <span className={styles.tagStep}>Ответ покупателя</span>
          )}
          {id === DEFAULT_SCENARIO && <span className={styles.tagBase}>Базовый сценарий</span>}
          {definition.content.action.required && (
            <span className={styles.tagAction}>Нужно действие</span>
          )}
        </span>
        <span className={styles.optionNote}>{definition.menuNote}</span>
      </span>
    </button>
  )
}
