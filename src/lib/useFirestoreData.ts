import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  mapGroup,
  mapItem,
  mapResent,
  mapScan,
  mapSession,
} from '../data/repository/ParcelRepository';
import type {
  ManifestGroup,
  ManifestItem,
  ResentParcel,
  ScanRecord,
  Session,
} from '../domain/model/Models';
import { db, handleFirestoreError, OperationType } from './firebase';
import { useAuth } from './FirebaseContext';

export function useSessions() {
  const { user, authReady } = useAuth();
  const uid = user?.uid;
  const [sessions, setSessions] = useState<Session[] | null>(null);

  useEffect(() => {
    if (!authReady || !uid) return;
    const path = `users/${uid}/sessions`;
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setSessions(snap.docs.map((d) => mapSession(d.id, d.data())));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return unsub;
  }, [authReady, uid]);

  return sessions;
}

export function useResentParcels() {
  const { user, authReady } = useAuth();
  const uid = user?.uid;
  const [resent, setResent] = useState<ResentParcel[]>([]);

  useEffect(() => {
    if (!authReady || !uid) return;
    const path = `users/${uid}/resentParcels`;
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('resentAt', 'desc'),
      limit(1000)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setResent(snap.docs.map((d) => mapResent(d.id, d.data())));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return unsub;
  }, [authReady, uid]);

  return resent;
}

export function useSessionDetail(sessionId: string) {
  const { user, authReady } = useAuth();
  const uid = user?.uid;
  const [session, setSession] = useState<Session | null>(null);
  const [groups, setGroups] = useState<ManifestGroup[]>([]);
  const [items, setItems] = useState<ManifestItem[]>([]);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authReady || !uid || !sessionId) return;
    setLoading(true);

    const sPath = `users/${uid}/sessions/${sessionId}`;
    const gPath = `${sPath}/groups`;
    const iPath = `${sPath}/items`;
    const scPath = `${sPath}/scans`;

    const unsubS = onSnapshot(
      doc(db, sPath),
      (snap) => {
        setSession(snap.exists() ? mapSession(snap.id, snap.data()) : null);
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.GET, sPath)
    );

    const unsubG = onSnapshot(
      query(collection(db, gPath), where('ownerId', '==', uid), orderBy('sortOrder', 'asc'), limit(100)),
      (snap) => setGroups(snap.docs.map((d) => mapGroup(d.id, d.data()))),
      (err) => handleFirestoreError(err, OperationType.LIST, gPath)
    );

    const unsubI = onSnapshot(
      query(collection(db, iPath), where('ownerId', '==', uid), orderBy('rowIndex', 'asc'), limit(1000)),
      (snap) => setItems(snap.docs.map((d) => mapItem(d.id, d.data()))),
      (err) => handleFirestoreError(err, OperationType.LIST, iPath)
    );

    const unsubSc = onSnapshot(
      query(collection(db, scPath), where('ownerId', '==', uid), orderBy('timestamp', 'desc'), limit(500)),
      (snap) => setScans(snap.docs.map((d) => mapScan(d.id, d.data()))),
      (err) => handleFirestoreError(err, OperationType.LIST, scPath)
    );

    return () => {
      unsubS();
      unsubG();
      unsubI();
      unsubSc();
    };
  }, [authReady, uid, sessionId]);

  return { session, groups, items, scans, loading };
}

/**
 * Loads all sessions + their groups/items/scans for HomeScreen stats and GlobalSearchScreen.
 * Uses bounded one-time reads per session whenever sessions list changes to stay quota-friendly.
 */
export function useAllCloudData() {
  const { user, authReady } = useAuth();
  const uid = user?.uid;
  const sessions = useSessions();
  const resent = useResentParcels();

  const [bundle, setBundle] = useState<{
    groups: ManifestGroup[];
    items: ManifestItem[];
    scans: ScanRecord[];
    ready: boolean;
  }>({ groups: [], items: [], scans: [], ready: false });

  const sessionIdsKey = sessions ? sessions.map((s) => s.id).join(',') : '';

  useEffect(() => {
    if (!authReady || !uid || sessions === null) return;
    let cancelled = false;

    async function loadChildren() {
      const { getDocs } = await import('firebase/firestore');
      const allGroups: ManifestGroup[] = [];
      const allItems: ManifestItem[] = [];
      const allScans: ScanRecord[] = [];

      await Promise.all(
        (sessions ?? []).map(async (s) => {
          const base = `users/${uid}/sessions/${s.id}`;
          const [gSnap, iSnap, scSnap] = await Promise.all([
            getDocs(query(collection(db, `${base}/groups`), where('ownerId', '==', uid), limit(100))),
            getDocs(query(collection(db, `${base}/items`), where('ownerId', '==', uid), limit(1000))),
            getDocs(query(collection(db, `${base}/scans`), where('ownerId', '==', uid), limit(500))),
          ]);
          gSnap.docs.forEach((d) => allGroups.push(mapGroup(d.id, d.data())));
          iSnap.docs.forEach((d) => allItems.push(mapItem(d.id, d.data())));
          scSnap.docs.forEach((d) => allScans.push(mapScan(d.id, d.data())));
        })
      );

      if (!cancelled) {
        setBundle({
          groups: allGroups,
          items: allItems,
          scans: allScans,
          ready: true,
        });
      }
    }

    void loadChildren();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, uid, sessionIdsKey]);

  return {
    sessions,
    groups: bundle.groups,
    items: bundle.items,
    scans: bundle.scans,
    resent,
    ready: sessions !== null && bundle.ready,
  };
}
