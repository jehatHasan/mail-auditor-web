import { db } from '../local/AppDatabase';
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
  const progressPercent = Math.floor(progressFraction * 100);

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
    progressPercent,
  };
}

export function computeSessionStats(
  session: Session | undefined,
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
  const progressPercent = Math.floor(progressFraction * 100);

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
    progressPercent,
  };
}

export async function createEmptySession(
  name: string,
  isMixed = false
): Promise<number> {
  return db.sessions.add({
    name,
    createdAt: Date.now(),
    manifestNumber: '',
    manifestDate: '',
    tenantBranch: '',
    accountant: '',
    expectedOrdersCount: 0,
    totalAmount: '',
    isCompleted: false,
    isMixedSession: isMixed,
  });
}

export async function deleteSessionCascade(sessionId: number): Promise<void> {
  await db.transaction(
    'rw',
    [db.sessions, db.manifest_groups, db.manifest_items, db.scan_records],
    async () => {
      await db.scan_records.where('sessionId').equals(sessionId).delete();
      await db.manifest_items.where('sessionId').equals(sessionId).delete();
      await db.manifest_groups.where('sessionId').equals(sessionId).delete();
      await db.sessions.delete(sessionId);
    }
  );
}

export async function saveSingleManifestIntoSession(
  sessionId: number,
  parsed: ManifestParsedResult,
  sessionName?: string
): Promise<number> {
  return db.transaction(
    'rw',
    [db.sessions, db.manifest_groups, db.manifest_items],
    async () => {
      const existingGroups = await db.manifest_groups
        .where('sessionId')
        .equals(sessionId)
        .toArray();
      const sortOrder = existingGroups.length;
      const colorIndex = sortOrder % 6;

      const sumAmounts = parsed.items.reduce(
        (acc, it) => acc + parseAmountToLong(it.waybillAmount),
        0
      );
      const totalAmountStr =
        parsed.totalAmount.trim() || (sumAmounts > 0 ? formatIqd(sumAmounts) : '');

      const groupId = await db.manifest_groups.add({
        sessionId,
        manifestNumber: parsed.manifestNumber,
        manifestDate: parsed.date,
        tenantBranch: parsed.tenantBranch,
        accountant: parsed.accountant,
        expectedOrdersCount: parsed.expectedOrdersCount || parsed.items.length,
        totalAmount: totalAmountStr,
        colorIndex,
        sortOrder,
        createdAt: Date.now(),
      });

      const itemsToInsert: ManifestItem[] = parsed.items.map((it, idx) => ({
        ...it,
        sessionId,
        manifestGroupId: groupId,
        manifestNumber: parsed.manifestNumber || it.manifestNumber,
        rowIndex: idx + 1,
        waybillNumber: cleanWaybillCode(it.waybillNumber),
        isVerified: false,
        verifiedAt: null,
        verificationSource: null,
        userNote: null,
      }));

      if (itemsToInsert.length > 0) {
        await db.manifest_items.bulkAdd(itemsToInsert);
      }

      const currentSession = await db.sessions.get(sessionId);
      const isNowMixed = sortOrder > 0 || Boolean(currentSession?.isMixedSession);
      const combinedCount =
        (await db.manifest_items.where('sessionId').equals(sessionId).count());
      const combinedGroups = await db.manifest_groups
        .where('sessionId')
        .equals(sessionId)
        .toArray();
      const combinedTotal = combinedGroups.reduce(
        (acc, g) => acc + parseAmountToLong(g.totalAmount),
        0
      );

      await db.sessions.update(sessionId, {
        name:
          sessionName?.trim() ||
          currentSession?.name ||
          (parsed.manifestNumber
            ? `كشف #${parsed.manifestNumber}`
            : parsed.fileName.replace(/\.pdf$/i, '')),
        manifestNumber: isNowMixed
          ? combinedGroups
              .map((g) => g.manifestNumber)
              .filter(Boolean)
              .join('، ')
          : parsed.manifestNumber,
        manifestDate: parsed.date || currentSession?.manifestDate || '',
        tenantBranch: parsed.tenantBranch || currentSession?.tenantBranch || '',
        accountant: parsed.accountant || currentSession?.accountant || '',
        expectedOrdersCount: combinedCount,
        totalAmount: combinedTotal > 0 ? formatIqd(combinedTotal) : totalAmountStr,
        isMixedSession: isNowMixed,
      });

      return groupId;
    }
  );
}

/**
 * Appends/merges one or more PDF manifests into an existing or new mixed session
 * WITHOUT ever deleting previously verified items or scan_records.
 */
export async function saveMixedManifestsIntoSession(
  sessionId: number,
  manifests: ManifestParsedResult[],
  sessionName?: string
): Promise<void> {
  await db.transaction(
    'rw',
    [db.sessions, db.manifest_groups, db.manifest_items],
    async () => {
      const existingGroups = await db.manifest_groups
        .where('sessionId')
        .equals(sessionId)
        .toArray();
      let sortOrder = existingGroups.length;

      for (const parsed of manifests) {
        const colorIndex = sortOrder % 6;
        const sumAmounts = parsed.items.reduce(
          (acc, it) => acc + parseAmountToLong(it.waybillAmount),
          0
        );
        const totalAmountStr =
          parsed.totalAmount.trim() || (sumAmounts > 0 ? formatIqd(sumAmounts) : '');

        const groupId = await db.manifest_groups.add({
          sessionId,
          manifestNumber: parsed.manifestNumber,
          manifestDate: parsed.date,
          tenantBranch: parsed.tenantBranch,
          accountant: parsed.accountant,
          expectedOrdersCount: parsed.expectedOrdersCount || parsed.items.length,
          totalAmount: totalAmountStr,
          colorIndex,
          sortOrder,
          createdAt: Date.now(),
        });

        const itemsToInsert: ManifestItem[] = parsed.items.map((it, idx) => ({
          ...it,
          sessionId,
          manifestGroupId: groupId,
          manifestNumber: parsed.manifestNumber || it.manifestNumber,
          rowIndex: idx + 1,
          waybillNumber: cleanWaybillCode(it.waybillNumber),
          isVerified: false,
          verifiedAt: null,
          verificationSource: null,
          userNote: null,
        }));

        if (itemsToInsert.length > 0) {
          await db.manifest_items.bulkAdd(itemsToInsert);
        }

        sortOrder += 1;
      }

      const allGroups = await db.manifest_groups
        .where('sessionId')
        .equals(sessionId)
        .sortBy('sortOrder');
      const allItems = await db.manifest_items
        .where('sessionId')
        .equals(sessionId)
        .toArray();
      const totalAmt = allItems.reduce(
        (acc, it) => acc + parseAmountToLong(it.waybillAmount),
        0
      );
      const currentSession = await db.sessions.get(sessionId);
      const manifestNumbers = allGroups
        .map((g) => g.manifestNumber)
        .filter(Boolean)
        .join('، ');
      const branches = Array.from(
        new Set(allGroups.map((g) => g.tenantBranch).filter(Boolean))
      ).join(' / ');

      await db.sessions.update(sessionId, {
        name:
          sessionName?.trim() ||
          currentSession?.name ||
          (allGroups.length > 1
            ? `فرز مختلط (${allGroups.length} كشوفات)`
            : allGroups[0]?.manifestNumber
              ? `كشف #${allGroups[0].manifestNumber}`
              : 'جلسة تدقيق'),
        manifestNumber: manifestNumbers,
        manifestDate: allGroups[0]?.manifestDate || currentSession?.manifestDate || '',
        tenantBranch: branches || currentSession?.tenantBranch || '',
        accountant: allGroups[0]?.accountant || currentSession?.accountant || '',
        expectedOrdersCount: allItems.length,
        totalAmount: totalAmt > 0 ? formatIqd(totalAmt) : '',
        isMixedSession: allGroups.length > 1,
      });
    }
  );
}

/**
 * Exact matching order:
 * 1. Exact cleaned waybill match (preferring unverified items first)
 * 2. Fallback normalized key match (trim leading zeros only, preferring unverified items first)
 */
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
  sessionId: number;
  rawCode: string;
  source: ScanSource;
  method: ScanMethod;
  confidence?: ConfidenceLevel;
  imageUri?: string | null;
  secondaryCodes?: string[];
  note?: string | null;
}): Promise<VerifyResult> {
  const {
    sessionId,
    rawCode,
    source,
    method,
    confidence = ConfidenceLevel.CONFIRMED,
    imageUri = null,
    secondaryCodes = [],
    note = null,
  } = params;

  const cleanedCode = cleanWaybillCode(rawCode);
  const now = Date.now();
  const safeImageUri = source === ScanSource.HARDWARE_SCANNER ? null : imageUri;

  if (!cleanedCode) {
    const rec: ScanRecord = {
      sessionId,
      manifestGroupId: 0,
      manifestNumber: '',
      code: rawCode || '—',
      timestamp: now,
      source,
      method,
      confidence: ConfidenceLevel.UNREADABLE,
      status: VerificationStatus.UNREADABLE,
      matchedWaybill: null,
      imageUri: safeImageUri,
      note: note || 'رمز غير مقروء',
      secondaryCodes: secondaryCodes.join(','),
    };
    const id = await db.scan_records.add(rec);
    return {
      status: VerificationStatus.UNREADABLE,
      message: 'رمز غير مقروء 🔍',
      code: rawCode || '—',
      matchedItem: null,
      matchedGroup: null,
      resentParcel: null,
      scanRecord: { ...rec, id },
      alreadyVerified: false,
    };
  }

  const [items, groups, resentList] = await Promise.all([
    db.manifest_items.where('sessionId').equals(sessionId).toArray(),
    db.manifest_groups.where('sessionId').equals(sessionId).toArray(),
    db.resent_parcels.toArray(),
  ]);

  const resentMap = buildResentMap(resentList);
  const resentParcel = findResentMatch(cleanedCode, resentMap);
  const matched = findMatchingManifestItem(items, cleanedCode);

  if (!matched) {
    const rec: ScanRecord = {
      sessionId,
      manifestGroupId: 0,
      manifestNumber: '',
      code: cleanedCode,
      timestamp: now,
      source,
      method,
      confidence,
      status: VerificationStatus.EXTRA,
      matchedWaybill: null,
      imageUri: safeImageUri,
      note,
      secondaryCodes: secondaryCodes.join(','),
    };
    const id = await db.scan_records.add(rec);
    return {
      status: VerificationStatus.EXTRA,
      message:
        groups.length > 1 ? 'ليس موجود في أي كشف ❌' : 'ليس موجود في القائمة ❌',
      code: cleanedCode,
      matchedItem: null,
      matchedGroup: null,
      resentParcel,
      scanRecord: { ...rec, id },
      alreadyVerified: false,
    };
  }

  const matchedGroup =
    groups.find((g) => g.id === matched.manifestGroupId) ?? null;

  // Already verified: return VERIFIED WITHOUT creating a duplicate scan record
  if (matched.isVerified) {
    const existingScans = await db.scan_records
      .where('sessionId')
      .equals(sessionId)
      .toArray();
    const prevScan = existingScans
      .filter(
        (s) =>
          s.status === VerificationStatus.VERIFIED &&
          (cleanWaybillCode(s.matchedWaybill || '') === cleanWaybillCode(matched.waybillNumber) ||
            normalizeWaybillKey(s.code) === normalizeWaybillKey(cleanedCode))
      )
      .sort((a, b) => b.timestamp - a.timestamp)[0];

    if (safeImageUri && prevScan?.id && !prevScan.imageUri) {
      await db.scan_records.update(prevScan.id, { imageUri: safeImageUri });
      prevScan.imageUri = safeImageUri;
    }

    const fallbackRecord: ScanRecord = prevScan ?? {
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
      imageUri: safeImageUri,
      note,
      secondaryCodes: secondaryCodes.join(','),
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

  // First time verifying this item
  if (matched.id !== undefined) {
    await db.manifest_items.update(matched.id, {
      isVerified: true,
      verifiedAt: now,
      verificationSource: source,
    });
  }
  const updatedItem: ManifestItem = {
    ...matched,
    isVerified: true,
    verifiedAt: now,
    verificationSource: source,
  };

  const rec: ScanRecord = {
    sessionId,
    manifestGroupId: matched.manifestGroupId,
    manifestNumber: matched.manifestNumber,
    code: cleanedCode,
    timestamp: now,
    source,
    method,
    confidence,
    status: VerificationStatus.VERIFIED,
    matchedWaybill: matched.waybillNumber,
    imageUri: safeImageUri,
    note,
    secondaryCodes: secondaryCodes.join(','),
  };
  const recId = await db.scan_records.add(rec);

  return {
    status: VerificationStatus.VERIFIED,
    message: 'موجود في القائمة ✅',
    code: cleanedCode,
    matchedItem: updatedItem,
    matchedGroup,
    resentParcel,
    scanRecord: { ...rec, id: recId },
    alreadyVerified: false,
  };
}

export async function undoLastScan(sessionId: number): Promise<ScanRecord | null> {
  const scans = await db.scan_records
    .where('sessionId')
    .equals(sessionId)
    .sortBy('timestamp');
  if (scans.length === 0) return null;

  const latest = scans[scans.length - 1];

  await db.transaction('rw', [db.manifest_items, db.scan_records], async () => {
    if (latest.status === VerificationStatus.VERIFIED && latest.matchedWaybill) {
      const candidates = await db.manifest_items
        .where('sessionId')
        .equals(sessionId)
        .toArray();
      const target = candidates.find(
        (it) =>
          it.manifestGroupId === latest.manifestGroupId &&
          (cleanWaybillCode(it.waybillNumber) === cleanWaybillCode(latest.matchedWaybill || '') ||
            normalizeWaybillKey(it.waybillNumber) ===
              normalizeWaybillKey(latest.matchedWaybill || ''))
      );
      if (target?.id !== undefined) {
        await db.manifest_items.update(target.id, {
          isVerified: false,
          verifiedAt: null,
          verificationSource: null,
          userNote: null,
        });
      }
    }
    if (latest.id !== undefined) {
      await db.scan_records.delete(latest.id);
    }
  });

  return latest;
}

export async function toggleManifestItemVerified(
  item: ManifestItem,
  verified: boolean
): Promise<void> {
  if (item.id === undefined) return;
  await db.manifest_items.update(item.id, {
    isVerified: verified,
    verifiedAt: verified ? Date.now() : null,
    verificationSource: verified ? ScanSource.MANUAL : null,
  });
}

export async function updateManifestItemNote(
  itemId: number,
  userNote: string | null
): Promise<void> {
  await db.manifest_items.update(itemId, { userNote });
}

export async function findLatestManifestItemByWaybillGlobal(
  rawWaybill: string
): Promise<ManifestItem | null> {
  const key = normalizeWaybillKey(rawWaybill);
  if (!key) return null;
  const all = await db.manifest_items.toArray();
  const matches = all.filter((it) => normalizeWaybillKey(it.waybillNumber) === key);
  if (matches.length === 0) return null;
  matches.sort((a, b) => (b.id || 0) - (a.id || 0));
  return matches[0];
}

export async function getLinkedManifestNumbersByWaybill(): Promise<Map<string, string[]>> {
  const items = await db.manifest_items.toArray();
  const map = new Map<string, Set<string>>();
  for (const it of items) {
    const key = normalizeWaybillKey(it.waybillNumber);
    if (!key) continue;
    if (!it.manifestNumber) continue;
    let set = map.get(key);
    if (!set) {
      set = new Set<string>();
      map.set(key, set);
    }
    set.add(it.manifestNumber);
  }
  const result = new Map<string, string[]>();
  map.forEach((set, key) => result.set(key, Array.from(set)));
  return result;
}

export async function saveResentParcel(
  input: Omit<ResentParcel, 'id' | 'resentAt'> & { resentAt?: number }
): Promise<void> {
  const cleanCode = cleanWaybillCode(input.waybillNumber);
  if (!cleanCode) return;
  const key = normalizeWaybillKey(cleanCode);
  const allExisting = await db.resent_parcels.toArray();
  const existing = allExisting.find((p) => normalizeWaybillKey(p.waybillNumber) === key);

  const payload: Omit<ResentParcel, 'id'> = {
    waybillNumber: existing ? existing.waybillNumber : cleanCode,
    seller: input.seller.trim(),
    receiverPhone: input.receiverPhone.trim(),
    address: input.address.trim(),
    waybillAmount: input.waybillAmount.trim(),
    originManifestNumber: input.originManifestNumber.trim(),
    reasonOrNote: input.reasonOrNote.trim(),
    resentAt: input.resentAt ?? Date.now(),
  };

  if (existing?.id !== undefined) {
    await db.resent_parcels.update(existing.id, payload);
  } else {
    await db.resent_parcels.add(payload);
  }
}

export async function saveResentParcelsBatch(
  rawCodes: string[],
  commonNote: string
): Promise<{ added: number; updated: number }> {
  let added = 0;
  let updated = 0;
  const [allItems, allExisting] = await Promise.all([
    db.manifest_items.toArray(),
    db.resent_parcels.toArray(),
  ]);

  const seen = new Set<string>();
  const existingByKey = new Map<string, ResentParcel>();
  for (const ex of allExisting) {
    existingByKey.set(normalizeWaybillKey(ex.waybillNumber), ex);
  }

  for (const raw of rawCodes) {
    const cleanCode = cleanWaybillCode(raw);
    const key = normalizeWaybillKey(cleanCode);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const matchingItems = allItems
      .filter((it) => normalizeWaybillKey(it.waybillNumber) === key)
      .sort((a, b) => (b.id || 0) - (a.id || 0));
    const latest = matchingItems[0];

    const existing = existingByKey.get(key);
    if (existing?.id !== undefined) {
      await db.resent_parcels.update(existing.id, {
        seller: existing.seller || latest?.seller || '',
        receiverPhone: existing.receiverPhone || latest?.receiverPhone || '',
        address: existing.address || latest?.address || '',
        waybillAmount: existing.waybillAmount || latest?.waybillAmount || '',
        originManifestNumber: existing.originManifestNumber || latest?.manifestNumber || '',
        reasonOrNote: commonNote.trim() || existing.reasonOrNote,
        resentAt: Date.now(),
      });
      updated += 1;
    } else {
      const created: Omit<ResentParcel, 'id'> = {
        waybillNumber: cleanCode,
        seller: latest?.seller || '',
        receiverPhone: latest?.receiverPhone || '',
        address: latest?.address || '',
        waybillAmount: latest?.waybillAmount || '',
        originManifestNumber: latest?.manifestNumber || '',
        reasonOrNote: commonNote.trim(),
        resentAt: Date.now(),
      };
      const id = await db.resent_parcels.add(created);
      existingByKey.set(key, { ...created, id });
      added += 1;
    }
  }

  return { added, updated };
}

export async function deleteResentByWaybill(waybillNumber: string): Promise<void> {
  const key = normalizeWaybillKey(waybillNumber);
  if (!key) return;
  const all = await db.resent_parcels.toArray();
  const targets = all.filter((p) => normalizeWaybillKey(p.waybillNumber) === key);
  for (const t of targets) {
    if (t.id !== undefined) {
      await db.resent_parcels.delete(t.id);
    }
  }
}

export async function deleteResentById(id: number): Promise<void> {
  await db.resent_parcels.delete(id);
}

export { isItemResent };
