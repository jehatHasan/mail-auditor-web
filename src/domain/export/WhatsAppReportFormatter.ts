import type { ManifestGroup, ManifestItem, ResentParcel, ScanRecord, Session } from '../model/Models';
import {
  buildResentMap,
  findResentMatch,
  isItemResent,
} from '../parser/ResentAndSearchHelper';
import {
  formatDateTimeAr,
  formatIqd,
  isolateLtr,
  normalizeWhatsAppPhone,
  parseAmountToLong,
} from '../parser/TextCleanupHelper';

export interface WhatsAppReportOptions {
  session: Session;
  items: ManifestItem[];
  scans: ScanRecord[];
  resentParcels: ResentParcel[];
  selectedGroup?: ManifestGroup | null;
  includeResent: boolean;
  includeExtras: boolean;
}

export function formatWhatsAppMissingReport(opts: WhatsAppReportOptions): string {
  const {
    session,
    items,
    scans,
    resentParcels,
    selectedGroup,
    includeResent,
    includeExtras,
  } = opts;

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
  const manifestDate = selectedGroup?.manifestDate || session.manifestDate || '—';
  const branch = selectedGroup?.tenantBranch || session.tenantBranch || '—';
  const accountant = selectedGroup?.accountant || session.accountant || '—';
  const reportTime = formatDateTimeAr(Date.now());

  const lines: string[] = [];
  lines.push('*تقرير نواقص تدقيق البريد*');
  lines.push('━━━━━━━━━━━━━━━━');
  lines.push(`الجلسة: ${session.name}`);
  lines.push(`رقم الكشف: #${manifestNo}`);
  lines.push(`تاريخ الكشف: ${manifestDate}`);
  if (branch !== '—') lines.push(`الفرع / المستأجر: ${branch}`);
  if (accountant !== '—') lines.push(`المحاسب: ${accountant}`);
  lines.push(`وقت إعداد التقرير: ${reportTime}`);
  lines.push('');
  lines.push('*ملخص الجرد والمحاسبة:*');
  lines.push(`• إجمالي الكشف: ${scopedItems.length} طرد (${formatIqd(totalAmount)})`);
  lines.push(`• موجود / واصل: ${verifiedItems.length} طرد (${formatIqd(verifiedAmount)})`);
  lines.push(`• معاد إرساله (مستثنى من النواقص): ${resentItems.length} طرد (${formatIqd(resentAmount)})`);
  lines.push(`• النواقص الفعلية: ${missingItems.length} طرد (${formatIqd(missingAmount)})`);
  if (includeExtras && scopedExtras.length > 0) {
    lines.push(`• طرود زائدة (غير بالقائمة): ${scopedExtras.length} طرد`);
  }

  lines.push('');
  if (missingItems.length === 0) {
    lines.push('✅ لا توجد نواقص فعلية في هذا الكشف.');
  } else {
    lines.push(`*قائمة النواقص (${missingItems.length} طرد):*`);
    missingItems.forEach((it, idx) => {
      lines.push('');
      lines.push(`${idx + 1}) الوصل: ${isolateLtr(it.waybillNumber)}${it.manifestNumber ? ` | كشف #${it.manifestNumber}` : ''}`);
      if (it.seller) lines.push(`   المتجر: ${it.seller}`);
      if (it.waybillAmount) lines.push(`   السعر: ${formatIqd(it.waybillAmount)}`);
      if (it.receiverPhone) lines.push(`   الهاتف: ${isolateLtr(it.receiverPhone)}`);
      if (it.address) lines.push(`   العنوان: ${it.address}`);
      if (it.statusNote) lines.push(`   حالة الكشف: ${it.statusNote}`);
      if (it.userNote) lines.push(`   ملاحظة: ${it.userNote}`);
    });
  }

  if (includeResent && resentItems.length > 0) {
    lines.push('');
    lines.push(`*البريد المعاد إرساله — ليس من النواقص (${resentItems.length} طرد):*`);
    resentItems.forEach((it, idx) => {
      const rp = findResentMatch(it.waybillNumber, resentMap);
      lines.push(
        `${idx + 1}) ${isolateLtr(it.waybillNumber)}${it.seller ? ` — ${it.seller}` : ''}${it.waybillAmount ? ` (${formatIqd(it.waybillAmount)})` : ''}${rp?.reasonOrNote ? ` | ${rp.reasonOrNote}` : ''}`
      );
    });
  }

  if (includeExtras && scopedExtras.length > 0) {
    lines.push('');
    lines.push(`*طرود زائدة غير موجودة بالقائمة (${scopedExtras.length} طرد):*`);
    scopedExtras.forEach((s, idx) => {
      lines.push(`${idx + 1}) ${isolateLtr(s.code)}${s.note ? ` — ${s.note}` : ''}`);
    });
  }

  lines.push('');
  lines.push('— أُعد بواسطة نظام مدقق البريد');

  return lines.join('\n');
}

export function buildWhatsAppUrl(reportText: string, recipientPhone?: string): string {
  const encoded = encodeURIComponent(reportText);
  const normalizedPhone = normalizeWhatsAppPhone(recipientPhone || '');
  if (normalizedPhone.length >= 10) {
    return `https://wa.me/${normalizedPhone}?text=${encoded}`;
  }
  return `https://api.whatsapp.com/send?text=${encoded}`;
}
