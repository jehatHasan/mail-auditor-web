import type { ConfidenceLevel, ScanMethod, ScanSource, VerificationStatus } from './Enums';

export interface Session {
  id?: number;
  name: string;
  createdAt: number;
  manifestNumber: string;
  manifestDate: string;
  tenantBranch: string;
  accountant: string;
  expectedOrdersCount: number;
  totalAmount: string;
  isCompleted: boolean;
  isMixedSession: boolean;
}

export interface ManifestGroup {
  id?: number;
  sessionId: number;
  manifestNumber: string;
  manifestDate: string;
  tenantBranch: string;
  accountant: string;
  expectedOrdersCount: number;
  totalAmount: string;
  colorIndex: number;
  sortOrder: number;
  createdAt: number;
}

export interface ManifestItem {
  id?: number;
  sessionId: number;
  manifestGroupId: number;
  manifestNumber: string;
  rowIndex: number;
  waybillNumber: string;
  date: string;
  seller: string;
  receiverPhone: string;
  address: string;
  waybillAmount: string;
  receivedAmount: string;
  deliveryFee: string;
  statusNote: string;
  quantity: number;
  isVerified: boolean;
  verifiedAt: number | null;
  verificationSource: string | null;
  userNote: string | null;
}

export interface ScanRecord {
  id?: number;
  sessionId: number;
  manifestGroupId: number;
  manifestNumber: string;
  code: string;
  timestamp: number;
  source: ScanSource | string;
  method: ScanMethod | string;
  confidence: ConfidenceLevel | string;
  status: VerificationStatus | string;
  matchedWaybill: string | null;
  imageUri: string | null;
  note: string | null;
  secondaryCodes: string;
}

export interface ResentParcel {
  id?: number;
  waybillNumber: string;
  seller: string;
  receiverPhone: string;
  address: string;
  waybillAmount: string;
  originManifestNumber: string;
  reasonOrNote: string;
  resentAt: number;
}

export interface AppSettings {
  minWaybillLength: number;
  maxWaybillLength: number;
  extractionRegex: string;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  cooldownMs: number;
  framesToConfirm: number;
  singleLabelPerImage: boolean;
  darkTheme: boolean;
  saveScanPhotos: boolean;
  autoSavePhotosToPhone: boolean;
}

export interface ManifestParsedResult {
  fileName: string;
  manifestNumber: string;
  date: string;
  tenantBranch: string;
  accountant: string;
  expectedOrdersCount: number;
  totalAmount: string;
  items: Omit<ManifestItem, 'id' | 'sessionId' | 'manifestGroupId'>[];
  duplicateWaybills: string[];
  usedOcrFallback: boolean;
  warnings: string[];
}

export interface ManifestGroupStats {
  group: ManifestGroup;
  totalManifestItems: number;
  verifiedCount: number;
  resentCount: number;
  missingCount: number;
  totalAmountValue: number;
  verifiedAmountValue: number;
  resentAmountValue: number;
  missingAmountValue: number;
  progressFraction: number;
  progressPercent: number;
}

export interface SessionStats {
  totalManifestItems: number;
  verifiedCount: number;
  resentCount: number;
  missingCount: number;
  extrasCount: number;
  duplicatesCount: number;
  unreadableCount: number;
  totalAmountValue: number;
  verifiedAmountValue: number;
  resentAmountValue: number;
  missingAmountValue: number;
  progressFraction: number;
  progressPercent: number;
}

export interface SessionProgressInfo {
  session: Session;
  stats: SessionStats;
  groups: ManifestGroup[];
}

export interface VerifyResult {
  status: VerificationStatus;
  message: string;
  code: string;
  matchedItem: ManifestItem | null;
  matchedGroup: ManifestGroup | null;
  resentParcel: ResentParcel | null;
  scanRecord: ScanRecord;
  alreadyVerified: boolean;
}

export type GlobalSearchFilter = 'all' | 'items' | 'manifests' | 'resent' | 'extras';

export interface GlobalSearchHit {
  type: 'item' | 'manifest' | 'resent' | 'extra';
  key: string;
  sessionId?: number;
  manifestGroupId?: number;
  title: string;
  subtitle: string;
  meta: string;
  badgeText?: string;
  badgeColor?: 'green' | 'red' | 'blue' | 'gray' | 'amber';
  amount?: string;
  manifestNumbers?: string[];
  item?: ManifestItem;
  session?: Session;
  group?: ManifestGroup;
  resent?: ResentParcel;
  scan?: ScanRecord;
}
