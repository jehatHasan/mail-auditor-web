import type {
  ManifestGroup,
  ManifestItem,
  ResentParcel,
  ScanRecord,
  Session,
} from '../../domain/model/Models';
import { getAccessToken, notifyAuthExpired } from '../../lib/firebase';
import {
  createEmptyPayload,
  downloadDataFile,
  DriveAuthError,
  ensureAppFolder,
  findDataFileInFolder,
  uploadDataFile,
  type DriveDataPayload,
} from './GoogleDriveClient';

export type SyncMode = 'apps_script' | 'oauth' | 'local';

export interface DriveStoreSnapshot {
  sessions: Session[];
  groups: ManifestGroup[];
  items: ManifestItem[];
  scans: ScanRecord[];
  resentParcels: ResentParcel[];
  ready: boolean;
  syncing: boolean;
  syncMode: SyncMode;
  lastSyncedAt: number | null;
  syncError: string | null;
  folderId: string | null;
  fileId: string | null;
  folderUrl: string | null;
}

const LOCAL_DATA_KEY = 'parcel_checker_local_data_v1';

const initialSnapshot: DriveStoreSnapshot = {
  sessions: [],
  groups: [],
  items: [],
  scans: [],
  resentParcels: [],
  ready: false,
  syncing: false,
  syncMode: 'local',
  lastSyncedAt: null,
  syncError: null,
  folderId: null,
  fileId: null,
  folderUrl: null,
};

let state: DriveStoreSnapshot = initialSnapshot;
const listeners = new Set<() => void>();
let pendingSavePromise: Promise<void> = Promise.resolve();
let saveTimer: number | null = null;
let dirty = false;
let localUpdatedAt = 0;

function emit() {
  listeners.forEach((fn) => fn());
}

function setState(patch: Partial<DriveStoreSnapshot>) {
  state = { ...state, ...patch };
  emit();
}

export function subscribeDriveStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDriveStoreSnapshot(): DriveStoreSnapshot {
  return state;
}

function normalizePayload(raw: unknown): DriveDataPayload {
  if (!raw || typeof raw !== 'object') return createEmptyPayload();
  const obj = raw as Record<string, unknown>;
  return {
    version: 1,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : 0,
    sessions: Array.isArray(obj.sessions) ? (obj.sessions as Session[]) : [],
    groups: Array.isArray(obj.groups) ? (obj.groups as ManifestGroup[]) : [],
    items: Array.isArray(obj.items) ? (obj.items as ManifestItem[]) : [],
    scans: Array.isArray(obj.scans) ? (obj.scans as ScanRecord[]) : [],
    resentParcels: Array.isArray(obj.resentParcels)
      ? (obj.resentParcels as ResentParcel[])
      : [],
  };
}

function readLocalCache(): DriveDataPayload {
  try {
    const raw = window.localStorage.getItem(LOCAL_DATA_KEY);
    if (!raw) return createEmptyPayload();
    return normalizePayload(JSON.parse(raw));
  } catch {
    return createEmptyPayload();
  }
}

function writeLocalCache(payload: DriveDataPayload) {
  try {
    window.localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors gracefully.
  }
}

function hasAnyRecords(payload: DriveDataPayload): boolean {
  return (
    payload.sessions.length > 0 ||
    payload.groups.length > 0 ||
    payload.items.length > 0 ||
    payload.scans.length > 0 ||
    payload.resentParcels.length > 0
  );
}

function applyPayload(payload: DriveDataPayload, extra?: Partial<DriveStoreSnapshot>) {
  localUpdatedAt = payload.updatedAt || localUpdatedAt;
  writeLocalCache(payload);
  setState({
    sessions: [...payload.sessions].sort((a, b) => b.createdAt - a.createdAt),
    groups: payload.groups,
    items: payload.items,
    scans: [...payload.scans].sort((a, b) => b.timestamp - a.timestamp),
    resentParcels: [...payload.resentParcels].sort((a, b) => b.resentAt - a.resentAt),
    ...extra,
  });
}

function buildCurrentPayload(updatedAt = Date.now()): DriveDataPayload {
  return {
    version: 1,
    updatedAt,
    sessions: state.sessions,
    groups: state.groups,
    items: state.items,
    scans: state.scans,
    resentParcels: state.resentParcels,
  };
}

export function resetDriveStore() {
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  dirty = false;
  // Clear OAuth pointers only; keep local text data accessible without login.
  setState({
    folderId: null,
    fileId: null,
    syncing: false,
    syncError: null,
    syncMode: 'local',
  });
}

async function checkAppsScriptConfigured(): Promise<boolean> {
  try {
    const res = await fetch('/api/drive-sync/status', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { configured?: boolean };
    return Boolean(data.configured);
  } catch {
    return false;
  }
}

async function pullFromAppsScript(): Promise<void> {
  setState({ syncing: true, syncError: null, syncMode: 'apps_script' });
  try {
    const res = await fetch('/api/drive-sync', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error('تعذر جلب البيانات من جسر Google Drive.');
    }
    const raw = (await res.json()) as Record<string, unknown>;
    const remote = normalizePayload(raw);
    const folderUrl = typeof raw.folderUrl === 'string' ? raw.folderUrl : state.folderUrl;

    const local = readLocalCache();
    if (!hasAnyRecords(remote) && hasAnyRecords(local)) {
      // Push local records into the freshly created Drive file automatically.
      dirty = true;
      setState({ folderUrl, syncing: false, syncError: null });
      await flushDriveSave();
      return;
    }

    if (remote.updatedAt >= localUpdatedAt || hasAnyRecords(remote)) {
      applyPayload(remote, {
        folderUrl,
        ready: true,
        syncing: false,
        lastSyncedAt: Date.now(),
        syncError: null,
        syncMode: 'apps_script',
      });
    } else {
      setState({
        folderUrl,
        ready: true,
        syncing: false,
        lastSyncedAt: Date.now(),
        syncError: null,
        syncMode: 'apps_script',
      });
    }
  } catch (err) {
    setState({
      syncing: false,
      syncError:
        err instanceof Error ? err.message : 'تعذر الاتصال بجسر Google Drive.',
    });
  }
}

/**
 * Boots the store IMMEDIATELY with no login required:
 * 1) Hydrates instantly from local browser storage so the UI opens immediately.
 * 2) In the background, checks if automatic Apps Script Drive sync is configured.
 */
export async function initializeNoLoginStore(): Promise<void> {
  const cached = readLocalCache();
  applyPayload(cached, {
    ready: true,
    syncMode: 'local',
    lastSyncedAt: hasAnyRecords(cached) ? Date.now() : null,
    syncError: null,
  });

  const configured = await checkAppsScriptConfigured();
  if (configured && state.syncMode !== 'oauth') {
    await pullFromAppsScript();
  }
}

/**
 * Optional direct Google OAuth Drive sync (when owner explicitly signs in).
 */
export async function initializeDriveStore(): Promise<void> {
  const token = getAccessToken();
  if (!token) {
    notifyAuthExpired();
    return;
  }

  setState({ syncing: true, syncError: null, syncMode: 'oauth' });
  try {
    const folder = await ensureAppFolder(token);
    const existingFileId = await findDataFileInFolder(token, folder.id);

    let payload: DriveDataPayload;
    let fileId = existingFileId;

    if (existingFileId) {
      payload = await downloadDataFile(token, existingFileId);
    } else {
      const local = readLocalCache();
      payload = hasAnyRecords(local) ? local : createEmptyPayload();
      fileId = await uploadDataFile({
        accessToken: token,
        folderId: folder.id,
        fileId: null,
        payload,
      });
    }

    applyPayload(payload, {
      folderId: folder.id,
      fileId,
      folderUrl: folder.url,
      ready: true,
      syncing: false,
      syncMode: 'oauth',
      lastSyncedAt: Date.now(),
      syncError: null,
    });
  } catch (err) {
    if (err instanceof DriveAuthError) {
      setState({ syncing: false, syncError: err.message, syncMode: 'local' });
      notifyAuthExpired();
      return;
    }
    setState({
      syncing: false,
      syncError:
        err instanceof Error ? err.message : 'تعذر الاتصال بمجلد Google Drive.',
    });
    throw err;
  }
}

export async function flushDriveSave(): Promise<void> {
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }

  pendingSavePromise = pendingSavePromise.then(async () => {
    const payload = buildCurrentPayload(localUpdatedAt || Date.now());
    writeLocalCache(payload);

    if (state.syncMode === 'local') {
      dirty = false;
      setState({ syncing: false, lastSyncedAt: Date.now(), syncError: null });
      return;
    }

    if (state.syncMode === 'apps_script') {
      if (!dirty && state.lastSyncedAt !== null) return;
      setState({ syncing: true, syncError: null });
      try {
        dirty = false;
        const res = await fetch('/api/drive-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          throw new Error('تعذر حفظ البيانات تلقائياً في Google Drive.');
        }
        const raw = (await res.json()) as { folderUrl?: string };
        setState({
          folderUrl: typeof raw.folderUrl === 'string' ? raw.folderUrl : state.folderUrl,
          syncing: false,
          lastSyncedAt: Date.now(),
          syncError: null,
        });
      } catch (err) {
        dirty = true;
        setState({
          syncing: false,
          syncError:
            err instanceof Error
              ? err.message
              : 'تعذر حفظ التغييرات على Google Drive (تم الحفظ محلياً).',
        });
      }
      return;
    }

    // Direct OAuth mode
    if (!dirty && state.lastSyncedAt !== null) return;
    const token = getAccessToken();
    if (!token) {
      setState({ syncMode: 'local', syncing: false });
      notifyAuthExpired();
      return;
    }

    setState({ syncing: true, syncError: null });
    try {
      let folderId = state.folderId;
      let folderUrl = state.folderUrl;
      if (!folderId) {
        const folder = await ensureAppFolder(token);
        folderId = folder.id;
        folderUrl = folder.url;
      }

      dirty = false;
      const newFileId = await uploadDataFile({
        accessToken: token,
        folderId,
        fileId: state.fileId,
        payload,
      });

      setState({
        folderId,
        folderUrl,
        fileId: newFileId,
        syncing: false,
        lastSyncedAt: Date.now(),
        syncError: null,
      });
    } catch (err) {
      dirty = true;
      if (err instanceof DriveAuthError) {
        setState({ syncing: false, syncError: err.message, syncMode: 'local' });
        notifyAuthExpired();
        return;
      }
      setState({
        syncing: false,
        syncError:
          err instanceof Error
            ? err.message
            : 'تعذر حفظ التغييرات على Google Drive.',
      });
    }
  });

  return pendingSavePromise;
}

/**
 * Mutates state and persists to localStorage immediately so no data is ever lost,
 * then syncs in the background to Google Drive when configured.
 */
export async function mutateDriveData(
  updater: (curr: DriveDataPayload) => DriveDataPayload,
  immediate = false
): Promise<void> {
  const now = Date.now();
  const next = updater(buildCurrentPayload(now));
  next.updatedAt = now;
  applyPayload(next);
  dirty = true;

  if (state.syncMode === 'local') {
    setState({ lastSyncedAt: now });
    return;
  }

  if (immediate) {
    await flushDriveSave();
  } else {
    if (saveTimer !== null) clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      void flushDriveSave().catch(() => {});
    }, 350);
  }
}

export async function reloadFromDrive(): Promise<void> {
  if (dirty) {
    await flushDriveSave();
  }
  if (state.syncMode === 'oauth') {
    await initializeDriveStore();
    return;
  }
  const configured = await checkAppsScriptConfigured();
  if (configured) {
    await pullFromAppsScript();
  } else {
    const cached = readLocalCache();
    applyPayload(cached, { ready: true, lastSyncedAt: Date.now(), syncError: null });
  }
}
