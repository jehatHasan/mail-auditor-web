import type { ManifestGroup, ManifestItem, ResentParcel, ScanRecord, Session } from '../model/Models';
import {
  cleanGeneralText,
  cleanPhoneDigits,
  cleanWaybillCode,
  normalizeWaybillKey,
} from './TextCleanupHelper';

export function buildResentMap(resentParcels: ResentParcel[]): Map<string, ResentParcel> {
  const map = new Map<string, ResentParcel>();
  for (const rp of resentParcels) {
    const key = normalizeWaybillKey(rp.waybillNumber);
    if (key) {
      map.set(key, rp);
    }
  }
  return map;
}

export function findResentMatch(
  waybillNumber: string | null | undefined,
  resentMap: Map<string, ResentParcel>
): ResentParcel | null {
  if (!waybillNumber) return null;
  const key = normalizeWaybillKey(waybillNumber);
  if (!key) return null;
  return resentMap.get(key) ?? null;
}

/**
 * Exact rule from specification:
 * An item is classified as "resent (excluded from missing)" IFF:
 *   !item.isVerified && findResentMatch(item.waybillNumber, resentMap) != null
 */
export function isItemResent(
  item: ManifestItem,
  resentMap: Map<string, ResentParcel>
): boolean {
  if (item.isVerified) return false;
  return findResentMatch(item.waybillNumber, resentMap) !== null;
}

function normalizedQueryParts(rawQuery: string) {
  const qText = cleanGeneralText(rawQuery).toLowerCase();
  const qNoHash = qText.replace(/^#+/, '').trim();
  const qWaybillKey = normalizeWaybillKey(rawQuery);
  const qDigits = cleanPhoneDigits(rawQuery);
  return { qText, qNoHash, qWaybillKey, qDigits };
}

export function matchesManifestItem(item: ManifestItem, rawQuery: string): boolean {
  if (!rawQuery.trim()) return true;
  const { qText, qNoHash, qWaybillKey, qDigits } = normalizedQueryParts(rawQuery);

  const itemWaybill = cleanWaybillCode(item.waybillNumber).toLowerCase();
  const itemKey = normalizeWaybillKey(item.waybillNumber);

  if (qWaybillKey && itemKey && (itemKey.includes(qWaybillKey) || qWaybillKey === itemKey)) {
    return true;
  }
  if (qNoHash && itemWaybill.includes(qNoHash)) return true;

  if (qDigits.length >= 3) {
    const phoneDigits = cleanPhoneDigits(item.receiverPhone);
    if (phoneDigits.includes(qDigits)) return true;
  }

  const haystack = [
    item.seller,
    item.address,
    item.manifestNumber,
    item.waybillAmount,
    item.statusNote,
    item.userNote || '',
    item.date,
    item.receiverPhone,
  ]
    .map((s) => cleanGeneralText(s).toLowerCase())
    .join(' ');

  return haystack.includes(qText) || (qNoHash.length > 0 && haystack.includes(qNoHash));
}

export function matchesExtraScan(scan: ScanRecord, rawQuery: string): boolean {
  if (!rawQuery.trim()) return true;
  const { qText, qNoHash, qWaybillKey, qDigits } = normalizedQueryParts(rawQuery);
  const codeClean = cleanWaybillCode(scan.code).toLowerCase();
  const codeKey = normalizeWaybillKey(scan.code);
  if (qWaybillKey && codeKey && codeKey.includes(qWaybillKey)) return true;
  if (qNoHash && codeClean.includes(qNoHash)) return true;
  if (qDigits.length >= 3 && cleanPhoneDigits(scan.code).includes(qDigits)) return true;
  const hay = `${scan.manifestNumber} ${scan.note || ''} ${scan.secondaryCodes}`.toLowerCase();
  return hay.includes(qText);
}

export function matchesSessionOrGroup(
  session: Session,
  group: ManifestGroup | undefined,
  rawQuery: string
): boolean {
  if (!rawQuery.trim()) return true;
  const { qText, qNoHash } = normalizedQueryParts(rawQuery);
  const hay = [
    session.name,
    session.manifestNumber,
    session.tenantBranch,
    session.accountant,
    session.manifestDate,
    session.totalAmount,
    group?.manifestNumber || '',
    group?.tenantBranch || '',
    group?.accountant || '',
    group?.manifestDate || '',
    group?.totalAmount || '',
  ]
    .map((s) => cleanGeneralText(s).toLowerCase())
    .join(' ');
  return hay.includes(qText) || (qNoHash.length > 0 && hay.includes(qNoHash));
}

export function matchesResentParcel(
  parcel: ResentParcel,
  linkedManifests: string[],
  rawQuery: string
): boolean {
  if (!rawQuery.trim()) return true;
  const { qText, qNoHash, qWaybillKey, qDigits } = normalizedQueryParts(rawQuery);
  const key = normalizeWaybillKey(parcel.waybillNumber);
  if (qWaybillKey && key && key.includes(qWaybillKey)) return true;
  if (qNoHash && cleanWaybillCode(parcel.waybillNumber).toLowerCase().includes(qNoHash)) return true;
  if (qDigits.length >= 3 && cleanPhoneDigits(parcel.receiverPhone).includes(qDigits)) return true;
  const hay = [
    parcel.seller,
    parcel.address,
    parcel.waybillAmount,
    parcel.originManifestNumber,
    parcel.reasonOrNote,
    parcel.receiverPhone,
    ...linkedManifests,
  ]
    .map((s) => cleanGeneralText(s).toLowerCase())
    .join(' ');
  return hay.includes(qText) || (qNoHash.length > 0 && hay.includes(qNoHash));
}
