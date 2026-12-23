import { useCallback, useEffect, useMemo, useState } from 'react'
import { CreditCard, MessageCircle } from 'lucide-react'
import { cx } from './lib/cx'
import styles from './App.module.css'
import { Footer } from './components/Footer'
import { Header } from './components/Header'
import { InfoDialog } from './components/InfoDialog'
import { ItemsSection } from './components/ItemsSection'
import { MobileActionBar } from './components/MobileActionBar'
import { PayerSection } from './components/PayerSection'
import { ScenarioDialog } from './components/ScenarioDialog'
import { StatusHero } from './components/StatusHero'
import { SummarySection } from './components/SummarySection'
import { Toast } from './components/Toast'
import { baseOrder } from './data/baseOrder'
import { buildOrderView } from './domain/orderView'
import {
  SCENARIOS,
  SCENARIO_AFTER_PAYMENT,
  type ActionKind,
  type ScenarioId,
} from './domain/scenarios'
import { useScenario } from './hooks/useScenario'
import { DemoPlayer } from './components/DemoPlayer'

type DialogKind = 'scenarios' | 'pay' | 'manager' | null

const TOAST_DURATION_MS = 5600

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export default function App() {
  const [scenarioId, setScenario] = useScenario()
  const view = useMemo(() => buildOrderView(baseOrder, scenarioId), [scenarioId])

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
        // В прототипе ответ покупателя сразу приводит к следующему состоянию.
        setScenario('offer_ready')
        setToast(
          'Демо-режим: ответ покупателя принят — менеджер завершил подбор, предложение готово.',
        )
        scrollToTop()
      }
    },
    [scrollToTop, setScenario],
  )

  const openPayDialog = useCallback(() => setDialog('pay'), [])

  const confirmDemoPayment = useCallback(() => {
    setDialog(null)
    setScenario(SCENARIO_AFTER_PAYMENT)
    setToast('Демо-режим: показано состояние после оплаты. Реальный платёж не проводился.')
    scrollToTop()
  }, [scrollToTop, setScenario])

  const closeDialog = useCallback(() => setDialog(null), [])
  const openScenarios = useCallback(() => {
    setDemoPlaying(false)
    setDialog('scenarios')
  }, [])

  return (
    <div className={styles.app} id="top" data-scenario={scenarioId}>
      <a className="skipLink" href="#main-content">
        Перейти к содержанию
      </a>

      <Header
        scenarioLabel={SCENARIOS[scenarioId].menuLabel}
        onStartDemo={startDemo}
        demoOpen={demoOpen}
      />

      <main id="main-content" className={styles.main} tabIndex={-1}>
        <div className={cx('container', styles.stack, demoOpen && styles.stackDemoOpen)}>
          <div className={styles.pageHead}>
            <h1 className={styles.h1}>
              Заявка № <span className="num">{view.orderNumber}</span>
            </h1>
            <p className={styles.pageMeta}>{view.itemsSummary}</p>
          </div>

          <StatusHero view={view} onAction={handleAction} />
          <SummarySection view={view} onPay={openPayDialog} />
          <ItemsSection view={view} />
          <PayerSection payer={view.payer} invoice={view.invoice} />
        </div>
      </main>

      <Footer
        reserveBarSpace={view.invoice.available && !demoOpen}
        onOpenScenarios={openScenarios}
      />
      {!demoOpen && <MobileActionBar view={view} />}
      <DemoPlayer
        key={`${demoOpen ? 'demo-open' : 'demo-closed'}-${demoRun}`}
        open={demoOpen}
        current={scenarioId}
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
      />

      <InfoDialog
        open={dialog === 'pay'}
        onClose={closeDialog}
        eyebrow="Оплата счёта"
        title="Оплата в прототипе не подключена"
        icon={<CreditCard size={24} />}
        testId="pay-dialog"
        actions={[
          {
            label: 'Показать состояние после оплаты',
            onClick: confirmDemoPayment,
            variant: 'primary',
            testId: 'confirm-demo-payment',
          },
          { label: 'Закрыть', onClick: closeDialog, variant: 'secondary' },
        ]}
      >
        <p>
          Это учебный прототип: приём платежей и банковские реквизиты не подключены, а счёт
          DEMO-853933 не предназначен для оплаты.
        </p>
        <p>
          В рабочем кабинете после оплаты заявка переходит в статус «Собираем заказ»: мы заказываем
          товары у поставщиков и готовим их к отгрузке.
        </p>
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
