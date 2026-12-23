import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildApp, DEFAULT_ADMIN_PASSWORD, DEFAULT_ADMIN_USER } from './app'

/**
 * Точка входа стенда: API + Swagger (/docs) + CRM (/admin) + кабинет покупателя (/).
 * Переменные окружения: PORT, HOST, DATA_DIR, DIST_DIR, SEED_PATH, ADMIN_USER, ADMIN_PASSWORD, LOG_LEVEL.
 */
const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))

const port = Number(process.env.PORT ?? 3000)
const host = process.env.HOST ?? '0.0.0.0'
const dataDir = resolve(process.env.DATA_DIR ?? resolve(projectRoot, 'server/data'))
const distDir = resolve(process.env.DIST_DIR ?? resolve(projectRoot, 'dist'))
const seedPath = resolve(process.env.SEED_PATH ?? resolve(projectRoot, 'src/data/order.json'))

const adminUser = process.env.ADMIN_USER ?? DEFAULT_ADMIN_USER
const adminPassword = process.env.ADMIN_PASSWORD ?? DEFAULT_ADMIN_PASSWORD
if (!process.env.ADMIN_PASSWORD) {
  process.emitWarning(
    'ADMIN_PASSWORD не задан — используется демо-пароль из README. Для публичного стенда задайте свой пароль через переменную ADMIN_PASSWORD.',
  )
}

const app = await buildApp({
  dataDir,
  distDir,
  adminDir: resolve(projectRoot, 'server/admin'),
  seedPath,
  adminUser,
  adminPassword,
  logger: { level: process.env.LOG_LEVEL ?? 'info' },
})

const shutdown = async (signal: string) => {
  app.log.info(`Получен ${signal}, останавливаю сервер…`)
  await app.close()
  process.exit(0)
}
process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))

try {
  await app.listen({ port, host })
  app.log.info(`Стенд запущен: http://localhost:${port}/  ·  CRM: /admin  ·  Swagger: /docs  ·  данные: ${dataDir}`)
} catch (error) {
  app.log.error(error)
  process.exit(1)
}
