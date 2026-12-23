export enum VerificationStatus {
  VERIFIED = 'VERIFIED',
  MISSING = 'MISSING',
  EXTRA = 'EXTRA',
  DUPLICATE = 'DUPLICATE',
  UNREADABLE = 'UNREADABLE',
  CONFLICT = 'CONFLICT',
}

export const VERIFICATION_STATUS_LABEL: Record<VerificationStatus, string> = {
  [VerificationStatus.VERIFIED]: 'موجود في القائمة',
  [VerificationStatus.MISSING]: 'نواقص',
  [VerificationStatus.EXTRA]: 'ليس موجود في القائمة',
  [VerificationStatus.DUPLICATE]: 'موجود في القائمة',
  [VerificationStatus.UNREADABLE]: 'غير مقروء',
  [VerificationStatus.CONFLICT]: 'تعارض',
};

export enum ConfidenceLevel {
  CONFIRMED = 'CONFIRMED',
  LIKELY = 'LIKELY',
  SUGGESTED = 'SUGGESTED',
  CONFLICT = 'CONFLICT',
  UNREADABLE = 'UNREADABLE',
}

export const CONFIDENCE_LEVEL_LABEL: Record<ConfidenceLevel, string> = {
  [ConfidenceLevel.CONFIRMED]: 'مؤكد',
  [ConfidenceLevel.LIKELY]: 'مرجح (OCR)',
  [ConfidenceLevel.SUGGESTED]: 'مقترح',
  [ConfidenceLevel.CONFLICT]: 'تعارض',
  [ConfidenceLevel.UNREADABLE]: 'غير مقروء',
};

export enum ScanSource {
  CAMERA = 'CAMERA',
  HARDWARE_SCANNER = 'HARDWARE_SCANNER',
  PHOTO_BATCH = 'PHOTO_BATCH',
  MANUAL = 'MANUAL',
}

export enum ScanMethod {
  QR = 'QR',
  BARCODE_1D = 'BARCODE_1D',
  OCR = 'OCR',
  HARDWARE_SCANNER = 'HARDWARE_SCANNER',
  MANUAL = 'MANUAL',
}

export const SCAN_METHOD_LABEL: Record<ScanMethod, string> = {
  [ScanMethod.QR]: 'رمز الاستجابة السريعة QR',
  [ScanMethod.BARCODE_1D]: 'باركود خطي 1D',
  [ScanMethod.OCR]: 'قراءة نصية OCR',
  [ScanMethod.HARDWARE_SCANNER]: 'جهاز قارئ الباركود (كاشير)',
  [ScanMethod.MANUAL]: 'إدخال يدوي',
};
