import { getDriveStoreSnapshot, mutateDriveData } from '../drive/DriveStore';
import {
  ConfidenceLevel,
  ScanMethod,
  ScanSource,
  VerificationStatus,
} from '../../domain/model/Enums';
import type {
  ManifestGroup,
  ManifestGroupStats,
  ManifestItem,
  ManifestParsedResult,
  ResentParcel,
  ScanRecord,
  Session,
  SessionStats,
  VerifyResult,
} from '../../domain/model/Models';
import {
  buildResentMap,
  findResentMatch,
  isItemResent,
} from '../../domain/parser/ResentAndSearchHelper';
import {
  cleanWaybillCode,
  formatIqd,
  normalizeWaybillKey,
  parseAmountToLong,
} from '../../domain/parser/TextCleanupHelper';
import { auth, safeGenerateId, safeWaybillDocId } from '../../lib/firebase';

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('يرجى ربط حساب Google Drive أولاً لحفظ البيانات.');
  }
  return uid;
}

function clamp(val: string | undefined | null, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

export function computeGroupStats(
  group: ManifestGroup,
  items: ManifestItem[],
  resentMap: Map<string, ResentParcel>
): ManifestGroupStats {
  const totalManifestItems = items.length;
  let verifiedCount = 0;
  let resentCount = 0;
  let totalAmountSum = 0;
  let verifiedAmountValue = 0;
  let resentAmountValue = 0;
  let missingAmountValue = 0;

  for (const item of items) {
    const amt = parseAmountToLong(item.waybillAmount);
    totalAmountSum += amt;
    if (item.isVerified) {
      verifiedCount += 1;
      verifiedAmountValue += amt;
    } else if (findResentMatch(item.waybillNumber, resentMap) !== null) {
      resentCount += 1;
      resentAmountValue += amt;
    } else {
      missingAmountValue += amt;
    }
  }

  const missingCount = Math.max(0, totalManifestItems - verifiedCount - resentCount);
  const totalAmountValue =
    totalAmountSum > 0 ? totalAmountSum : parseAmountToLong(group.totalAmount);
  const progressFraction =
    totalManifestItems > 0
      ? Math.min(1, Math.max(0, (verifiedCount + resentCount) / totalManifestItems))
      : 0;

  return {
    group,
    totalManifestItems,
    verifiedCount,
    resentCount,
    missingCount,
    totalAmountValue,
    verifiedAmountValue,
    resentAmountValue,
    missingAmountValue,
    progressFraction,
    progressPercent: Math.floor(progressFraction * 100),
  };
}

export function computeSessionStats(
  session: Session | undefined | null,
  items: ManifestItem[],
  scans: ScanRecord[],
  resentMap: Map<string, ResentParcel>
): SessionStats {
  const totalManifestItems = items.length;
  let verifiedCount = 0;
  let resentCount = 0;
  let totalAmountSum = 0;
  let verifiedAmountValue = 0;
  let resentAmountValue = 0;
  let missingAmountValue = 0;

  for (const item of items) {
    const amt = parseAmountToLong(item.waybillAmount);
    totalAmountSum += amt;
    if (item.isVerified) {
      verifiedCount += 1;
      verifiedAmountValue += amt;
    } else if (findResentMatch(item.waybillNumber, resentMap) !== null) {
      resentCount += 1;
      resentAmountValue += amt;
    } else {
      missingAmountValue += amt;
    }
  }

  const missingCount = Math.max(0, totalManifestItems - verifiedCount - resentCount);
  let extrasCount = 0;
  let duplicatesCount = 0;
  let unreadableCount = 0;
  for (const s of scans) {
    if (s.status === VerificationStatus.EXTRA) extrasCount += 1;
    else if (s.status === VerificationStatus.DUPLICATE) duplicatesCount += 1;
    else if (s.status === VerificationStatus.UNREADABLE) unreadableCount += 1;
  }

  const totalAmountValue =
    totalAmountSum > 0 ? totalAmountSum : parseAmountToLong(session?.totalAmount);
  const progressFraction =
    totalManifestItems > 0
      ? Math.min(1, Math.max(0, (verifiedCount + resentCount) / totalManifestItems))
      : 0;

  return {
    totalManifestItems,
    verifiedCount,
    resentCount,
    missingCount,
    extrasCount,
    duplicatesCount,
    unreadableCount,
    totalAmountValue,
    verifiedAmountValue,
    resentAmountValue,
    missingAmountValue,
    progressFraction,
    progressPercent: Math.floor(progressFraction * 100),
  };
}

export async function createEmptySession(
  name: string,
  isMixed = false
): Promise<string> {
  const uid = requireUid();
  const sessionId = safeGenerateId('ses');
  const now = Date.now();
  const session: Session = {
    id: sessionId,
    ownerId: uid,
    name: clamp(name, 200),
    createdAt: now,
    updatedAt: now,
    manifestNumber: '',
    manifestDate: '',
    tenantBranch: '',
    accountant: '',
    expectedOrdersCount: 0,
    totalAmount: '',
    isCompleted: false,
    isMixedSession: isMixed,
  };

  await mutateDriveData(
    (curr) => ({
      ...curr,
      sessions: [session, ...curr.sessions],
    }),
    true
  );
  return sessionId;
}

export async function deleteSessionCascade(sessionId: string): Promise<void> {
  requireUid();
  await mutateDriveData(
    (curr) => ({
      ...curr,
      sessions: curr.sessions.filter((s) => s.id !== sessionId),
      groups: curr.groups.filter((g) => g.sessionId !== sessionId),
      items: curr.items.filter((it) => it.sessionId !== sessionId),
      scans: curr.scans.filter((sc) => sc.sessionId !== sessionId),
    }),
    true
  );
}

export async function saveSingleManifestIntoSession(
  sessionId: string,
  parsed: ManifestParsedResult,
  customSessionName?: string
): Promise<void> {
  const uid = requireUid();
  const now = Date.now();
  const groupId = safeGenerateId('grp');

  const itemsSum = parsed.items.reduce(
    (acc, it) => acc + parseAmountToLong(it.waybillAmount),
    0
  );
  const totalAmount =
    parsed.totalAmount || (itemsSum > 0 ? formatIqd(itemsSum) : '');

  const newGroup: ManifestGroup = {
    id: groupId,
    ownerId: uid,
    sessionId,
    manifestNumber: clamp(parsed.manifestNumber, 100),
    manifestDate: clamp(parsed.date, 64),
    tenantBranch: clamp(parsed.tenantBranch, 200),
    accountant: clamp(parsed.accountant, 120),
    expectedOrdersCount: Math.max(0, parsed.expectedOrdersCount || parsed.items.length),
    totalAmount: clamp(totalAmount, 64),
    colorIndex: 0,
    sortOrder: 0,
    createdAt: now,
  };

  const newItems: ManifestItem[] = [];
  parsed.items.forEach((raw, idx) => {
    const waybill = cleanWaybillCode(raw.waybillNumber);
    if (!waybill) return;
    newItems.push({
      id: safeGenerateId('itm'),
      ownerId: uid,
      sessionId,
      manifestGroupId: groupId,
      manifestNumber: clamp(raw.manifestNumber || parsed.manifestNumber, 100),
      rowIndex: idx + 1,
      waybillNumber: clamp(waybill, 64),
      date: clamp(raw.date || parsed.date, 64),
      seller: clamp(raw.seller, 200),
      receiverPhone: clamp(raw.receiverPhone, 64),
      address: clamp(raw.address, 400),
      waybillAmount: clamp(raw.waybillAmount, 64),
      receivedAmount: clamp(raw.receivedAmount || '0', 64),
      deliveryFee: clamp(raw.deliveryFee || '0', 64),
      statusNote: clamp(raw.statusNote, 300),
      quantity: Math.max(1, raw.quantity || 1),
      isVerified: Boolean(raw.isVerified),
      verifiedAt: raw.verifiedAt ?? null,
      verificationSource: raw.verificationSource ?? null,
      userNote: raw.userNote ? clamp(raw.userNote, 500) : null,
    });
  });

  const finalName = clamp(
    customSessionName ||
      (parsed.manifestNumber
        ? `كشف #${parsed.manifestNumber}`
        : parsed.fileName.replace(/\.pdf$/i, '') || 'جلسة تدقيق'),
    200
  );

  await mutateDriveData(
    (curr) => ({
      ...curr,
      sessions: curr.sessions.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              name: finalName,
              manifestNumber: clamp(parsed.manifestNumber, 200),
              manifestDate: clamp(parsed.date, 64),
              tenantBranch: clamp(parsed.tenantBranch, 200),
              accountant: clamp(parsed.accountant, 120),
              expectedOrdersCount: Math.max(
                0,
                parsed.expectedOrdersCount || newItems.length
              ),
              totalAmount: clamp(totalAmount, 64),
              isMixedSession: false,
              updatedAt: now,
            }
          : s
      ),
      groups: [...curr.groups.filter((g) => g.sessionId !== sessionId), newGroup],
      items: [...curr.items.filter((it) => it.sessionId !== sessionId), ...newItems],
      scans: curr.scans.filter((sc) => sc.sessionId !== sessionId),
    }),
    true
  );
}

export async function saveMixedManifestsIntoSession(
  sessionId: string,
  manifests: ManifestParsedResult[],
  customSessionName?: string
): Promise<void> {
  const uid = requireUid();
  const now = Date.now();

  await mutateDriveData((curr) => {
    const existingSession = curr.sessions.find((s) => s.id === sessionId);
    const existingGroups = curr.groups.filter((g) => g.sessionId === sessionId);
    const existingItems = curr.items.filter((it) => it.sessionId === sessionId);

    const addedGroups: ManifestGroup[] = [];
    const addedItems: ManifestItem[] = [];

    manifests.forEach((parsed, offset) => {
      const sortOrder = existingGroups.length + offset;
      const colorIndex = sortOrder % 6;
      const groupId = safeGenerateId('grp');

      const itemsSum = parsed.items.reduce(
        (acc, it) => acc + parseAmountToLong(it.waybillAmount),
        0
      );
      const totalAmount =
        parsed.totalAmount || (itemsSum > 0 ? formatIqd(itemsSum) : '');

      addedGroups.push({
        id: groupId,
        ownerId: uid,
        sessionId,
        manifestNumber: clamp(parsed.manifestNumber, 100),
        manifestDate: clamp(parsed.date, 64),
        tenantBranch: clamp(parsed.tenantBranch, 200),
        accountant: clamp(parsed.accountant, 120),
        expectedOrdersCount: Math.max(0, parsed.expectedOrdersCount || parsed.items.length),
        totalAmount: clamp(totalAmount, 64),
        colorIndex,
        sortOrder,
        createdAt: now + offset,
      });

      parsed.items.forEach((raw, idx) => {
        const waybill = cleanWaybillCode(raw.waybillNumber);
        if (!waybill) return;
        addedItems.push({
          id: safeGenerateId('itm'),
          ownerId: uid,
          sessionId,
          manifestGroupId: groupId,
          manifestNumber: clamp(raw.manifestNumber || parsed.manifestNumber, 100),
          rowIndex: existingItems.length + addedItems.length + 1,
          waybillNumber: clamp(waybill, 64),
          date: clamp(raw.date || parsed.date, 64),
          seller: clamp(raw.seller, 200),
          receiverPhone: clamp(raw.receiverPhone, 64),
          address: clamp(raw.address, 400),
          waybillAmount: clamp(raw.waybillAmount, 64),
          receivedAmount: clamp(raw.receivedAmount || '0', 64),
          deliveryFee: clamp(raw.deliveryFee || '0', 64),
          statusNote: clamp(raw.statusNote, 300),
          quantity: Math.max(1, raw.quantity || 1),
          isVerified: false,
          verifiedAt: null,
          verificationSource: null,
          userNote: null,
        });
      });
    });

    const allGroups = [...existingGroups, ...addedGroups];
    const allItems = [...existingItems, ...addedItems];
    const allNos = Array.from(
      new Set(allGroups.map((g) => g.manifestNumber).filter(Boolean))
    );
    const allBranches = Array.from(
      new Set(allGroups.map((g) => g.tenantBranch).filter(Boolean))
    );
    const totalAmt = allItems.reduce(
      (acc, it) => acc + parseAmountToLong(it.waybillAmount),
      0
    );

    const finalName = clamp(
      customSessionName ||
        existingSession?.name ||
        (allGroups.length > 1
          ? `فرز مختلط (${allGroups.length} كشوفات)`
          : allNos[0]
            ? `كشف #${allNos[0]}`
            : 'جلسة تدقيق'),
      200
    );

    return {
      ...curr,
      sessions: curr.sessions.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              name: finalName,
              manifestNumber: clamp(allNos.join('، '), 200),
              manifestDate: clamp(manifests[0]?.date || s.manifestDate, 64),
              tenantBranch: clamp(allBranches.join(' / '), 200),
              accountant: clamp(manifests[0]?.accountant || s.accountant, 120),
              expectedOrdersCount: allItems.length,
              totalAmount: clamp(totalAmt > 0 ? formatIqd(totalAmt) : '', 64),
              isMixedSession: allGroups.length > 1,
              updatedAt: now,
            }
          : s
      ),
      groups: [...curr.groups, ...addedGroups],
      items: [...curr.items, ...addedItems],
    };
  }, true);
}

export function findMatchingManifestItem(
  items: ManifestItem[],
  rawCode: string
): ManifestItem | null {
  const cleaned = cleanWaybillCode(rawCode);
  if (!cleaned) return null;

  const exactMatches = items.filter(
    (it) => cleanWaybillCode(it.waybillNumber) === cleaned
  );
  if (exactMatches.length > 0) {
    return exactMatches.find((it) => !it.isVerified) ?? exactMatches[0];
  }

  const key = normalizeWaybillKey(cleaned);
  if (!key) return null;

  const normalizedMatches = items.filter(
    (it) => normalizeWaybillKey(it.waybillNumber) === key
  );
  if (normalizedMatches.length > 0) {
    return normalizedMatches.find((it) => !it.isVerified) ?? normalizedMatches[0];
  }

  return null;
}

export async function verifyCode(params: {
  sessionId: string;
  rawCode: string;
  source: ScanSource;
  method: ScanMethod;
  confidence?: ConfidenceLevel;
  secondaryCodes?: string[];
  note?: string | null;
}): Promise<VerifyResult> {
  const uid = requireUid();
  const {
    sessionId,
    rawCode,
    source,
    method,
    confidence = ConfidenceLevel.CONFIRMED,
    secondaryCodes = [],
    note = null,
  } = params;

  const cleanedCode = cleanWaybillCode(rawCode);
  const now = Date.now();
  const snap = getDriveStoreSnapshot();

  if (!cleanedCode) {
    const rec: ScanRecord = {
      id: safeGenerateId('scn'),
      ownerId: uid,
      sessionId,
      manifestGroupId: '',
      manifestNumber: '',
      code: clamp(rawCode || '—', 128),
      timestamp: now,
      source,
      method,
      confidence: ConfidenceLevel.UNREADABLE,
      status: VerificationStatus.UNREADABLE,
      matchedWaybill: null,
      note: clamp(note || 'رمز غير مقروء', 500),
      secondaryCodes: clamp(secondaryCodes.join(','), 500),
    };
    await mutateDriveData((curr) => ({ ...curr, scans: [rec, ...curr.scans] }));
    return {
      status: VerificationStatus.UNREADABLE,
      message: 'رمز غير مقروء 🔍',
      code: rec.code,
      matchedItem: null,
      matchedGroup: null,
      resentParcel: null,
      scanRecord: rec,
      alreadyVerified: false,
    };
  }

  const sessionItems = snap.items.filter((it) => it.sessionId === sessionId);
  const sessionGroups = snap.groups.filter((g) => g.sessionId === sessionId);
  const resentMap = buildResentMap(snap.resentParcels);
  const resentParcel = findResentMatch(cleanedCode, resentMap);
  const matched = findMatchingManifestItem(sessionItems, cleanedCode);

  if (!matched) {
    const rec: ScanRecord = {
      id: safeGenerateId('scn'),
      ownerId: uid,
      sessionId,
      manifestGroupId: '',
      manifestNumber: '',
      code: clamp(cleanedCode, 128),
      timestamp: now,
      source,
      method,
      confidence,
      status: VerificationStatus.EXTRA,
      matchedWaybill: null,
      note: note ? clamp(note, 500) : null,
      secondaryCodes: clamp(secondaryCodes.join(','), 500),
    };
    await mutateDriveData((curr) => ({ ...curr, scans: [rec, ...curr.scans] }));
    return {
      status: VerificationStatus.EXTRA,
      message:
        sessionGroups.length > 1 ? 'ليس موجود في أي كشف ❌' : 'ليس موجود في القائمة ❌',
      code: cleanedCode,
      matchedItem: null,
      matchedGroup: null,
      resentParcel,
      scanRecord: rec,
      alreadyVerified: false,
    };
  }

  const matchedGroup =
    sessionGroups.find((g) => g.id === matched.manifestGroupId) ?? null;

  if (matched.isVerified) {
    const fallbackRecord: ScanRecord = {
      id: '',
      ownerId: uid,
      sessionId,
      manifestGroupId: matched.manifestGroupId,
      manifestNumber: matched.manifestNumber,
      code: cleanedCode,
      timestamp: matched.verifiedAt || now,
      source,
      method,
      confidence,
      status: VerificationStatus.VERIFIED,
      matchedWaybill: matched.waybillNumber,
      note: note ? clamp(note, 500) : null,
      secondaryCodes: clamp(secondaryCodes.join(','), 500),
    };
    return {
      status: VerificationStatus.VERIFIED,
      message: 'موجود في القائمة ✅',
      code: cleanedCode,
      matchedItem: matched,
      matchedGroup,
      resentParcel,
      scanRecord: fallbackRecord,
      alreadyVerified: true,
    };
  }

  const rec: ScanRecord = {
    id: safeGenerateId('scn'),
    ownerId: uid,
    sessionId,
    manifestGroupId: matched.manifestGroupId,
    manifestNumber: matched.manifestNumber,
    code: clamp(cleanedCode, 128),
    timestamp: now,
    source,
    method,
    confidence,
    status: VerificationStatus.VERIFIED,
    matchedWaybill: clamp(matched.waybillNumber, 64),
    note: note ? clamp(note, 500) : null,
    secondaryCodes: clamp(secondaryCodes.join(','), 500),
  };

  const updatedItem: ManifestItem = {
    ...matched,
    isVerified: true,
    verifiedAt: now,
    verificationSource: source,
  };

  await mutateDriveData((curr) => ({
    ...curr,
    items: curr.items.map((it) => (it.id === matched.id ? updatedItem : it)),
    scans: [rec, ...curr.scans],
  }));

  return {
    status: VerificationStatus.VERIFIED,
    message: 'موجود في القائمة ✅',
    code: cleanedCode,
    matchedItem: updatedItem,
    matchedGroup,
    resentParcel,
    scanRecord: rec,
    alreadyVerified: false,
  };
}

export async function undoLastScan(sessionId: string): Promise<ScanRecord | null> {
  requireUid();
  const snap = getDriveStoreSnapshot();
  const sessionScans = snap.scans
    .filter((s) => s.sessionId === sessionId)
    .sort((a, b) => b.timestamp - a.timestamp);
  const latest = sessionScans[0];
  if (!latest) return null;

  await mutateDriveData(
    (curr) => {
      let nextItems = curr.items;
      if (latest.status === VerificationStatus.VERIFIED && latest.matchedWaybill) {
        const target = curr.items.find(
          (it) =>
            it.sessionId === sessionId &&
            it.manifestGroupId === latest.manifestGroupId &&
            (cleanWaybillCode(it.waybillNumber) ===
              cleanWaybillCode(latest.matchedWaybill || '') ||
              normalizeWaybillKey(it.waybillNumber) ===
                normalizeWaybillKey(latest.matchedWaybill || ''))
        );
        if (target) {
          nextItems = curr.items.map((it) =>
            it.id === target.id
              ? {
                  ...it,
                  isVerified: false,
                  verifiedAt: null,
                  verificationSource: null,
                  userNote: null,
                }
              : it
          );
        }
      }
      return {
        ...curr,
        items: nextItems,
        scans: curr.scans.filter((s) => s.id !== latest.id),
      };
    },
    true
  );

  return latest;
}

export async function toggleManifestItemVerified(
  item: ManifestItem,
  verified: boolean
): Promise<void> {
  requireUid();
  await mutateDriveData((curr) => ({
    ...curr,
    items: curr.items.map((it) =>
      it.id === item.id
        ? {
            ...it,
            isVerified: verified,
            verifiedAt: verified ? Date.now() : null,
            verificationSource: verified ? ScanSource.MANUAL : null,
          }
        : it
    ),
  }));
}

export async function updateManifestItemNote(
  _sessionId: string,
  itemId: string,
  userNote: string | null
): Promise<void> {
  requireUid();
  await mutateDriveData((curr) => ({
    ...curr,
    items: curr.items.map((it) =>
      it.id === itemId
        ? {
            ...it,
            userNote: userNote ? clamp(userNote, 500) : null,
          }
        : it
    ),
  }));
}

export async function findLatestManifestItemByWaybillGlobal(
  rawWaybill: string
): Promise<ManifestItem | null> {
  const key = normalizeWaybillKey(rawWaybill);
  if (!key) return null;
  const snap = getDriveStoreSnapshot();
  const matches = snap.items.filter(
    (it) => normalizeWaybillKey(it.waybillNumber) === key
  );
  if (matches.length === 0) return null;
  matches.sort((a, b) => (b.verifiedAt || 0) - (a.verifiedAt || 0));
  return matches[0];
}

export async function saveResentParcel(
  input: Omit<ResentParcel, 'id' | 'ownerId' | 'resentAt'> & { resentAt?: number }
): Promise<void> {
  const uid = requireUid();
  const cleanCode = cleanWaybillCode(input.waybillNumber);
  if (!cleanCode) return;
  const parcelId = safeWaybillDocId(cleanCode);
  const record: ResentParcel = {
    id: parcelId,
    ownerId: uid,
    waybillNumber: clamp(cleanCode, 64),
    seller: clamp(input.seller, 200),
    receiverPhone: clamp(input.receiverPhone, 64),
    address: clamp(input.address, 400),
    waybillAmount: clamp(input.waybillAmount, 64),
    originManifestNumber: clamp(input.originManifestNumber, 100),
    reasonOrNote: clamp(input.reasonOrNote, 500),
    resentAt: input.resentAt ?? Date.now(),
  };

  await mutateDriveData(
    (curr) => {
      const key = normalizeWaybillKey(cleanCode);
      const filtered = curr.resentParcels.filter(
        (p) => normalizeWaybillKey(p.waybillNumber) !== key && p.id !== parcelId
      );
      return {
        ...curr,
        resentParcels: [record, ...filtered],
      };
    },
    true
  );
}

export async function saveResentParcelsBatch(
  rawCodes: string[],
  commonNote: string
): Promise<{ added: number; updated: number }> {
  const uid = requireUid();
  let added = 0;
  let updated = 0;

  await mutateDriveData(
    (curr) => {
      const existingByKey = new Map<string, ResentParcel>();
      for (const p of curr.resentParcels) {
        existingByKey.set(normalizeWaybillKey(p.waybillNumber), p);
      }

      const nextMap = new Map<string, ResentParcel>(existingByKey);
      const seen = new Set<string>();

      for (const raw of rawCodes) {
        const cleanCode = cleanWaybillCode(raw);
        const key = normalizeWaybillKey(cleanCode);
        if (!key || seen.has(key)) continue;
        seen.add(key);

        const latest = curr.items.find(
          (it) => normalizeWaybillKey(it.waybillNumber) === key
        );
        const existing = existingByKey.get(key);
        const parcelId = existing?.id || safeWaybillDocId(cleanCode);

        nextMap.set(key, {
          id: parcelId,
          ownerId: uid,
          waybillNumber: clamp(existing?.waybillNumber || cleanCode, 64),
          seller: clamp(existing?.seller || latest?.seller || '', 200),
          receiverPhone: clamp(
            existing?.receiverPhone || latest?.receiverPhone || '',
            64
          ),
          address: clamp(existing?.address || latest?.address || '', 400),
          waybillAmount: clamp(
            existing?.waybillAmount || latest?.waybillAmount || '',
            64
          ),
          originManifestNumber: clamp(
            existing?.originManifestNumber || latest?.manifestNumber || '',
            100
          ),
          reasonOrNote: clamp(
            commonNote.trim() || existing?.reasonOrNote || '',
            500
          ),
          resentAt: Date.now(),
        });

        if (existing) updated += 1;
        else added += 1;
      }

      return {
        ...curr,
        resentParcels: Array.from(nextMap.values()),
      };
    },
    true
  );

  return { added, updated };
}

export async function deleteResentByWaybill(waybillNumber: string): Promise<void> {
  requireUid();
  const key = normalizeWaybillKey(waybillNumber);
  await mutateDriveData(
    (curr) => ({
      ...curr,
      resentParcels: curr.resentParcels.filter(
        (p) => normalizeWaybillKey(p.waybillNumber) !== key
      ),
    }),
    true
  );
}

export async function deleteResentById(id: string): Promise<void> {
  requireUid();
  await mutateDriveData(
    (curr) => ({
      ...curr,
      resentParcels: curr.resentParcels.filter((p) => p.id !== id),
    }),
    true
  );
}

export { isItemResent };
