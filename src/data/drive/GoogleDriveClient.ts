import type {
  ManifestGroup,
  ManifestItem,
  ResentParcel,
  ScanRecord,
  Session,
} from '../../domain/model/Models';

export const DRIVE_FOLDER_NAME = 'بينات الموقع مدقق الرواجع';
export const DRIVE_DATA_FILE_NAME = 'parcel_checker_data.json';

export interface DriveDataPayload {
  version: number;
  updatedAt: number;
  sessions: Session[];
  groups: ManifestGroup[];
  items: ManifestItem[];
  scans: ScanRecord[];
  resentParcels: ResentParcel[];
}

export class DriveAuthError extends Error {
  constructor(message = 'انتهت جلسة الاتصال بجوجل درايف. يرجى إعادة تسجيل الدخول.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export function createEmptyPayload(): DriveDataPayload {
  return {
    version: 1,
    updatedAt: Date.now(),
    sessions: [],
    groups: [],
    items: [],
    scans: [],
    resentParcels: [],
  };
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function driveFetch(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401) {
    throw new DriveAuthError();
  }
  return res;
}

export async function ensureAppFolder(accessToken: string): Promise<{
  id: string;
  url: string;
}> {
  const q = `name = '${escapeDriveQueryValue(DRIVE_FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,webViewLink)&spaces=drive&pageSize=10`;
  const searchRes = await driveFetch(searchUrl, accessToken);
  if (!searchRes.ok) {
    const errText = await searchRes.text().catch(() => '');
    throw new Error(`تعذر البحث في Google Drive (${searchRes.status}): ${errText}`);
  }
  const searchData = (await searchRes.json()) as {
    files?: Array<{ id: string; name: string; webViewLink?: string }>;
  };
  const existing = searchData.files?.[0];
  if (existing?.id) {
    return {
      id: existing.id,
      url: existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`,
    };
  }

  const createRes = await driveFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: DRIVE_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    throw new Error(`تعذر إنشاء المجلد في Google Drive (${createRes.status}): ${errText}`);
  }
  const created = (await createRes.json()) as { id: string; webViewLink?: string };
  return {
    id: created.id,
    url: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
  };
}

export async function findDataFileInFolder(
  accessToken: string,
  folderId: string
): Promise<string | null> {
  const q = `name = '${escapeDriveQueryValue(DRIVE_DATA_FILE_NAME)}' and '${escapeDriveQueryValue(folderId)}' in parents and trashed = false`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&spaces=drive&pageSize=5`;
  const res = await driveFetch(url, accessToken);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`تعذر فحص ملف البيانات في Drive (${res.status}): ${errText}`);
  }
  const data = (await res.json()) as { files?: Array<{ id: string }> };
  return data.files?.[0]?.id ?? null;
}

export async function downloadDataFile(
  accessToken: string,
  fileId: string
): Promise<DriveDataPayload> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const res = await driveFetch(url, accessToken);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`تعذر قراءة ملف البيانات من Drive (${res.status}): ${errText}`);
  }
  const text = await res.text();
  if (!text.trim()) return createEmptyPayload();
  const parsed = JSON.parse(text) as Partial<DriveDataPayload>;
  return {
    version: Number(parsed.version ?? 1),
    updatedAt: Number(parsed.updatedAt ?? Date.now()),
    sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    groups: Array.isArray(parsed.groups) ? parsed.groups : [],
    items: Array.isArray(parsed.items) ? parsed.items : [],
    scans: Array.isArray(parsed.scans) ? parsed.scans : [],
    resentParcels: Array.isArray(parsed.resentParcels) ? parsed.resentParcels : [],
  };
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  jsonContent: string
): { boundary: string; body: string } {
  const boundary = `parcel_checker_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${jsonContent}\r\n` +
    `--${boundary}--`;
  return { boundary, body };
}

export async function uploadDataFile(params: {
  accessToken: string;
  folderId: string;
  fileId: string | null;
  payload: DriveDataPayload;
}): Promise<string> {
  const { accessToken, folderId, fileId, payload } = params;
  const serialized = JSON.stringify({
    ...payload,
    version: 1,
    updatedAt: Date.now(),
  });

  if (fileId) {
    const metadata = {
      name: DRIVE_DATA_FILE_NAME,
      mimeType: 'application/json',
    };
    const { boundary, body } = buildMultipartBody(metadata, serialized);
    const url = `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id`;
    const res = await driveFetch(url, accessToken, {
      method: 'PATCH',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`تعذر تحديث ملف البيانات في Drive (${res.status}): ${errText}`);
    }
    const updated = (await res.json()) as { id: string };
    return updated.id || fileId;
  }

  const metadata = {
    name: DRIVE_DATA_FILE_NAME,
    mimeType: 'application/json',
    parents: [folderId],
  };
  const { boundary, body } = buildMultipartBody(metadata, serialized);
  const url = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';
  const res = await driveFetch(url, accessToken, {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`تعذر إنشاء ملف البيانات في Drive (${res.status}): ${errText}`);
  }
  const created = (await res.json()) as { id: string };
  return created.id;
}
