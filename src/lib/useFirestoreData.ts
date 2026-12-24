import { useMemo, useSyncExternalStore } from 'react';
import {
  getDriveStoreSnapshot,
  subscribeDriveStore,
} from '../data/drive/DriveStore';

export function useDriveState() {
  return useSyncExternalStore(subscribeDriveStore, getDriveStoreSnapshot);
}

export function useSessions() {
  const snap = useDriveState();
  return snap.ready ? snap.sessions : null;
}

export function useResentParcels() {
  const snap = useDriveState();
  return snap.resentParcels;
}

export function useSessionDetail(sessionId: string) {
  const snap = useDriveState();

  return useMemo(() => {
    const session = snap.sessions.find((s) => s.id === sessionId) ?? null;
    const groups = snap.groups
      .filter((g) => g.sessionId === sessionId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const items = snap.items
      .filter((it) => it.sessionId === sessionId)
      .sort((a, b) => a.rowIndex - b.rowIndex);
    const scans = snap.scans
      .filter((sc) => sc.sessionId === sessionId)
      .sort((a, b) => b.timestamp - a.timestamp);
    return { session, groups, items, scans, loading: !snap.ready };
  }, [snap.ready, snap.sessions, snap.groups, snap.items, snap.scans, sessionId]);
}

export function useAllCloudData() {
  const snap = useDriveState();
  return {
    sessions: snap.ready ? snap.sessions : null,
    groups: snap.groups,
    items: snap.items,
    scans: snap.scans,
    resent: snap.resentParcels,
    ready: snap.ready,
  };
}
