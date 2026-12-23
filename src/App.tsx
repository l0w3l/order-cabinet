import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CreditCard, MessageCircle } from 'lucide-react'
import { cx } from './lib/cx'
import styles from './App.module.css'
import { Footer } from './components/Footer'
import { Header } from './components/Header'
import { InfoDialog } from './components/InfoDialog'
import { ItemsSection } from './components/ItemsSection'
import { MobileActionBar } from './components/MobileActionBar'
import { OrderFacts } from './components/OrderFacts'
import { PayerSection } from './components/PayerSection'
import { ScenarioDialog } from './components/ScenarioDialog'
import { StatusHero } from './components/StatusHero'
import { SummarySection } from './components/SummarySection'
import { Toast } from './components/Toast'
import { baseOrder } from './data/baseOrder'
import { formatRub } from './domain/money'
import { buildOrderViewFromApi } from './domain/liveOrder'
import { buildOrderView } from './domain/orderView'
import {
  SCENARIO_AFTER_PAYMENT,
  type ActionKind,
  type ScenarioId,
} from './domain/scenarios'
import { getApiBase, getStandLinks, useLiveOrder } from './hooks/useLiveOrder'
import { hasScenarioParam, useScenario } from './hooks/useScenario'
import { DemoPlayer } from './components/DemoPlayer'

type DialogKind = 'scenarios' | 'pay' | 'manager' | null

const TOAST_DURATION_MS = 5600

function formatUpdatedAt(value: string | undefined): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export default function App() {
  const [scenarioId, setScenario] = useScenario()

  // Без ?scenario=… на стенде показываем живую заявку из API, а на статическом
  // хостинге (GitHub Pages) — встроенный базовый сценарий.
  const explicitScenario = hasScenarioParam(window.location.search)
  const live = useLiveOrder(!explicitScenario)
  const liveOrder = live.data
  const isLiveMode = !explicitScenario && liveOrder !== null
  const showApiError = !explicitScenario && getApiBase() !== null && live.failed

  const demoView = useMemo(() => buildOrderView(baseOrder, scenarioId), [scenarioId])
  const liveView = useMemo(
    () => (isLiveMode && liveOrder ? buildOrderViewFromApi(baseOrder, liveOrder) : null),
    [isLiveMode, liveOrder],
  )
  const view = liveView ?? demoView

  const [dialog, setDialog] = useState<DialogKind>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [demoOpen, setDemoOpen] = useState(false)
  const [demoPlaying, setDemoPlaying] = useState(false)
  const [demoRun, setDemoRun] = useState(0)

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), TOAST_DURATION_MS)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    const onDownload = (event: Event) => {
      const fileName = (event as CustomEvent<{ fileName?: string }>).detail?.fileName
      setToast(
        fileName
          ? `Скачивание счёта началось: ${fileName}`
          : 'Скачивание счёта началось — файл сохранится в загрузки браузера.',
      )
    }
    window.addEventListener('invoice:download', onDownload)
    return () => window.removeEventListener('invoice:download', onDownload)
  }, [])

  const standLinks = useMemo(() => getStandLinks(view.orderNumber), [view.orderNumber])
  const liveUpdatedAt = liveOrder ? formatUpdatedAt(liveOrder.meta.updatedAt) : null

  // Заметное подтверждение, когда живая заявка обновилась из CRM/API (например, после опроса).
  const liveVersionRef = useRef<number | null>(null)
  const liveTotalRef = useRef<number | null>(null)
  useEffect(() => {
    if (!isLiveMode || !liveOrder) return
    const version = liveOrder.meta.version
    const total = liveOrder.summary.matchedCount > 0 ? liveOrder.summary.totalKopecks : null
    const previousVersion = liveVersionRef.current
    const previousTotal = liveTotalRef.current
    liveVersionRef.current = version
    liveTotalRef.current = total
    if (previousVersion === null || previousVersion === version) return
    const totalText = (value: number | null) => (value === null ? 'не рассчитан' : formatRub(value))
    const totalPart =
      previousTotal !== total
        ? ` · итог ${totalText(previousTotal)} → ${totalText(total)}`
        : ''
    setToast(`Заявка обновлена из CRM · версия ${version}${totalPart}.`)
  }, [isLiveMode, liveOrder])

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }, [])

  const selectScenario = useCallback(
    (next: ScenarioId, shouldScroll = true) => {
      setScenario(next)
      setDialog(null)
      if (shouldScroll) scrollToTop()
    },
    [scrollToTop, setScenario],
  )

  const startDemo = useCallback(() => {
    setScenario('received')
    setDemoRun((run) => run + 1)
    setDemoOpen(true)
    setDemoPlaying(true)
    scrollToTop()
  }, [scrollToTop, setScenario])

  const stopDemo = useCallback(() => {
    setDemoPlaying(false)
    setDemoOpen(false)
  }, [])

  const handleAction = useCallback(
    (kind: ActionKind) => {
      if (kind === 'pay') {
        setDialog('pay')
        return
      }
      if (kind === 'contact_manager') {
        setDialog('manager')
        return
      }
      if (kind === 'confirm_clarification') {
        if (isLiveMode) {
          // На стенде данные живые: подтверждение меняет заявку через CRM/API, а не демо-переход.
          setToast(
            'На стенде подтверждение выполняет менеджер в CRM или через API — кабинет обновится сам. PATCH /api/orders/853933/items/10 { "status": "matched" }.',
          )
          return
        }
        // В прототипе ответ покупателя сразу приводит к следующему состоянию.
        const before = view.totalKopecks !== null ? formatRub(view.totalKopecks) : null
        const after =
          view.potentialTotalKopecks !== null ? formatRub(view.potentialTotalKopecks) : null
        setScenario('offer_ready')
        setToast(
          before && after
            ? `Демо-режим: ответ покупателя принят — вариант подтверждён, позиция вошла в счёт. Итог: ${before} → ${after}.`
            : 'Демо-режим: ответ покупателя принят — менеджер завершил подбор, предложение готово.',
        )
        scrollToTop()
      }
    },
    [isLiveMode, scrollToTop, setScenario, view],
  )

  const openPayDialog = useCallback(() => setDialog('pay'), [])

  const confirmDemoPayment = useCallback(() => {
    setDialog(null)
    if (isLiveMode) return
    setScenario(SCENARIO_AFTER_PAYMENT)
    setToast('Демо-режим: показано состояние после оплаты. Реальный платёж не проводился.')
    scrollToTop()
  }, [isLiveMode, scrollToTop, setScenario])

  const closeDialog = useCallback(() => setDialog(null), [])
  const openScenarios = useCallback(() => {
    setDemoPlaying(false)
    setDialog('scenarios')
  }, [])

  return (
    <div className={styles.app} id="top" data-scenario={view.scenarioId} data-live={isLiveMode ? 'true' : 'false'}>
      <a className="skipLink" href="#main-content">
        Перейти к содержанию
      </a>

      <Header onStartDemo={startDemo} demoOpen={demoOpen} />

      <main id="main-content" className={styles.main} tabIndex={-1}>
        <div className={cx('container', styles.stack, demoOpen && styles.stackDemoOpen)}>
          <div className={styles.pageHead}>
            <div className={styles.headRow}>
              <h1 className={styles.h1}>
                Заявка № <span className="num">{view.orderNumber}</span>
              </h1>
              {isLiveMode && (
                <span
                  className={styles.liveBadge}
                  data-testid="live-badge"
                  title="Заявка загружена из REST API стенда: правки из CRM сразу видны в кабинете"
                >
                  <span className={styles.liveDot} aria-hidden="true" />
                  Live API
                  <span className="srOnly"> — данные заявки загружены из API стенда</span>
                </span>
              )}
              {isLiveMode && liveUpdatedAt && (
                <span className={styles.updatedAt} data-testid="live-updated" aria-live="polite">
                  обновлено {liveUpdatedAt}
                </span>
              )}
            </div>
            <OrderFacts view={view} />
            {showApiError && (
              <div className={styles.apiNotice} role="status" data-testid="api-notice">
                <span>
                  {liveOrder
                    ? 'Не удалось обновить заявку из API — показаны последние загруженные данные.'
                    : 'Не удалось загрузить заявку из API — показаны встроенные демо-данные.'}
                </span>
                <button type="button" className={styles.apiRetry} onClick={live.reload}>
                  Повторить
                </button>
              </div>
            )}
          </div>

          <StatusHero view={view} onAction={handleAction} />
          <SummarySection view={view} onPay={openPayDialog} />
          <ItemsSection view={view} />
          <PayerSection payer={view.payer} invoice={view.invoice} onNotify={setToast} />
        </div>
      </main>

      <Footer
        reserveBarSpace={view.invoice.available && !demoOpen}
        onOpenScenarios={openScenarios}
        standLinks={standLinks}
      />
      {!demoOpen && <MobileActionBar view={view} onAction={handleAction} />}
      <DemoPlayer
        key={`${demoOpen ? 'demo-open' : 'demo-closed'}-${demoRun}`}
        open={demoOpen}
        current={view.scenarioId}
        playing={demoPlaying}
        onPlayingChange={setDemoPlaying}
        onSelect={selectScenario}
        onClose={stopDemo}
        onOpenDetails={openScenarios}
      />

      <ScenarioDialog
        open={dialog === 'scenarios'}
        current={scenarioId}
        onSelect={selectScenario}
        onClose={closeDialog}
        onNotify={setToast}
      />

      <InfoDialog
        open={dialog === 'pay'}
        onClose={closeDialog}
        eyebrow="Оплата счёта"
        title="Оплата в прототипе не подключена"
        icon={<CreditCard size={24} />}
        testId="pay-dialog"
        actions={
          isLiveMode
            ? [
                {
                  label: 'Понятно',
                  onClick: closeDialog,
                  variant: 'primary',
                  testId: 'close-live-pay-dialog',
                },
              ]
            : [
                {
                  label: 'Показать состояние после оплаты',
                  onClick: confirmDemoPayment,
                  variant: 'primary',
                  testId: 'confirm-demo-payment',
                },
                { label: 'Закрыть', onClick: closeDialog, variant: 'secondary' },
              ]
        }
      >
        <p>
          Это учебный прототип: приём платежей и банковские реквизиты не подключены, а счёт
          DEMO-853933 не предназначен для оплаты.
        </p>
        {isLiveMode ? (
          <>
            <p>
              На демонстрационном стенде оплату отмечает менеджер в{' '}
              <a href="admin/" target="_blank" rel="noreferrer">
                CRM
              </a>{' '}
              — после этого заявка перейдёт в «Собираем заказ», а кабинет обновится автоматически.
            </p>
            <p>
              Технически для этого достаточно запроса{' '}
              <code>PATCH /api/orders/{view.orderNumber}</code> с телом{' '}
              {'{ "stage": "assembling", "paymentState": "paid" }'} — подробнее в{' '}
              <a href="docs" target="_blank" rel="noreferrer">
                Swagger
              </a>
              .
            </p>
          </>
        ) : (
          <p>
            В рабочем кабинете после оплаты заявка переходит в статус «Собираем заказ»: мы
            заказываем товары у поставщиков и готовим их к отгрузке.
          </p>
        )}
      </InfoDialog>

      <InfoDialog
        open={dialog === 'manager'}
        onClose={closeDialog}
        eyebrow="Связь с менеджером"
        title="Написать менеджеру"
        icon={<MessageCircle size={24} />}
        testId="manager-dialog"
        actions={[
          {
            label: 'Понятно',
            onClick: closeDialog,
            variant: 'primary',
            testId: 'close-manager-dialog',
          },
        ]}
      >
        <p>
          В прототипе переписка не подключена. В рабочем кабинете здесь можно было бы задать вопрос
          менеджеру по заявке № {view.orderNumber} — например, уточнить характеристики товара или
          сроки отгрузки.
        </p>
      </InfoDialog>

      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  )
}
