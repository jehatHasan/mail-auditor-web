import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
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
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  safeGenerateId,
  safeWaybillDocId,
  toMillis,
} from '../../lib/firebase';

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('يجب تسجيل الدخول بحساب جوجل أولاً.');
  return uid;
}

function clamp(val: string | undefined | null, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function sessionsCol(uid: string) {
  return collection(db, 'users', uid, 'sessions');
}
function sessionDoc(uid: string, sessionId: string) {
  return doc(db, 'users', uid, 'sessions', sessionId);
}
function groupsCol(uid: string, sessionId: string) {
  return collection(db, 'users', uid, 'sessions', sessionId, 'groups');
}
function itemsCol(uid: string, sessionId: string) {
  return collection(db, 'users', uid, 'sessions', sessionId, 'items');
}
function scansCol(uid: string, sessionId: string) {
  return collection(db, 'users', uid, 'sessions', sessionId, 'scans');
}
function resentCol(uid: string) {
  return collection(db, 'users', uid, 'resentParcels');
}

export function mapSession(id: string, d: Record<string, unknown>): Session {
  return {
    id,
    ownerId: String(d.ownerId ?? ''),
    name: String(d.name ?? ''),
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
    manifestNumber: String(d.manifestNumber ?? ''),
    manifestDate: String(d.manifestDate ?? ''),
    tenantBranch: String(d.tenantBranch ?? ''),
    accountant: String(d.accountant ?? ''),
    expectedOrdersCount: Number(d.expectedOrdersCount ?? 0),
    totalAmount: String(d.totalAmount ?? ''),
    isCompleted: Boolean(d.isCompleted),
    isMixedSession: Boolean(d.isMixedSession),
  };
}

export function mapGroup(id: string, d: Record<string, unknown>): ManifestGroup {
  return {
    id,
    ownerId: String(d.ownerId ?? ''),
    sessionId: String(d.sessionId ?? ''),
    manifestNumber: String(d.manifestNumber ?? ''),
    manifestDate: String(d.manifestDate ?? ''),
    tenantBranch: String(d.tenantBranch ?? ''),
    accountant: String(d.accountant ?? ''),
    expectedOrdersCount: Number(d.expectedOrdersCount ?? 0),
    totalAmount: String(d.totalAmount ?? ''),
    colorIndex: Number(d.colorIndex ?? 0),
    sortOrder: Number(d.sortOrder ?? 0),
    createdAt: toMillis(d.createdAt),
  };
}

export function mapItem(id: string, d: Record<string, unknown>): ManifestItem {
  return {
    id,
    ownerId: String(d.ownerId ?? ''),
    sessionId: String(d.sessionId ?? ''),
    manifestGroupId: String(d.manifestGroupId ?? ''),
    manifestNumber: String(d.manifestNumber ?? ''),
    rowIndex: Number(d.rowIndex ?? 0),
    waybillNumber: String(d.waybillNumber ?? ''),
    date: String(d.date ?? ''),
    seller: String(d.seller ?? ''),
    receiverPhone: String(d.receiverPhone ?? ''),
    address: String(d.address ?? ''),
    waybillAmount: String(d.waybillAmount ?? ''),
    receivedAmount: String(d.receivedAmount ?? '0'),
    deliveryFee: String(d.deliveryFee ?? '0'),
    statusNote: String(d.statusNote ?? ''),
    quantity: Math.max(1, Number(d.quantity ?? 1)),
    isVerified: Boolean(d.isVerified),
    verifiedAt: typeof d.verifiedAt === 'number' ? d.verifiedAt : null,
    verificationSource: typeof d.verificationSource === 'string' ? d.verificationSource : null,
    userNote: typeof d.userNote === 'string' ? d.userNote : null,
  };
}

export function mapScan(id: string, d: Record<string, unknown>): ScanRecord {
  return {
    id,
    ownerId: String(d.ownerId ?? ''),
    sessionId: String(d.sessionId ?? ''),
    manifestGroupId: String(d.manifestGroupId ?? ''),
    manifestNumber: String(d.manifestNumber ?? ''),
    code: String(d.code ?? ''),
    timestamp: Number(d.timestamp ?? toMillis(d.createdAt)),
    source: String(d.source ?? ScanSource.CAMERA),
    method: String(d.method ?? ScanMethod.QR),
    confidence: String(d.confidence ?? ConfidenceLevel.CONFIRMED),
    status: String(d.status ?? VerificationStatus.VERIFIED),
    matchedWaybill: typeof d.matchedWaybill === 'string' ? d.matchedWaybill : null,
    note: typeof d.note === 'string' ? d.note : null,
    secondaryCodes: String(d.secondaryCodes ?? ''),
  };
}

export function mapResent(id: string, d: Record<string, unknown>): ResentParcel {
  return {
    id,
    ownerId: String(d.ownerId ?? ''),
    waybillNumber: String(d.waybillNumber ?? ''),
    seller: String(d.seller ?? ''),
    receiverPhone: String(d.receiverPhone ?? ''),
    address: String(d.address ?? ''),
    waybillAmount: String(d.waybillAmount ?? ''),
    originManifestNumber: String(d.originManifestNumber ?? ''),
    reasonOrNote: String(d.reasonOrNote ?? ''),
    resentAt: Number(d.resentAt ?? toMillis(d.updatedAt)),
  };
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
  const path = `users/${uid}/sessions/${sessionId}`;
  try {
    await setDoc(sessionDoc(uid, sessionId), {
      ownerId: uid,
      name: clamp(name, 200),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      manifestNumber: '',
      manifestDate: '',
      tenantBranch: '',
      accountant: '',
      expectedOrdersCount: 0,
      totalAmount: '',
      isCompleted: false,
      isMixedSession: isMixed,
    });
    return sessionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSessionCascade(sessionId: string): Promise<void> {
  const uid = requireUid();
  const basePath = `users/${uid}/sessions/${sessionId}`;
  try {
    const [gSnap, iSnap, sSnap] = await Promise.all([
      getDocs(query(groupsCol(uid, sessionId), where('ownerId', '==', uid), limit(100))),
      getDocs(query(itemsCol(uid, sessionId), where('ownerId', '==', uid), limit(1000))),
      getDocs(query(scansCol(uid, sessionId), where('ownerId', '==', uid), limit(1000))),
    ]);

    const refs = [
      ...gSnap.docs.map((d) => d.ref),
      ...iSnap.docs.map((d) => d.ref),
      ...sSnap.docs.map((d) => d.ref),
      sessionDoc(uid, sessionId),
    ];

    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      for (const r of refs.slice(i, i + 400)) {
        batch.delete(r);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, basePath);
  }
}

async function commitOperationsInChunks(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>
): Promise<void> {
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 400)) {
      op(batch);
    }
    await batch.commit();
  }
}

export async function saveSingleManifestIntoSession(
  sessionId: string,
  parsed: ManifestParsedResult,
  sessionName?: string
): Promise<string> {
  const uid = requireUid();
  const path = `users/${uid}/sessions/${sessionId}`;
  try {
    const [sSnap, gSnap] = await Promise.all([
      getDoc(sessionDoc(uid, sessionId)),
      getDocs(query(groupsCol(uid, sessionId), where('ownerId', '==', uid), limit(100))),
    ]);
    const existingGroups = gSnap.docs.map((d) => mapGroup(d.id, d.data()));
    const sortOrder = existingGroups.length;
    const colorIndex = sortOrder % 6;
    const groupId = safeGenerateId('grp');

    const sumAmounts = parsed.items.reduce(
      (acc, it) => acc + parseAmountToLong(it.waybillAmount),
      0
    );
    const totalAmountStr = clamp(
      parsed.totalAmount.trim() || (sumAmounts > 0 ? formatIqd(sumAmounts) : ''),
      64
    );

    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    ops.push((batch) =>
      batch.set(doc(groupsCol(uid, sessionId), groupId), {
        ownerId: uid,
        sessionId,
        manifestNumber: clamp(parsed.manifestNumber, 100),
        manifestDate: clamp(parsed.date, 64),
        tenantBranch: clamp(parsed.tenantBranch, 200),
        accountant: clamp(parsed.accountant, 120),
        expectedOrdersCount: parsed.expectedOrdersCount || parsed.items.length,
        totalAmount: totalAmountStr,
        colorIndex,
        sortOrder,
        createdAt: serverTimestamp(),
      })
    );

    parsed.items.forEach((it, idx) => {
      const wb = cleanWaybillCode(it.waybillNumber);
      if (!wb) return;
      const itemId = safeGenerateId('itm');
      ops.push((batch) =>
        batch.set(doc(itemsCol(uid, sessionId), itemId), {
          ownerId: uid,
          sessionId,
          manifestGroupId: groupId,
          manifestNumber: clamp(parsed.manifestNumber || it.manifestNumber, 100),
          rowIndex: idx + 1,
          waybillNumber: clamp(wb, 64),
          date: clamp(it.date, 64),
          seller: clamp(it.seller, 200),
          receiverPhone: clamp(it.receiverPhone, 64),
          address: clamp(it.address, 400),
          waybillAmount: clamp(it.waybillAmount, 64),
          receivedAmount: clamp(it.receivedAmount || '0', 64),
          deliveryFee: clamp(it.deliveryFee || '0', 64),
          statusNote: clamp(it.statusNote, 300),
          quantity: Math.max(1, it.quantity || 1),
          isVerified: false,
          verifiedAt: null,
          verificationSource: null,
          userNote: null,
        })
      );
    });

    const isNowMixed = sortOrder > 0 || Boolean(sSnap.data()?.isMixedSession);
    const allManifestNos = [
      ...existingGroups.map((g) => g.manifestNumber).filter(Boolean),
      ...(parsed.manifestNumber ? [parsed.manifestNumber] : []),
    ];
    const combinedTotal =
      existingGroups.reduce((a, g) => a + parseAmountToLong(g.totalAmount), 0) +
      parseAmountToLong(totalAmountStr);
    const combinedCount =
      existingGroups.reduce((a, g) => a + g.expectedOrdersCount, 0) + parsed.items.length;

    const finalName = clamp(
      sessionName?.trim() ||
        String(sSnap.data()?.name ?? '') ||
        (parsed.manifestNumber
          ? `كشف #${parsed.manifestNumber}`
          : parsed.fileName.replace(/\.pdf$/i, '')),
      200
    );

    ops.push((batch) =>
      batch.update(sessionDoc(uid, sessionId), {
        name: finalName,
        manifestNumber: clamp(
          isNowMixed ? allManifestNos.join('، ') : parsed.manifestNumber,
          200
        ),
        manifestDate: clamp(parsed.date || String(sSnap.data()?.manifestDate ?? ''), 64),
        tenantBranch: clamp(parsed.tenantBranch || String(sSnap.data()?.tenantBranch ?? ''), 200),
        accountant: clamp(parsed.accountant || String(sSnap.data()?.accountant ?? ''), 120),
        expectedOrdersCount: combinedCount,
        totalAmount: clamp(combinedTotal > 0 ? formatIqd(combinedTotal) : totalAmountStr, 64),
        isMixedSession: isNowMixed,
        updatedAt: serverTimestamp(),
      })
    );

    await commitOperationsInChunks(ops);
    return groupId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveMixedManifestsIntoSession(
  sessionId: string,
  manifests: ManifestParsedResult[],
  sessionName?: string
): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/sessions/${sessionId}`;
  try {
    const [sSnap, gSnap] = await Promise.all([
      getDoc(sessionDoc(uid, sessionId)),
      getDocs(query(groupsCol(uid, sessionId), where('ownerId', '==', uid), limit(100))),
    ]);
    const existingGroups = gSnap.docs.map((d) => mapGroup(d.id, d.data()));
    let sortOrder = existingGroups.length;
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    const newManifestNos: string[] = [];
    const newBranches: string[] = [];
    let addedCount = 0;
    let addedTotal = 0;

    for (const parsed of manifests) {
      const colorIndex = sortOrder % 6;
      const groupId = safeGenerateId('grp');
      const sumAmounts = parsed.items.reduce(
        (acc, it) => acc + parseAmountToLong(it.waybillAmount),
        0
      );
      const totalAmountStr = clamp(
        parsed.totalAmount.trim() || (sumAmounts > 0 ? formatIqd(sumAmounts) : ''),
        64
      );
      addedTotal += parseAmountToLong(totalAmountStr);
      addedCount += parsed.items.length;
      if (parsed.manifestNumber) newManifestNos.push(parsed.manifestNumber);
      if (parsed.tenantBranch) newBranches.push(parsed.tenantBranch);

      ops.push((batch) =>
        batch.set(doc(groupsCol(uid, sessionId), groupId), {
          ownerId: uid,
          sessionId,
          manifestNumber: clamp(parsed.manifestNumber, 100),
          manifestDate: clamp(parsed.date, 64),
          tenantBranch: clamp(parsed.tenantBranch, 200),
          accountant: clamp(parsed.accountant, 120),
          expectedOrdersCount: parsed.expectedOrdersCount || parsed.items.length,
          totalAmount: totalAmountStr,
          colorIndex,
          sortOrder,
          createdAt: serverTimestamp(),
        })
      );

      parsed.items.forEach((it, idx) => {
        const wb = cleanWaybillCode(it.waybillNumber);
        if (!wb) return;
        const itemId = safeGenerateId('itm');
        ops.push((batch) =>
          batch.set(doc(itemsCol(uid, sessionId), itemId), {
            ownerId: uid,
            sessionId,
            manifestGroupId: groupId,
            manifestNumber: clamp(parsed.manifestNumber || it.manifestNumber, 100),
            rowIndex: idx + 1,
            waybillNumber: clamp(wb, 64),
            date: clamp(it.date, 64),
            seller: clamp(it.seller, 200),
            receiverPhone: clamp(it.receiverPhone, 64),
            address: clamp(it.address, 400),
            waybillAmount: clamp(it.waybillAmount, 64),
            receivedAmount: clamp(it.receivedAmount || '0', 64),
            deliveryFee: clamp(it.deliveryFee || '0', 64),
            statusNote: clamp(it.statusNote, 300),
            quantity: Math.max(1, it.quantity || 1),
            isVerified: false,
            verifiedAt: null,
            verificationSource: null,
            userNote: null,
          })
        );
      });

      sortOrder += 1;
    }

    const totalGroupsCount = sortOrder;
    const allNos = [
      ...existingGroups.map((g) => g.manifestNumber).filter(Boolean),
      ...newManifestNos,
    ];
    const allBranches = Array.from(
      new Set([...existingGroups.map((g) => g.tenantBranch).filter(Boolean), ...newBranches])
    );
    const totalCount =
      existingGroups.reduce((a, g) => a + g.expectedOrdersCount, 0) + addedCount;
    const totalAmt =
      existingGroups.reduce((a, g) => a + parseAmountToLong(g.totalAmount), 0) + addedTotal;

    const currentName = String(sSnap.data()?.name ?? '');
    const finalName = clamp(
      sessionName?.trim() ||
        currentName ||
        (totalGroupsCount > 1
          ? `فرز مختلط (${totalGroupsCount} كشوفات)`
          : allNos[0]
            ? `كشف #${allNos[0]}`
            : 'جلسة تدقيق'),
      200
    );

    ops.push((batch) =>
      batch.update(sessionDoc(uid, sessionId), {
        name: finalName,
        manifestNumber: clamp(allNos.join('، '), 200),
        manifestDate: clamp(
          manifests[0]?.date || String(sSnap.data()?.manifestDate ?? ''),
          64
        ),
        tenantBranch: clamp(allBranches.join(' / '), 200),
        accountant: clamp(
          manifests[0]?.accountant || String(sSnap.data()?.accountant ?? ''),
          120
        ),
        expectedOrdersCount: totalCount,
        totalAmount: clamp(totalAmt > 0 ? formatIqd(totalAmt) : '', 64),
        isMixedSession: totalGroupsCount > 1,
        updatedAt: serverTimestamp(),
      })
    );

    await commitOperationsInChunks(ops);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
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
  const basePath = `users/${uid}/sessions/${sessionId}`;

  try {
    if (!cleanedCode) {
      const scanId = safeGenerateId('scn');
      const rec: ScanRecord = {
        id: scanId,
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
      await setDoc(doc(scansCol(uid, sessionId), scanId), {
        ...rec,
        createdAt: serverTimestamp(),
      });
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

    const [itemsSnap, groupsSnap, resentSnap] = await Promise.all([
      getDocs(query(itemsCol(uid, sessionId), where('ownerId', '==', uid), limit(1000))),
      getDocs(query(groupsCol(uid, sessionId), where('ownerId', '==', uid), limit(100))),
      getDocs(query(resentCol(uid), where('ownerId', '==', uid), limit(1000))),
    ]);

    const items = itemsSnap.docs.map((d) => mapItem(d.id, d.data()));
    const groups = groupsSnap.docs.map((d) => mapGroup(d.id, d.data()));
    const resentList = resentSnap.docs.map((d) => mapResent(d.id, d.data()));

    const resentMap = buildResentMap(resentList);
    const resentParcel = findResentMatch(cleanedCode, resentMap);
    const matched = findMatchingManifestItem(items, cleanedCode);

    if (!matched) {
      const scanId = safeGenerateId('scn');
      const rec: ScanRecord = {
        id: scanId,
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
      await setDoc(doc(scansCol(uid, sessionId), scanId), {
        ...rec,
        createdAt: serverTimestamp(),
      });
      return {
        status: VerificationStatus.EXTRA,
        message:
          groups.length > 1 ? 'ليس موجود في أي كشف ❌' : 'ليس موجود في القائمة ❌',
        code: cleanedCode,
        matchedItem: null,
        matchedGroup: null,
        resentParcel,
        scanRecord: rec,
        alreadyVerified: false,
      };
    }

    const matchedGroup =
      groups.find((g) => g.id === matched.manifestGroupId) ?? null;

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

    const scanId = safeGenerateId('scn');
    const rec: ScanRecord = {
      id: scanId,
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

    const batch = writeBatch(db);
    batch.update(doc(itemsCol(uid, sessionId), matched.id), {
      isVerified: true,
      verifiedAt: now,
      verificationSource: source,
    });
    batch.set(doc(scansCol(uid, sessionId), scanId), {
      ...rec,
      createdAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      status: VerificationStatus.VERIFIED,
      message: 'موجود في القائمة ✅',
      code: cleanedCode,
      matchedItem: {
        ...matched,
        isVerified: true,
        verifiedAt: now,
        verificationSource: source,
      },
      matchedGroup,
      resentParcel,
      scanRecord: rec,
      alreadyVerified: false,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, basePath);
  }
}

export async function undoLastScan(sessionId: string): Promise<ScanRecord | null> {
  const uid = requireUid();
  const path = `users/${uid}/sessions/${sessionId}/scans`;
  try {
    const snap = await getDocs(
      query(
        scansCol(uid, sessionId),
        where('ownerId', '==', uid),
        orderBy('timestamp', 'desc'),
        limit(1)
      )
    );
    if (snap.empty) return null;
    const latestDoc = snap.docs[0];
    const latest = mapScan(latestDoc.id, latestDoc.data());

    const batch = writeBatch(db);
    if (latest.status === VerificationStatus.VERIFIED && latest.matchedWaybill) {
      const iSnap = await getDocs(
        query(itemsCol(uid, sessionId), where('ownerId', '==', uid), limit(1000))
      );
      const target = iSnap.docs
        .map((d) => mapItem(d.id, d.data()))
        .find(
          (it) =>
            it.manifestGroupId === latest.manifestGroupId &&
            (cleanWaybillCode(it.waybillNumber) === cleanWaybillCode(latest.matchedWaybill || '') ||
              normalizeWaybillKey(it.waybillNumber) ===
                normalizeWaybillKey(latest.matchedWaybill || ''))
        );
      if (target) {
        batch.update(doc(itemsCol(uid, sessionId), target.id), {
          isVerified: false,
          verifiedAt: null,
          verificationSource: null,
          userNote: null,
        });
      }
    }
    batch.delete(latestDoc.ref);
    await batch.commit();
    return latest;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function toggleManifestItemVerified(
  item: ManifestItem,
  verified: boolean
): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/sessions/${item.sessionId}/items/${item.id}`;
  try {
    await updateDoc(doc(itemsCol(uid, item.sessionId), item.id), {
      isVerified: verified,
      verifiedAt: verified ? Date.now() : null,
      verificationSource: verified ? ScanSource.MANUAL : null,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateManifestItemNote(
  sessionId: string,
  itemId: string,
  userNote: string | null
): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/sessions/${sessionId}/items/${itemId}`;
  try {
    await updateDoc(doc(itemsCol(uid, sessionId), itemId), {
      userNote: userNote ? clamp(userNote, 500) : null,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function findLatestManifestItemByWaybillGlobal(
  rawWaybill: string
): Promise<ManifestItem | null> {
  const uid = requireUid();
  const key = normalizeWaybillKey(rawWaybill);
  if (!key) return null;
  try {
    const sSnap = await getDocs(query(sessionsCol(uid), where('ownerId', '==', uid), limit(100)));
    const matches: ManifestItem[] = [];
    for (const sDoc of sSnap.docs) {
      const iSnap = await getDocs(
        query(itemsCol(uid, sDoc.id), where('ownerId', '==', uid), limit(1000))
      );
      for (const d of iSnap.docs) {
        const it = mapItem(d.id, d.data());
        if (normalizeWaybillKey(it.waybillNumber) === key) {
          matches.push(it);
        }
      }
    }
    if (matches.length === 0) return null;
    matches.sort((a, b) => (b.verifiedAt || 0) - (a.verifiedAt || 0));
    return matches[0];
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/sessions`);
  }
}

export async function saveResentParcel(
  input: Omit<ResentParcel, 'id' | 'ownerId' | 'resentAt'> & { resentAt?: number }
): Promise<void> {
  const uid = requireUid();
  const cleanCode = cleanWaybillCode(input.waybillNumber);
  if (!cleanCode) return;
  const parcelId = safeWaybillDocId(cleanCode);
  const path = `users/${uid}/resentParcels/${parcelId}`;
  try {
    await setDoc(doc(resentCol(uid), parcelId), {
      ownerId: uid,
      waybillNumber: clamp(cleanCode, 64),
      seller: clamp(input.seller, 200),
      receiverPhone: clamp(input.receiverPhone, 64),
      address: clamp(input.address, 400),
      waybillAmount: clamp(input.waybillAmount, 64),
      originManifestNumber: clamp(input.originManifestNumber, 100),
      reasonOrNote: clamp(input.reasonOrNote, 500),
      resentAt: input.resentAt ?? Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveResentParcelsBatch(
  rawCodes: string[],
  commonNote: string
): Promise<{ added: number; updated: number }> {
  const uid = requireUid();
  const path = `users/${uid}/resentParcels`;
  try {
    const [sSnap, existingSnap] = await Promise.all([
      getDocs(query(sessionsCol(uid), where('ownerId', '==', uid), limit(100))),
      getDocs(query(resentCol(uid), where('ownerId', '==', uid), limit(1000))),
    ]);

    const allItems: ManifestItem[] = [];
    for (const sDoc of sSnap.docs) {
      const iSnap = await getDocs(
        query(itemsCol(uid, sDoc.id), where('ownerId', '==', uid), limit(1000))
      );
      iSnap.docs.forEach((d) => allItems.push(mapItem(d.id, d.data())));
    }

    const existingByKey = new Map<string, ResentParcel>();
    existingSnap.docs.forEach((d) => {
      const p = mapResent(d.id, d.data());
      existingByKey.set(normalizeWaybillKey(p.waybillNumber), p);
    });

    const seen = new Set<string>();
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    let added = 0;
    let updated = 0;

    for (const raw of rawCodes) {
      const cleanCode = cleanWaybillCode(raw);
      const key = normalizeWaybillKey(cleanCode);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const latest = allItems.find((it) => normalizeWaybillKey(it.waybillNumber) === key);
      const existing = existingByKey.get(key);
      const parcelId = existing?.id || safeWaybillDocId(cleanCode);

      ops.push((batch) =>
        batch.set(doc(resentCol(uid), parcelId), {
          ownerId: uid,
          waybillNumber: clamp(existing?.waybillNumber || cleanCode, 64),
          seller: clamp(existing?.seller || latest?.seller || '', 200),
          receiverPhone: clamp(existing?.receiverPhone || latest?.receiverPhone || '', 64),
          address: clamp(existing?.address || latest?.address || '', 400),
          waybillAmount: clamp(existing?.waybillAmount || latest?.waybillAmount || '', 64),
          originManifestNumber: clamp(
            existing?.originManifestNumber || latest?.manifestNumber || '',
            100
          ),
          reasonOrNote: clamp(commonNote.trim() || existing?.reasonOrNote || '', 500),
          resentAt: Date.now(),
          updatedAt: serverTimestamp(),
        })
      );

      if (existing) updated += 1;
      else added += 1;
    }

    await commitOperationsInChunks(ops);
    return { added, updated };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteResentByWaybill(waybillNumber: string): Promise<void> {
  const uid = requireUid();
  const parcelId = safeWaybillDocId(waybillNumber);
  const path = `users/${uid}/resentParcels/${parcelId}`;
  try {
    await deleteDoc(doc(resentCol(uid), parcelId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteResentById(id: string): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/resentParcels/${id}`;
  try {
    await deleteDoc(doc(resentCol(uid), id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export { isItemResent };
