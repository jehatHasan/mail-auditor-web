import Dexie, { type Table } from 'dexie';
import type {
  ManifestGroup,
  ManifestItem,
  ResentParcel,
  ScanRecord,
  Session,
} from '../../domain/model/Models';

export class ParcelCheckerDatabase extends Dexie {
  sessions!: Table<Session, number>;
  manifest_groups!: Table<ManifestGroup, number>;
  manifest_items!: Table<ManifestItem, number>;
  scan_records!: Table<ScanRecord, number>;
  resent_parcels!: Table<ResentParcel, number>;

  constructor() {
    super('parcel_checker.db');

    // Version 1: Original schema
    this.version(1).stores({
      sessions: '++id, createdAt',
      manifest_items: '++id, sessionId, [sessionId+waybillNumber], [sessionId+isVerified]',
      scan_records: '++id, sessionId, [sessionId+code], [sessionId+timestamp]',
    });

    // Version 2: Mixed sessions & manifest groups (MIGRATION_1_2)
    this.version(2)
      .stores({
        sessions: '++id, createdAt',
        manifest_groups: '++id, sessionId, [sessionId+sortOrder]',
        manifest_items:
          '++id, sessionId, manifestGroupId, [sessionId+waybillNumber], [sessionId+isVerified], [sessionId+manifestGroupId]',
        scan_records: '++id, sessionId, manifestGroupId, [sessionId+code], [sessionId+timestamp]',
      })
      .upgrade(async (tx) => {
        await tx
          .table('sessions')
          .toCollection()
          .modify((s: Session) => {
            if (s.isMixedSession === undefined) s.isMixedSession = false;
          });
        await tx
          .table('manifest_items')
          .toCollection()
          .modify((item: ManifestItem) => {
            if (item.manifestGroupId === undefined) item.manifestGroupId = 0;
            if (item.manifestNumber === undefined) item.manifestNumber = '';
          });
        await tx
          .table('scan_records')
          .toCollection()
          .modify((rec: ScanRecord) => {
            if (rec.manifestGroupId === undefined) rec.manifestGroupId = 0;
            if (rec.manifestNumber === undefined) rec.manifestNumber = '';
          });
      });

    // Version 3: Independent resent_parcels registry (MIGRATION_2_3)
    this.version(3).stores({
      sessions: '++id, createdAt',
      manifest_groups: '++id, sessionId, [sessionId+sortOrder]',
      manifest_items:
        '++id, sessionId, manifestGroupId, waybillNumber, [sessionId+waybillNumber], [sessionId+isVerified], [sessionId+manifestGroupId]',
      scan_records: '++id, sessionId, manifestGroupId, [sessionId+code], [sessionId+timestamp]',
      resent_parcels: '++id, &waybillNumber, resentAt',
    });
  }
}

export const db = new ParcelCheckerDatabase();
