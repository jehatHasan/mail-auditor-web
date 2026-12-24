import { DRIVE_DATA_FILE_NAME, DRIVE_FOLDER_NAME } from './GoogleDriveClient';

/**
 * Ready-to-deploy Google Apps Script Web App template.
 * Owner deploys once as: Execute as "Me", Who has access "Anyone".
 * Only touches folder "${DRIVE_FOLDER_NAME}" and file "${DRIVE_DATA_FILE_NAME}".
 */
export const APPS_SCRIPT_CODE = `const FOLDER_NAME = '${DRIVE_FOLDER_NAME}';
const FILE_NAME = '${DRIVE_DATA_FILE_NAME}';

function getOrCreateFolder_() {
  const folders = DriveApp.getFoldersByName(FOLDER_NAME);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(FOLDER_NAME);
}

function getOrCreateDataFile_(folder) {
  const files = folder.getFilesByName(FILE_NAME);
  if (files.hasNext()) {
    return files.next();
  }
  const empty = {
    version: 1,
    updatedAt: Date.now(),
    sessions: [],
    groups: [],
    items: [],
    scans: [],
    resentParcels: [],
  };
  return folder.createFile(FILE_NAME, JSON.stringify(empty), MimeType.PLAIN_TEXT);
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  const folder = getOrCreateFolder_();
  const file = getOrCreateDataFile_(folder);
  const raw = file.getBlob().getDataAsString('UTF-8') || '{}';
  let data = {};
  try {
    data = JSON.parse(raw);
  } catch (e) {
    data = {};
  }
  return jsonOut_({
    version: 1,
    updatedAt: Number(data.updatedAt) || 0,
    sessions: Array.isArray(data.sessions) ? data.sessions : [],
    groups: Array.isArray(data.groups) ? data.groups : [],
    items: Array.isArray(data.items) ? data.items : [],
    scans: Array.isArray(data.scans) ? data.scans : [],
    resentParcels: Array.isArray(data.resentParcels) ? data.resentParcels : [],
    folderUrl: folder.getUrl(),
  });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const folder = getOrCreateFolder_();
    const file = getOrCreateDataFile_(folder);
    const payload = {
      version: 1,
      updatedAt: Number(body.updatedAt) || Date.now(),
      sessions: Array.isArray(body.sessions) ? body.sessions : [],
      groups: Array.isArray(body.groups) ? body.groups : [],
      items: Array.isArray(body.items) ? body.items : [],
      scans: Array.isArray(body.scans) ? body.scans : [],
      resentParcels: Array.isArray(body.resentParcels) ? body.resentParcels : [],
    };
    file.setContent(JSON.stringify(payload));
    return jsonOut_({
      ok: true,
      updatedAt: payload.updatedAt,
      folderUrl: folder.getUrl(),
    });
  } finally {
    lock.releaseLock();
  }
}`;
