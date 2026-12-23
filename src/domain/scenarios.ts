/**
 * Сценарии демонстрации прототипа.
 *
 * Обработка заявки и оплата — две независимые оси:
 *  • stage / PROCESSING_STEPS — этапы обработки заявки силами компании;
 *  • payment / PaymentState — статус оплаты счёта.
 * Сценарий задаёт срез обеих осей и данные, которые видит покупатель.
 */

export const SCENARIO_IDS = [
  'received',
  'matching',
  'offer_ready',
  'paid',
  'shipped',
  'delivered',
  'clarification',
] as const

export type ScenarioId = (typeof SCENARIO_IDS)[number]

export const DEFAULT_SCENARIO: ScenarioId = 'matching'

export function isScenarioId(value: string | null | undefined): value is ScenarioId {
  return typeof value === 'string' && (SCENARIO_IDS as readonly string[]).includes(value)
}

/** Читает сценарий из query-строки; неизвестное значение заменяется базовым. */
export function readScenarioFromSearch(search: string): ScenarioId {
  const value = new URLSearchParams(search).get('scenario')
  return isScenarioId(value) ? value : DEFAULT_SCENARIO
}

/* -------------------------------------------------------------------------- */
/*  Обработка заявки: линейная цепочка этапов                                 */
/* -------------------------------------------------------------------------- */

export type StageId =
  | 'received'
  | 'matching'
  | 'awaiting_decision'
  | 'assembling'
  | 'shipped'
  | 'delivered'

export interface ProcessingStep {
  id: StageId
  /** Короткая подпись под точкой в степпере. */
  shortLabel: string
  /** Полное название статуса. */
  title: string
}

export const PROCESSING_STEPS: readonly ProcessingStep[] = [
  { id: 'received', shortLabel: 'Получена', title: 'Заявка получена' },
  { id: 'matching', shortLabel: 'Подбор товаров', title: 'Подбираем товары' },
  { id: 'awaiting_decision', shortLabel: 'Ваше решение', title: 'Ждём вашего решения' },
  { id: 'assembling', shortLabel: 'Сборка заказа', title: 'Собираем заказ' },
  { id: 'shipped', shortLabel: 'В пути', title: 'Заказ в пути' },
  { id: 'delivered', shortLabel: 'Доставлен', title: 'Заказ доставлен' },
]

/* -------------------------------------------------------------------------- */
/*  Оплата: отдельная шкала                                                   */
/* -------------------------------------------------------------------------- */

export type PaymentState = 'not_billed' | 'preliminary_unpaid' | 'awaiting_payment' | 'paid'

export type InvoiceKind = 'none' | 'preliminary' | 'final'

export type ItemsMode = 'base' | 'all_pending' | 'all_matched' | 'base_with_proposal'

export type ScenarioGroup = 'main' | 'special'

export type ActionKind = 'pay' | 'confirm_clarification' | 'download' | 'contact_manager'

export interface ActionButton {
  label: string
  kind: ActionKind
}

export interface ScenarioAction {
  /** Требуется ли действие покупателя в этом состоянии. */
  required: boolean
  title: string
  text: string
  primary?: ActionButton
  secondary?: ActionButton
}

export interface ScenarioContent {
  statusTitle: string
  statusLead: string
  /** Что произойдёт дальше. */
  whatNext: string
  action: ScenarioAction
  totalTitle: string
  totalBadge: string | null
  totalNote: string
}

export interface ScenarioDefinition {
  id: ScenarioId
  /** Короткое название для переключателя сценариев. */
  menuLabel: string
  /** Пояснение для переключателя сценариев. */
  menuNote: string
  group: ScenarioGroup
  /** Текущий этап обработки (для clarification — этап подбора на паузе). */
  stage: StageId
  items: ItemsMode
  invoiceKind: InvoiceKind
  payment: PaymentState
  content: ScenarioContent
}

/* -------------------------------------------------------------------------- */
/*  Определения сценариев                                                     */
/* -------------------------------------------------------------------------- */

export const SCENARIOS: Record<ScenarioId, ScenarioDefinition> = {
  received: {
    id: 'received',
    menuLabel: 'Заявка получена',
    menuNote: 'Подбор ещё не начат: 10 позиций ожидают подбора, счёта и итога нет',
    group: 'main',
    stage: 'received',
    items: 'all_pending',
    invoiceKind: 'none',
    payment: 'not_billed',
    content: {
      statusTitle: 'Заявка получена',
      statusLead:
        'Менеджер принял заявку и проверяет состав. Это первый шаг: скоро начнём подбирать товары у поставщиков.',
      whatNext:
        'Когда подбор начнётся, здесь появится прогресс, а по подобранным позициям сформируется предварительный счёт.',
      action: {
        required: false,
        title: 'Действий с вашей стороны не требуется',
        text: 'Мы сообщим, когда появится предложение и счёт.',
      },
      totalTitle: 'Итог заявки',
      totalBadge: null,
      totalNote:
        'Сумма появится, когда менеджер подберёт товары и станет известна цена. В итог входят только оценённые позиции.',
    },
  },

  matching: {
    id: 'matching',
    menuLabel: 'Подбираем товары',
    menuNote: 'Базовые данные заявки: 9 из 10 позиций подобраны, итог 131 786 ₽, счёт предварительный',
    group: 'main',
    stage: 'matching',
    items: 'base',
    invoiceKind: 'preliminary',
    payment: 'preliminary_unpaid',
    content: {
      statusTitle: 'Подбираем товары',
      statusLead:
        'Менеджер сопоставляет ваши позиции с товарами поставщиков, проверяет цены и сроки отгрузки.',
      whatNext:
        'Когда подберём последнюю позицию, итог и счёт обновятся, и вам останется проверить предложение и оплатить его.',
      action: {
        required: false,
        title: 'Действий с вашей стороны пока не требуется',
        text: 'Оплата откроется, когда все позиции будут подобраны.',
      },
      totalTitle: 'Итог по подобранным позициям',
      totalBadge: 'Предварительный',
      totalNote:
        'В расчёт вошли 9 из 10 позиций. Позиция 10 «Тройник DN160/110 45°» пока не оценена и в сумму не входит. После её подбора итог может измениться — мы покажем обновлённую сумму и новый счёт.',
    },
  },

  clarification: {
    id: 'clarification',
    menuLabel: 'Нужно уточнение',
    menuNote: 'Подбор на паузе: по позиции 10 найден аналог, нужно подтверждение покупателя; оплата не требуется',
    group: 'special',
    stage: 'matching',
    items: 'base_with_proposal',
    invoiceKind: 'preliminary',
    payment: 'preliminary_unpaid',
    content: {
      statusTitle: 'Нужно ваше уточнение',
      statusLead:
        'Подбор почти завершён, но по одной позиции менеджеру нужен ваш ответ. Остальные 9 позиций уже подобраны, а по позиции 10 уже есть найденный вариант — он показан в списке ниже.',
      whatNext:
        'Как только подтвердите вариант, он войдёт в предложение и счёт, а заявка перейдёт к оплате.',
      action: {
        required: true,
        title: 'Нужно ваше действие',
        text: 'По позиции 10 «Тройник DN160/110 45°» найден аналог: «Тройник ПВХ для наружной канализации DN160/110, 45°», 1 245 ₽ × 4 шт. = 4 980 ₽, отгрузка 5–7 рабочих дней после оплаты. Подтвердите вариант — и он войдёт в счёт: итог составит 136 766 ₽.',
        primary: { label: 'Подтвердить вариант', kind: 'confirm_clarification' },
        secondary: { label: 'Задать вопрос менеджеру', kind: 'contact_manager' },
      },
      totalTitle: 'Итог по подобранным позициям',
      totalBadge: 'Предварительный',
      totalNote:
        'В расчёт вошли 9 из 10 позиций. По позиции 10 найдено предложение на 4 980 ₽, но оно войдёт в итог только после вашего подтверждения. После подтверждения итог составит 136 766 ₽, а счёт станет окончательным.',
    },
  },

  offer_ready: {
    id: 'offer_ready',
    menuLabel: 'Ждём вашего решения',
    menuNote: 'Все 10 позиций подобраны, счёт окончательный — нужно проверить и оплатить',
    group: 'main',
    stage: 'awaiting_decision',
    items: 'all_matched',
    invoiceKind: 'final',
    payment: 'awaiting_payment',
    content: {
      statusTitle: 'Ждём вашего решения',
      statusLead:
        'Все 10 позиций подобраны, предложение и счёт готовы. Проверьте состав, сроки и сумму — и оплатите счёт, чтобы мы начали собирать заказ.',
      whatNext:
        'После оплаты заказ уйдёт поставщикам, и мы начнём готовить его к отгрузке.',
      action: {
        required: true,
        title: 'Нужно ваше действие',
        text: 'Проверьте предложение и оплатите счёт № DEMO-853933 на 136 766 ₽. После оплаты заявка перейдёт в статус «Собираем заказ».',
        primary: { label: 'Оплатить счёт', kind: 'pay' },
        secondary: { label: 'Скачать счёт', kind: 'download' },
      },
      totalTitle: 'Итог заказа',
      totalBadge: 'Окончательный',
      totalNote:
        'Все 10 позиций подобраны и оценены. Сумма окончательная и совпадает со счётом № DEMO-853933.',
    },
  },

  paid: {
    id: 'paid',
    menuLabel: 'Собираем заказ',
    menuNote: 'Оплата получена: заказываем товары у поставщиков и готовим отгрузку',
    group: 'main',
    stage: 'assembling',
    items: 'all_matched',
    invoiceKind: 'final',
    payment: 'paid',
    content: {
      statusTitle: 'Собираем заказ',
      statusLead:
        'Оплата получена. Заказываем товары у поставщиков и готовим заказ к отгрузке.',
      whatNext:
        'Дальше: передадим заказ в доставку. Сроки отгрузки по каждой позиции указаны в списке ниже.',
      action: {
        required: false,
        title: 'Действий с вашей стороны не требуется',
        text: 'Мы сообщим, когда заказ отправится в доставку.',
      },
      totalTitle: 'Итог заказа',
      totalBadge: 'Оплачен',
      totalNote:
        'Оплата получена. Сумма окончательная и совпадает со счётом № DEMO-853933.',
    },
  },

  shipped: {
    id: 'shipped',
    menuLabel: 'Заказ в пути',
    menuNote: 'Заказ собран и передан в доставку',
    group: 'main',
    stage: 'shipped',
    items: 'all_matched',
    invoiceKind: 'final',
    payment: 'paid',
    content: {
      statusTitle: 'Заказ в пути',
      statusLead: 'Заказ собран и передан в доставку. Мы сообщим, когда он прибудет.',
      whatNext: 'Дальше: заказ доставят, и заявка будет закрыта.',
      action: {
        required: false,
        title: 'Действий с вашей стороны не требуется',
        text: 'Осталось дождаться доставки.',
      },
      totalTitle: 'Итог заказа',
      totalBadge: 'Оплачен',
      totalNote:
        'Оплата получена. Сумма окончательная и совпадает со счётом № DEMO-853933.',
    },
  },

  delivered: {
    id: 'delivered',
    menuLabel: 'Заказ доставлен',
    menuNote: 'Заявка закрыта, документы остаются доступны',
    group: 'main',
    stage: 'delivered',
    items: 'all_matched',
    invoiceKind: 'final',
    payment: 'paid',
    content: {
      statusTitle: 'Заказ доставлен',
      statusLead:
        'Заказ доставлен, заявка закрыта. Документы по заявке остаются доступны в этом кабинете.',
      whatNext: 'Дальше: ничего делать не нужно. Если понадобится помощь, напишите менеджеру.',
      action: {
        required: false,
        title: 'Действий с вашей стороны не требуется',
        text: 'Заявка закрыта. Счёт и состав заказа можно скачать в любой момент.',
      },
      totalTitle: 'Итог заказа',
      totalBadge: 'Оплачен',
      totalNote:
        'Оплата получена. Сумма окончательная и совпадает со счётом № DEMO-853933.',
    },
  },
}

/** Сценарии в порядке показа в переключателе: основная цепочка, затем особые случаи. */
export const SCENARIO_ORDER: readonly ScenarioId[] = [
  'received',
  'matching',
  'offer_ready',
  'paid',
  'shipped',
  'delivered',
  'clarification',
]

/** Порядок автоматического тура: сначала показываем уточнение, затем его результат. */
export const DEMO_TOUR_ORDER: readonly ScenarioId[] = [
  'received',
  'matching',
  'clarification',
  'offer_ready',
  'paid',
  'shipped',
  'delivered',
]

/** Следующий сценарий после действия покупателя (демо-переход). */
export const SCENARIO_AFTER_ACTION: Partial<Record<ActionKind, ScenarioId>> = {
  confirm_clarification: 'offer_ready',
  pay: 'paid',
}

export const SCENARIO_AFTER_PAYMENT: ScenarioId = 'paid'
