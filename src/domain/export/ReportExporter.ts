import JsBarcode from 'jsbarcode';
import type { ManifestGroup, ManifestItem, ResentParcel, ScanRecord, Session } from '../model/Models';
import {
  buildResentMap,
  findResentMatch,
  isItemResent,
} from '../parser/ResentAndSearchHelper';
import {
  formatDateTimeAr,
  formatIqd,
  parseAmountToLong,
} from '../parser/TextCleanupHelper';

function escapeCsvCell(val: string | number | null | undefined): string {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates exact UTF-8 BOM CSV with the 11 required Arabic columns for Microsoft Excel.
 */
export function exportSessionCsv(params: {
  session: Session;
  items: ManifestItem[];
  resentParcels: ResentParcel[];
  selectedGroup?: ManifestGroup | null;
}): void {
  const { session, items, resentParcels, selectedGroup } = params;
  const resentMap = buildResentMap(resentParcels);
  const scopedItems = selectedGroup
    ? items.filter((it) => it.manifestGroupId === selectedGroup.id)
    : items;

  const manifestNo = selectedGroup?.manifestNumber || session.manifestNumber || '';
  const branch = selectedGroup?.tenantBranch || session.tenantBranch || '';
  const accountant = selectedGroup?.accountant || session.accountant || '';
  const date = selectedGroup?.manifestDate || session.manifestDate || '';

  const rows: string[] = [];
  rows.push(['اسم الجلسة', session.name, 'رقم الكشف', manifestNo ? `#${manifestNo}` : ''].map(escapeCsvCell).join(','));
  rows.push(['الفرع / المستأجر', branch, 'المحاسب', accountant, 'التاريخ', date].map(escapeCsvCell).join(','));
  rows.push('');

  // Exact 11 column headers
  rows.push(
    [
      'ت',
      'رقم الكشف',
      'رقم الوصل',
      'المتجر / البائع',
      'هاتف المستلم',
      'العنوان',
      'مبلغ الوصل',
      'الحالة في الكشف',
      'حالة التدقيق',
      'وقت التدقيق',
      'ملاحظة',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  scopedItems.forEach((item, idx) => {
    const rp = findResentMatch(item.waybillNumber, resentMap);
    const auditStatus = item.isVerified
      ? 'موجود في القائمة'
      : isItemResent(item, resentMap)
        ? 'معاد إرساله (ليس من النواقص)'
        : 'ناقص (لم يصل)';

    const noteParts: string[] = [];
    if (item.userNote) noteParts.push(item.userNote);
    if (!item.isVerified && rp?.reasonOrNote) noteParts.push(`إعادة إرسال: ${rp.reasonOrNote}`);

    rows.push(
      [
        idx + 1,
        item.manifestNumber || manifestNo,
        item.waybillNumber,
        item.seller,
        item.receiverPhone,
        item.address,
        item.waybillAmount,
        item.statusNote,
        auditStatus,
        item.verifiedAt ? formatDateTimeAr(item.verifiedAt) : '',
        noteParts.join(' | '),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  const csvContent = `\uFEFF${rows.join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `report_session_${session.id ?? 0}_${Date.now()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function generateCode128SvgMarkup(value: string): string {
  const safeVal = (value || '').trim();
  if (!safeVal) return '';
  try {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, safeVal, {
      format: 'CODE128',
      width: 1.5,
      height: 36,
      displayValue: true,
      fontSize: 11,
      margin: 2,
      background: '#ffffff',
      lineColor: '#0f172a',
    });
    return svg.outerHTML;
  } catch {
    return '';
  }
}

function escapeHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Opens an A4 RTL print-ready HTML report in a clean print frame with Cairo font and Code128 barcodes.
 * Uses hidden iframe instead of window.open to stay iframe-safe inside AI Studio!
 */
export function printArabicPdfReport(params: {
  session: Session;
  items: ManifestItem[];
  scans: ScanRecord[];
  resentParcels: ResentParcel[];
  selectedGroup?: ManifestGroup | null;
}): void {
  const { session, items, scans, resentParcels, selectedGroup } = params;
  const resentMap = buildResentMap(resentParcels);

  const scopedItems = selectedGroup
    ? items.filter((it) => it.manifestGroupId === selectedGroup.id)
    : items;
  const scopedExtras = scans.filter(
    (s) =>
      s.status === 'EXTRA' &&
      (!selectedGroup || !s.manifestGroupId || s.manifestGroupId === selectedGroup.id)
  );

  const verifiedItems = scopedItems.filter((it) => it.isVerified);
  const resentItems = scopedItems.filter((it) => isItemResent(it, resentMap));
  const missingItems = scopedItems.filter(
    (it) => !it.isVerified && !isItemResent(it, resentMap)
  );

  const totalAmount = scopedItems.reduce((a, it) => a + parseAmountToLong(it.waybillAmount), 0);
  const verifiedAmount = verifiedItems.reduce((a, it) => a + parseAmountToLong(it.waybillAmount), 0);
  const resentAmount = resentItems.reduce((a, it) => a + parseAmountToLong(it.waybillAmount), 0);
  const missingAmount = missingItems.reduce((a, it) => a + parseAmountToLong(it.waybillAmount), 0);

  const manifestNo = selectedGroup?.manifestNumber || session.manifestNumber || '—';
  const branch = selectedGroup?.tenantBranch || session.tenantBranch || '—';
  const dateStr = selectedGroup?.manifestDate || session.manifestDate || '—';
  const nowStr = formatDateTimeAr(Date.now());

  const missingCardsHtml = missingItems
    .map((it, idx) => {
      const barcodeSvg = generateCode128SvgMarkup(it.waybillNumber);
      return `
        <div class="parcel-card missing-card">
          <div class="parcel-info">
            <div class="parcel-top">
              <span class="idx">${idx + 1}</span>
              <span class="waybill" dir="ltr">#${escapeHtml(it.waybillNumber)}</span>
              ${it.manifestNumber ? `<span class="tag">كشف #${escapeHtml(it.manifestNumber)}</span>` : ''}
              <span class="amount">${escapeHtml(formatIqd(it.waybillAmount))}</span>
            </div>
            <div class="seller">المتجر: ${escapeHtml(it.seller || 'غير محدد')}</div>
            <div class="meta">
              <span dir="ltr">${escapeHtml(it.receiverPhone || '—')}</span>
              <span> · </span>
              <span>${escapeHtml(it.address || '—')}</span>
            </div>
            ${it.statusNote || it.userNote ? `<div class="note">${escapeHtml([it.statusNote, it.userNote].filter(Boolean).join(' — '))}</div>` : ''}
          </div>
          <div class="barcode-box">${barcodeSvg}</div>
        </div>
      `;
    })
    .join('');

  const resentRowsHtml = resentItems
    .map((it, idx) => {
      const rp = findResentMatch(it.waybillNumber, resentMap);
      return `
        <tr>
          <td>${idx + 1}</td>
          <td dir="ltr">${escapeHtml(it.waybillNumber)}</td>
          <td>${escapeHtml(it.seller || '—')}</td>
          <td dir="ltr">${escapeHtml(it.receiverPhone || '—')}</td>
          <td>${escapeHtml(it.address || '—')}</td>
          <td>${escapeHtml(formatIqd(it.waybillAmount))}</td>
          <td>${escapeHtml(rp?.reasonOrNote || 'معاد إرساله')}</td>
        </tr>
      `;
    })
    .join('');

  const verifiedRowsHtml = verifiedItems
    .map((it, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td dir="ltr">${escapeHtml(it.waybillNumber)}</td>
        <td>${escapeHtml(it.seller || '—')}</td>
        <td dir="ltr">${escapeHtml(it.receiverPhone || '—')}</td>
        <td>${escapeHtml(it.address || '—')}</td>
        <td>${escapeHtml(formatIqd(it.waybillAmount))}</td>
        <td>${escapeHtml(it.verifiedAt ? formatDateTimeAr(it.verifiedAt) : '—')}</td>
      </tr>
    `)
    .join('');

  const extrasRowsHtml = scopedExtras
    .map((s, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td dir="ltr">${escapeHtml(s.code)}</td>
        <td>${escapeHtml(formatDateTimeAr(s.timestamp))}</td>
        <td>${escapeHtml(s.note || 'ليس موجود في القائمة')}</td>
      </tr>
    `)
    .join('');

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8" />
<title>تقرير تدقيق - ${escapeHtml(session.name)}</title>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&display=swap" rel="stylesheet" />
<style>
  @page { size: A4 portrait; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Cairo', system-ui, sans-serif; color: #0f172a; margin: 0; padding: 0; font-size: 12px; line-height: 1.5; background: #fff; }
  .banner { background: #0f3b66; color: #fff; padding: 16px 20px; border-radius: 8px; margin-bottom: 14px; }
  .banner h1 { margin: 0 0 6px; font-size: 18px; font-weight: 700; }
  .banner-meta { display: flex; flex-wrap: wrap; gap: 14px; font-size: 11px; opacity: 0.92; }
  .summary-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 16px; }
  .stat { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
  .stat .lbl { font-size: 10px; color: #475569; }
  .stat .val { font-size: 15px; font-weight: 700; }
  .stat .amt { font-size: 10px; color: #334155; }
  .stat.green { background: #dcfce7; border-color: #86efac; color: #166534; }
  .stat.red { background: #fee2e2; border-color: #fca5a5; color: #991b1b; }
  .stat.blue { background: #e0f2fe; border-color: #7dd3fc; color: #075985; }
  .section-title { font-size: 14px; font-weight: 700; padding: 6px 10px; border-radius: 5px; margin: 14px 0 8px; break-after: avoid; }
  .section-title.red { background: #fee2e2; color: #991b1b; }
  .section-title.blue { background: #e0f2fe; color: #075985; }
  .section-title.green { background: #dcfce7; color: #166534; }
  .section-title.orange { background: #ffedd5; color: #9a3412; }
  .parcel-card { display: flex; align-items: center; justify-content: space-between; gap: 12px; border: 1px solid #fca5a5; background: #fff; border-radius: 6px; padding: 8px 10px; margin-bottom: 8px; break-inside: avoid; }
  .parcel-info { flex: 1; }
  .parcel-top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 3px; }
  .idx { background: #fee2e2; color: #991b1b; font-weight: 700; padding: 1px 6px; border-radius: 4px; font-size: 10px; }
  .waybill { font-weight: 700; font-size: 13px; color: #0f172a; }
  .tag { font-size: 10px; color: #0369a1; font-weight: 600; }
  .amount { font-weight: 700; color: #991b1b; margin-right: auto; }
  .seller { font-weight: 700; font-size: 12px; color: #0f3b66; }
  .meta { font-size: 11px; color: #334155; }
  .note { font-size: 10px; color: #64748b; margin-top: 2px; }
  .barcode-box { flex-shrink: 0; text-align: center; }
  .barcode-box svg { max-width: 170px; height: auto; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 10.5px; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: right; }
  th { background: #f1f5f9; font-weight: 700; }
  tr { break-inside: avoid; }
  .footer { margin-top: 16px; border-top: 1px solid #cbd5e1; padding-top: 6px; font-size: 10px; color: #64748b; text-align: center; }
</style>
</head>
<body>
  <div class="banner">
    <h1>تقرير تدقيق ومطابقة الطرود والباركودات</h1>
    <div class="banner-meta">
      <span><strong>الجلسة:</strong> ${escapeHtml(session.name)}</span>
      <span><strong>رقم الكشف:</strong> #${escapeHtml(manifestNo)}</span>
      <span><strong>الفرع:</strong> ${escapeHtml(branch)}</span>
      <span><strong>تاريخ الكشف:</strong> ${escapeHtml(dateStr)}</span>
      <span><strong>وقت الطباعة:</strong> ${escapeHtml(nowStr)}</span>
    </div>
  </div>

  <div class="summary-grid">
    <div class="stat">
      <div class="lbl">إجمالي الكشف</div>
      <div class="val">${scopedItems.length}</div>
      <div class="amt">${escapeHtml(formatIqd(totalAmount))}</div>
    </div>
    <div class="stat green">
      <div class="lbl">موجود / واصل</div>
      <div class="val">${verifiedItems.length}</div>
      <div class="amt">${escapeHtml(formatIqd(verifiedAmount))}</div>
    </div>
    <div class="stat blue">
      <div class="lbl">معاد إرساله (مستثنى)</div>
      <div class="val">${resentItems.length}</div>
      <div class="amt">${escapeHtml(formatIqd(resentAmount))}</div>
    </div>
    <div class="stat red">
      <div class="lbl">النواقص الفعلية</div>
      <div class="val">${missingItems.length}</div>
      <div class="amt">${escapeHtml(formatIqd(missingAmount))}</div>
    </div>
    <div class="stat">
      <div class="lbl">الزوائد غير بالقائمة</div>
      <div class="val">${scopedExtras.length}</div>
      <div class="amt">طرود إضافية</div>
    </div>
  </div>

  ${missingItems.length > 0 ? `<div class="section-title red">النواقص الفعلية مع باركودات Code128 (${missingItems.length} طرد)</div>${missingCardsHtml}` : `<div class="section-title green">لا توجد نواقص فعلية في هذا الكشف</div>`}

  ${resentItems.length > 0 ? `
    <div class="section-title blue">البريد المعاد إرساله — مستثنى من النواقص (${resentItems.length} طرد)</div>
    <table>
      <thead><tr><th>ت</th><th>رقم الوصل</th><th>المتجر / البائع</th><th>الهاتف</th><th>العنوان</th><th>المبلغ</th><th>الملاحظة / السبب</th></tr></thead>
      <tbody>${resentRowsHtml}</tbody>
    </table>
  ` : ''}

  ${verifiedItems.length > 0 ? `
    <div class="section-title green">الطرود الموجودة / المستلمة (${verifiedItems.length} طرد)</div>
    <table>
      <thead><tr><th>ت</th><th>رقم الوصل</th><th>المتجر / البائع</th><th>الهاتف</th><th>العنوان</th><th>المبلغ</th><th>وقت التدقيق</th></tr></thead>
      <tbody>${verifiedRowsHtml}</tbody>
    </table>
  ` : ''}

  ${scopedExtras.length > 0 ? `
    <div class="section-title orange">الطرود الزائدة غير الموجودة بالقائمة (${scopedExtras.length} طرد)</div>
    <table>
      <thead><tr><th>ت</th><th>الرمز / الباركود</th><th>وقت المسح</th><th>ملاحظة</th></tr></thead>
      <tbody>${extrasRowsHtml}</tbody>
    </table>
  ` : ''}

  <div class="footer">مدقق البريد — فرز وتدقيق طرود ورواجع الشحن · ${escapeHtml(nowStr)}</div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 2000);
    }
  };

  if (iframe.contentWindow) {
    iframe.onload = () => setTimeout(triggerPrint, 350);
  }
  setTimeout(triggerPrint, 900);
}
