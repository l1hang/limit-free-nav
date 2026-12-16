export type LatLng = [number, number]; // [lng, lat] GCJ-02 坐标系

export type TransportPreference = 'taxi' | 'metro' | 'flexible' | 'cheap' | 'ev';

export type SpotKind = 'formal_parking' | 'flexible_curb' | 'custom_pin';

export type SafetyLevel = 'safe' | 'caution' | 'danger';

export interface PlacePoint {
  id: string;
  name: string;
  address: string;
  location: LatLng;
  district?: string;
}

export interface VehicleConfig {
  plate: string; // 仅存本机浏览器 localStorage 的脱敏/用户自定义车牌
  isNewEnergy: boolean;
  simulateRestricted: boolean; // 方便在非限行日或 20:00 后测试限行逻辑
}

export interface LimitStatus {
  plate: string;
  tailDigit: number | null;
  todayRestrictedDigits: [number, number] | null;
  isRestrictedToday: boolean;
  isInRestrictedHours: boolean;
  isActiveNow: boolean; // 当前是否需要触发限行避让（含模拟开关）
  isSimulated: boolean;
  minutesToUnlock: number | null; // 距离 20:00 解禁剩余分钟数
  statusLabel: string;
  detailText: string;
}

export interface SafetyAudit {
  level: SafetyLevel;
  insideLimitZone: boolean;
  distanceToBoundaryMeters: number; // 正值=区外安全距离，负值=深入区内距离
  routeCrossesLimitZone: boolean;
  isElevatedOrExpressway: boolean;
  badges: string[];
  warningText?: string;
}

export interface ParkingCandidate {
  id: string;
  name: string;
  address: string;
  location: LatLng;
  kind: SpotKind;
  tags: string[];
  // 第一段：驾车（起点 -> 停靠点）
  driveDurationMin: number;
  driveDistanceKm: number;
  drivePolyline: LatLng[];
  // 第二段：接驳（停靠点 -> 最终目的地）
  taxiDurationMin: number;
  taxiDistanceKm: number;
  taxiCostYuan: number;
  metroDurationMin: number | null;
  metroWalkMeters: number | null;
  metroSummary: string;
  metroCostYuan: number;
  transitPolyline: LatLng[];
  // 综合信息
  parkingFeeEstimate: number;
  totalDurationMin: number; // 按当前偏好计算的总耗时
  totalCostYuan: number;
  activeHandoffMode: 'taxi' | 'metro';
  safety: SafetyAudit;
  highlightBadge: string;
}

export interface SavedParkingMemo {
  spotName: string;
  location: LatLng;
  note: string; // 如 "B2 层 C 区 088 车位"
  photoDataUrl?: string;
  savedAt: number;
}
