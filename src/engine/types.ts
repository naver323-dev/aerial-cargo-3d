export type AircraftId = 'CN235' | 'C130J' | 'B767F' | 'C17' | 'B747F' | 'AN124';

export type CargoCategory = 'standard' | 'fragile' | 'heavy' | 'coldChain' | 'hazmat';

export type CargoPriority = 'urgent' | 'normal';

export type DispatchMode = 'auto_single' | 'auto_fleet' | 'manual';

export interface AircraftSpec {
  id: AircraftId;
  name: string;
  shortName: string;
  role: string;
  category: 'tactical' | 'commercial' | 'strategic';
  hold: {
    lengthCm: number; // X: Nose(0) -> Tail(L)
    widthCm: number; // Z: Port(0) -> Starboard(W)
    heightCm: number; // Y: Floor(0) -> Ceiling(H)
  };
  door: {
    position: 'rear' | 'side' | 'nose_and_rear';
    widthCm: number;
    heightCm: number;
  };
  maxPayloadKg: number;
  cgMinPct: number; // % of hold.lengthCm from nose
  cgMaxPct: number;
  cruiseKmh: number;
  rangeKm: number;
  costIndex: number;
  wingStyle: 'high' | 'low';
  tailStyle: 't-tail' | 'conventional';
  noseLengthRatio: number;
  tailLengthRatio: number;
  wingSpanRatio: number;
  wingChordRatio: number;
  wingOffsetRatio: number;
  accentColor: string;
}

export interface CargoItem {
  id: string;
  code: string;
  name: string;
  category: CargoCategory;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightKg: number;
  quantity: number;
  allowRotation: boolean;
  stackable: boolean;
  floorOnly: boolean;
  priority: CargoPriority;
  note?: string;
}

export interface UldTemplate {
  id: string;
  label: string;
  code: string;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightKg: number;
  category: CargoCategory;
  stackable: boolean;
  floorOnly: boolean;
  allowRotation: boolean;
  desc: string;
}

export interface ScenarioManifest {
  id: string;
  title: string;
  shortLabel: string;
  description: string;
  recommendedMode: DispatchMode;
  items: CargoItem[];
}

export interface PlacedCargoUnit {
  unitId: string;
  sourceItemId: string;
  copyIndex: number;
  code: string;
  name: string;
  category: CargoCategory;
  priority: CargoPriority;
  x: number; // cm from nose (left edge)
  y: number; // cm from deck floor (bottom)
  z: number; // cm from port wall (left edge)
  dx: number; // placed dimension along X (length)
  dy: number; // placed dimension along Y (height)
  dz: number; // placed dimension along Z (width)
  origLengthCm: number;
  origWidthCm: number;
  origHeightCm: number;
  weightKg: number;
  rotated: boolean;
  stackable: boolean;
  floorOnly: boolean;
  supportRatio: number; // 0..1 (1 for floor)
  sequence: number; // 1..N physical loading order
  note?: string;
}

export interface UnplacedCargoUnit {
  unitId: string;
  sourceItemId: string;
  code: string;
  name: string;
  category: CargoCategory;
  weightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  reason: string;
}

export interface AircraftPackResult {
  aircraft: AircraftSpec;
  placedUnits: PlacedCargoUnit[];
  unplacedUnits: UnplacedCargoUnit[];
  totalInputUnits: number;
  placedCount: number;
  totalWeightKg: number;
  placedWeightKg: number;
  totalVolumeM3: number;
  holdVolumeM3: number;
  placedVolumeM3: number;
  weightUtilizationPct: number;
  volumeUtilizationPct: number;
  cgXCm: number;
  cgYCm: number;
  cgZCm: number;
  cgLongitudinalPct: number;
  cgLateralOffsetCm: number;
  cgLateralLimitCm: number;
  cgLonInEnvelope: boolean;
  cgLatInEnvelope: boolean;
  cgInEnvelope: boolean;
  allPlaced: boolean;
  feasible: boolean; // allPlaced && cgInEnvelope
  primaryFailureReason: string | null;
  suitabilityScore: number; // 0..100
  warnings: string[];
}

export interface FleetSortie {
  sortieNumber: number;
  pack: AircraftPackResult;
}

export interface DispatchOptimizationResult {
  evaluations: AircraftPackResult[];
  recommendedSingle: AircraftPackResult;
  hasFeasibleSingle: boolean;
  fleetSorties: FleetSortie[];
  fleetTotalPlaced: number;
  fleetTotalUnits: number;
  fleetTotalCostIndex: number;
  fleetAllPlaced: boolean;
  fleetUnplacedUnits: UnplacedCargoUnit[];
  inputSummary: {
    totalLineItems: number;
    totalUnits: number;
    totalWeightKg: number;
    totalVolumeM3: number;
    maxDimensionCm: number;
    maxHeightCm: number;
  };
}

export interface SavedDispatchPlan {
  id: string;
  title: string;
  dispatchMode: DispatchMode;
  primaryAircraftId: AircraftId;
  sortieCount: number;
  totalItems: number;
  placedItems: number;
  totalWeightKg: number;
  volumeUtilizationPct: number;
  weightUtilizationPct: number;
  cgLongitudinalPct: number;
  cgLateralOffsetCm: number;
  cgInEnvelope: boolean;
  manifest: CargoItem[];
  createdAt: string;
  updatedAt: string;
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export interface CategoryMeta {
  label: string;
  shortLabel: string;
  color: string;
  topColor: string;
  edgeColor: string;
  badgeBg: string;
  badgeText: string;
  ruleSummary: string;
}

export const CATEGORY_META: Record<CargoCategory, CategoryMeta> = {
  standard: {
    label: '일반 화물',
    shortLabel: '일반',
    color: '#2563EB',
    topColor: '#3B82F6',
    edgeColor: '#1E3A8A',
    badgeBg: '#EFF6FF',
    badgeText: '#1D4ED8',
    ruleSummary: '상단 적재 가능 · 표준 배치',
  },
  fragile: {
    label: '파손주의',
    shortLabel: '파손주의',
    color: '#D97706',
    topColor: '#F59E0B',
    edgeColor: '#78350F',
    badgeBg: '#FFFBEB',
    badgeText: '#B45309',
    ruleSummary: '상단 적재 금지 · 완충 우선',
  },
  heavy: {
    label: '중량물 (바닥전용)',
    shortLabel: '중량물',
    color: '#334155',
    topColor: '#475569',
    edgeColor: '#0F172A',
    badgeBg: '#F1F5F9',
    badgeText: '#1E293B',
    ruleSummary: '화물실 바닥(Y=0) 전용 · 저중심',
  },
  coldChain: {
    label: '콜드체인 (저온)',
    shortLabel: '콜드체인',
    color: '#0891B2',
    topColor: '#06B6D4',
    edgeColor: '#164E63',
    badgeBg: '#ECFEFF',
    badgeText: '#0E7490',
    ruleSummary: '전방 공조구역 선호 · 위험물 격리',
  },
  hazmat: {
    label: '위험물 (DG)',
    shortLabel: '위험물',
    color: '#DC2626',
    topColor: '#EF4444',
    edgeColor: '#7F1D1D',
    badgeBg: '#FEF2F2',
    badgeText: '#B91C1C',
    ruleSummary: '후방 램프 인접 · 콜드체인 40cm 격리',
  },
};
