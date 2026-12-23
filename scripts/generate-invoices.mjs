import { chromium } from 'playwright';
import { readFile, mkdir, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const orderPath = resolve(projectRoot, 'src/data/order.json');
const outputDir = resolve(projectRoot, 'public/invoices');
const fontDir = resolve(projectRoot, 'node_modules/@fontsource-variable/golos-text/files');

const formatMoney = (kopecks) => {
  const rubles = Math.floor(kopecks / 100);
  const cents = String(kopecks % 100).padStart(2, '0');
  return `${new Intl.NumberFormat('ru-RU', { useGrouping: true }).format(rubles)},${cents}`;
};

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

const readFontAsDataUri = async (filename) => {
  const buffer = await readFile(resolve(fontDir, filename));
  return `data:font/woff2;base64,${buffer.toString('base64')}`;
};

const buildDocument = (order, items, fontCyrillic, fontLatin, paid) => {
  const totalKopecks = items.reduce((sum, item) => sum + item.lineTotalKopecks, 0);
  const paymentStatus = paid ? 'оплачен' : 'не оплачен';
  const paymentLabel = paid ? 'ОПЛАЧЕНО' : 'Ожидает оплаты';
  const rows = items.map((item, index) => `
    <tr>
      <td class="number">${index + 1}</td>
      <td class="product">
        <div>${escapeHtml(item.supplierName)}</div>
        <span class="sku">Артикул: ${escapeHtml(item.supplierSku)}</span>
      </td>
      <td class="quantity">${escapeHtml(item.quantity)} ${escapeHtml(item.unit)}</td>
      <td class="money">${formatMoney(item.unitPriceKopecks)}</td>
      <td class="money total-cell">${formatMoney(item.lineTotalKopecks)}</td>
    </tr>`).join('');

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <style>
    @font-face {
      font-family: 'Golos Text';
      src: url('${fontCyrillic}') format('woff2');
      font-weight: 400 700;
      font-style: normal;
      font-display: block;
    }
    @font-face {
      font-family: 'Golos Text';
      src: url('${fontLatin}') format('woff2');
      font-weight: 400 700;
      font-style: normal;
      font-display: block;
    }
    @page { size: A4; margin: 15mm 15mm 16mm; }
    :root {
      color: #18211d;
      font-family: 'Golos Text', Arial, sans-serif;
      font-size: 12px;
      line-height: 1.35;
      font-variant-numeric: tabular-nums;
    }
    * { box-sizing: border-box; }
    body { margin: 0; background: #fffdf9; }
    .page-content { padding-bottom: 0; }
    .topline { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; border-bottom: 2px solid #155e46; padding-bottom: 12px; }
    .eyebrow { color: #155e46; font-size: 10px; font-weight: 700; letter-spacing: .11em; text-transform: uppercase; }
    h1 { margin: 4px 0 2px; color: #18211d; font-size: 28px; line-height: 1.06; font-weight: 700; letter-spacing: -.025em; }
    .number-line { color: #52635b; font-size: 11px; }
    .number-line strong { color: #18211d; font-size: 13px; }
    .badge { display: inline-block; border: 1px solid #d49a38; border-radius: 5px; background: #fff1cf; color: #805613; font-size: 9px; font-weight: 700; letter-spacing: .075em; padding: 6px 9px; text-align: center; white-space: nowrap; }
    .status { margin-top: 7px; border-radius: 5px; background: ${paid ? '#dcefe7' : '#edf1ee'}; color: ${paid ? '#155e46' : '#52635b'}; font-size: 11px; font-weight: 700; padding: 6px 10px; text-align: center; white-space: nowrap; }
    .notice { margin: 14px 0 15px; border-left: 3px solid #d49a38; border-radius: 3px; background: #fff3d9; color: #76551d; font-size: 10.5px; font-weight: 700; letter-spacing: .025em; padding: 9px 12px; }
    .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 22px; margin-bottom: 16px; }
    .section-label { color: #6f8178; font-size: 9px; font-weight: 700; letter-spacing: .1em; margin-bottom: 5px; text-transform: uppercase; }
    .party-name { font-size: 13px; font-weight: 700; margin-bottom: 3px; }
    .party-copy { color: #52635b; font-size: 10.5px; line-height: 1.45; }
    .party-copy strong { color: #18211d; font-weight: 600; }
    .subtle { color: #78877f; font-size: 9px; font-style: italic; }
    .items-title { align-items: baseline; display: flex; justify-content: space-between; margin-bottom: 7px; }
    .items-title h2 { color: #18211d; font-size: 14px; margin: 0; }
    .items-count { color: #6f8178; font-size: 10.5px; }
    table { border-collapse: collapse; width: 100%; table-layout: fixed; }
    thead { display: table-header-group; }
    thead th { background: #e9f0ec; border-bottom: 1px solid #b9cbc1; color: #456057; font-size: 9px; font-weight: 700; letter-spacing: .035em; padding: 8px 6px; text-align: left; text-transform: uppercase; }
    th.number, td.number { width: 7%; text-align: center; }
    th.product, td.product { width: 43%; }
    th.quantity, td.quantity { width: 13%; text-align: right; }
    th.unit-price, td.unit-price { width: 18%; text-align: right; }
    th.line-total, td.line-total { width: 19%; text-align: right; }
    tbody tr { break-inside: avoid; page-break-inside: avoid; }
    tbody td { border-bottom: 1px solid #e4e9e5; padding: 7px 6px; vertical-align: top; }
    tbody tr:last-child td { border-bottom: 1px solid #b9cbc1; }
    td.number { color: #6f8178; font-size: 10px; padding-top: 10px; }
    td.product { font-size: 11px; line-height: 1.3; overflow-wrap: anywhere; }
    .sku { color: #7b8c83; display: block; font-size: 9px; margin-top: 3px; }
    td.quantity, td.money { color: #18211d; font-size: 11px; white-space: nowrap; }
    td.quantity { padding-top: 10px; }
    td.money { padding-top: 10px; text-align: right; }
    .total-cell { font-weight: 600; }
    .summary { display: grid; grid-template-columns: 1fr 47%; gap: 18px; margin-top: 16px; page-break-inside: avoid; }
    .summary-notes { color: #52635b; font-size: 10px; line-height: 1.5; padding-top: 4px; }
    .summary-notes div { margin-bottom: 4px; }
    .summary-notes strong { color: #155e46; }
    .total-box { border: 1px solid #b9cbc1; border-radius: 6px; background: #f0f5f2; padding: 12px 14px; }
    .total-caption { color: #52635b; font-size: 11px; }
    .total-value { color: #155e46; font-size: 24px; font-weight: 700; letter-spacing: -.02em; margin-top: 3px; text-align: right; white-space: nowrap; }
    .total-status { border-top: 1px solid #ccdad2; color: ${paid ? '#155e46' : '#52635b'}; font-size: 10.5px; font-weight: 700; margin-top: 8px; padding-top: 8px; text-align: right; }
    .footer { bottom: 7mm; color: #829189; font-size: 8.5px; left: 15mm; position: fixed; right: 15mm; text-align: center; }
  </style>
</head>
<body>
  <main class="page-content">
    <header class="topline">
      <div>
        <div class="eyebrow">Учебный документ</div>
        <h1>УЧЕБНЫЙ СЧЁТ</h1>
        <div class="number-line">Счёт на оплату № <strong>${escapeHtml(order.invoice.number)}</strong> · Заявка № ${escapeHtml(order.number)} · ${items.length} позиций</div>
      </div>
      <div>
        <div class="badge">УЧЕБНЫЙ ДОКУМЕНТ</div>
        <div class="status">${paymentLabel}</div>
      </div>
    </header>

    <div class="notice">ВЫМЫШЛЕННЫЕ ДАННЫЕ. НЕ ДЛЯ РЕАЛЬНЫХ ПЛАТЕЖЕЙ.</div>

    <section class="parties">
      <div>
        <div class="section-label">Продавец</div>
        <div class="party-name">ООО «Учебный поставщик»</div>
        <div class="party-copy">Вымышленная организация<br><span class="subtle">Банковские реквизиты не указаны — документ учебный.</span></div>
      </div>
      <div>
        <div class="section-label">Покупатель / плательщик</div>
        <div class="party-name">${escapeHtml(order.payer.name)}</div>
        <div class="party-copy"><strong>ИНН:</strong> ${escapeHtml(order.payer.inn)} · <strong>КПП:</strong> ${escapeHtml(order.payer.kpp)}<br><strong>Адрес:</strong> ${escapeHtml(order.payer.address)}<br><strong>Email:</strong> ${escapeHtml(order.payer.email)}<br><span class="subtle">Реквизиты учебные, вымышленные.</span></div>
      </div>
    </section>

    <section>
      <div class="items-title"><h2>Состав счёта</h2><span class="items-count">Все позиции подобраны</span></div>
      <table>
        <thead><tr>
          <th class="number">№</th>
          <th class="product">Товар поставщика</th>
          <th class="quantity">Кол-во</th>
          <th class="unit-price">Цена за ед., руб.</th>
          <th class="line-total">Сумма, руб.</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>

    <section class="summary">
      <div class="summary-notes">
        <div><strong>Все ${items.length} позиций подобраны.</strong> Сумма окончательная.</div>
        <div>Учебная сумма; отдельное начисление НДС не предусмотрено.</div>
      </div>
      <div class="total-box">
        <div class="total-caption">Итого к оплате:</div>
        <div class="total-value">${formatMoney(totalKopecks)} руб.</div>
        <div class="total-status">Статус оплаты: ${paymentStatus}</div>
      </div>
    </section>
  </main>
  <footer class="footer">Учебный документ · Вымышленные реквизиты · Не для реальных платежей</footer>
</body>
</html>`;
};

const main = async () => {
  const order = JSON.parse(await readFile(orderPath, 'utf8'));
  const items = order.items.map((item) => item.id === 10 && item.status === 'pending'
    ? {
      ...item,
      supplierName: 'Тройник ПВХ для наружной канализации DN160/110, 45°',
      supplierSku: 'DEMO-010',
      unitPriceKopecks: 124500,
      lineTotalKopecks: 124500 * item.quantity,
    }
    : item);

  if (items.length !== 10 || items.some((item) => item.unitPriceKopecks == null || item.lineTotalKopecks == null)) {
    throw new Error('Для учебного счёта должны быть рассчитаны все 10 позиций.');
  }

  await mkdir(outputDir, { recursive: true });
  const [fontCyrillic, fontLatin] = await Promise.all([
    readFontAsDataUri('golos-text-cyrillic-wght-normal.woff2'),
    readFontAsDataUri('golos-text-latin-wght-normal.woff2'),
  ]);

  const browser = await chromium.launch();
  try {
    for (const paid of [false, true]) {
      const page = await browser.newPage();
      try {
        await page.setContent(buildDocument(order, items, fontCyrillic, fontLatin, paid), { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        const filename = paid ? 'invoice-demo-853933-paid.pdf' : 'invoice-demo-853933-unpaid.pdf';
        const outputPath = resolve(outputDir, filename);
        await page.pdf({ path: outputPath, format: 'A4', printBackground: true, preferCSSPageSize: true });
        const file = await stat(outputPath);
        console.log(`${outputPath} — ${file.size} байт`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
