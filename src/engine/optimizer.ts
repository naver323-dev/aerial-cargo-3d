import { AIRCRAFT_FLEET } from './fleet';
import {
  AircraftPackResult,
  AircraftSpec,
  CargoCategory,
  CargoItem,
  CargoPriority,
  DispatchOptimizationResult,
  FleetSortie,
  PlacedCargoUnit,
  UnplacedCargoUnit,
} from './types';

interface ExpandedUnit {
  unitId: string;
  sourceItemId: string;
  copyIndex: number;
  code: string;
  name: string;
  category: CargoCategory;
  priority: CargoPriority;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightKg: number;
  allowRotation: boolean;
  stackable: boolean;
  floorOnly: boolean;
  note?: string;
}

const MAX_EXPANDED_UNITS = 200;
const EPS = 0.05;
const HAZMAT_COLD_SEPARATION_CM = 40;
const MIN_SUPPORT_RATIO = 0.75;

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function expandCargoList(cargoList: CargoItem[]): ExpandedUnit[] {
  const units: ExpandedUnit[] = [];
  for (const item of cargoList) {
    const qty = Math.max(1, Math.min(50, Math.floor(item.quantity || 1)));
    for (let i = 0; i < qty; i += 1) {
      if (units.length >= MAX_EXPANDED_UNITS) return units;
      units.push({
        unitId: `${item.id}#${i + 1}`,
        sourceItemId: item.id,
        copyIndex: i + 1,
        code: item.code.trim() || 'CARGO',
        name: item.name.trim() || '화물',
        category: item.category,
        priority: item.priority,
        lengthCm: Math.max(10, Number(item.lengthCm) || 100),
        widthCm: Math.max(10, Number(item.widthCm) || 100),
        heightCm: Math.max(10, Number(item.heightCm) || 100),
        weightKg: Math.max(1, Number(item.weightKg) || 100),
        allowRotation: Boolean(item.allowRotation),
        stackable: Boolean(item.stackable),
        floorOnly: Boolean(item.floorOnly || item.category === 'heavy'),
        note: item.note,
      });
    }
  }
  return units;
}

function getFeasibleOrientations(
  unit: ExpandedUnit,
  aircraft: AircraftSpec,
): { options: Array<{ dx: number; dy: number; dz: number; rotated: boolean }>; failReason?: string } {
  const candidates: Array<{ dx: number; dy: number; dz: number; rotated: boolean }> = [
    { dx: unit.lengthCm, dy: unit.heightCm, dz: unit.widthCm, rotated: false },
  ];
  if (unit.allowRotation && Math.abs(unit.lengthCm - unit.widthCm) > EPS) {
    candidates.push({ dx: unit.widthCm, dy: unit.heightCm, dz: unit.lengthCm, rotated: true });
  }

  const valid = candidates.filter((o) => {
    const fitsHold =
      o.dx <= aircraft.hold.lengthCm + EPS &&
      o.dy <= aircraft.hold.heightCm + EPS &&
      o.dz <= aircraft.hold.widthCm + EPS;
    const fitsDoor = o.dy <= aircraft.door.heightCm + EPS && o.dz <= aircraft.door.widthCm + EPS;
    return fitsHold && fitsDoor;
  });

  if (valid.length > 0) {
    return { options: valid };
  }

  // Determine exact human-readable Korean rejection reason
  const h = unit.heightCm;
  if (h > aircraft.door.heightCm + EPS) {
    return { options: [], failReason: `출입문 높이 초과 (${Math.round(h)} > ${aircraft.door.heightCm}cm)` };
  }
  if (h > aircraft.hold.heightCm + EPS) {
    return { options: [], failReason: `화물실 높이 초과 (${Math.round(h)} > ${aircraft.hold.heightCm}cm)` };
  }
  const minHorizontal = unit.allowRotation ? Math.min(unit.lengthCm, unit.widthCm) : unit.widthCm;
  if (minHorizontal > aircraft.door.widthCm + EPS) {
    return {
      options: [],
      failReason: `출입문 폭 초과 (${Math.round(minHorizontal)} > ${aircraft.door.widthCm}cm)`,
    };
  }
  if (minHorizontal > aircraft.hold.widthCm + EPS) {
    return {
      options: [],
      failReason: `화물실 폭 초과 (${Math.round(minHorizontal)} > ${aircraft.hold.widthCm}cm)`,
    };
  }
  return {
    options: [],
    failReason: `화물실 길이 초과 (${Math.round(unit.lengthCm)} > ${aircraft.hold.lengthCm}cm)`,
  };
}

function unitLayerTier(u: ExpandedUnit): number {
  if (u.floorOnly || u.category === 'heavy') return 0;
  if (u.category === 'fragile' || !u.stackable) return 2;
  return 1;
}

function sortUnitsForPacking(units: ExpandedUnit[]): ExpandedUnit[] {
  return [...units].sort((a, b) => {
    // 1. Structural floor tier first so heavy/floorOnly anchors claim the deck near CG
    const ta = unitLayerTier(a);
    const tb = unitLayerTier(b);
    if (ta !== tb) return ta - tb;

    // 2. Priority urgent before normal within structural tier
    if (a.priority !== b.priority) return a.priority === 'urgent' ? -1 : 1;

    // 3. Volume descending
    const va = a.lengthCm * a.widthCm * a.heightCm;
    const vb = b.lengthCm * b.widthCm * b.heightCm;
    if (Math.abs(vb - va) > 100) return vb - va;

    // 4. Weight descending
    return b.weightKg - a.weightKg;
  });
}

function boxesOverlap3D(
  ax: number,
  ay: number,
  az: number,
  adx: number,
  ady: number,
  adz: number,
  b: PlacedCargoUnit,
): boolean {
  return (
    ax < b.x + b.dx - EPS &&
    ax + adx > b.x + EPS &&
    ay < b.y + b.dy - EPS &&
    ay + ady > b.y + EPS &&
    az < b.z + b.dz - EPS &&
    az + adz > b.z + EPS
  );
}

function boxGap3D(
  ax: number,
  ay: number,
  az: number,
  adx: number,
  ady: number,
  adz: number,
  b: PlacedCargoUnit,
): number {
  const gapX = Math.max(0, Math.max(b.x - (ax + adx), ax - (b.x + b.dx)));
  const gapY = Math.max(0, Math.max(b.y - (ay + ady), ay - (b.y + b.dy)));
  const gapZ = Math.max(0, Math.max(b.z - (az + adz), az - (b.z + b.dz)));
  return Math.sqrt(gapX * gapX + gapY * gapY + gapZ * gapZ);
}

function checkSupport(
  x: number,
  y: number,
  z: number,
  dx: number,
  dz: number,
  unitWeightKg: number,
  placed: PlacedCargoUnit[],
): { ok: boolean; ratio: number } {
  if (y <= EPS) {
    return { ok: true, ratio: 1 };
  }

  const baseArea = dx * dz;
  if (baseArea <= 0) return { ok: false, ratio: 0 };

  let supportedArea = 0;
  let supportingWeight = 0;
  let centerSupported = false;
  const cx = x + dx / 2;
  const cz = z + dz / 2;

  for (const b of placed) {
    // Must be directly beneath (b top == y)
    if (Math.abs(b.y + b.dy - y) > 1.0) continue;

    const ix = Math.max(0, Math.min(x + dx, b.x + b.dx) - Math.max(x, b.x));
    const iz = Math.max(0, Math.min(z + dz, b.z + b.dz) - Math.max(z, b.z));
    if (ix <= EPS || iz <= EPS) continue;

    // Never stack on top of fragile or non-stackable cargo
    if (!b.stackable || b.category === 'fragile') {
      return { ok: false, ratio: 0 };
    }

    const overlapArea = ix * iz;
    supportedArea += overlapArea;
    supportingWeight += b.weightKg * (overlapArea / (b.dx * b.dz));

    if (cx >= b.x - EPS && cx <= b.x + b.dx + EPS && cz >= b.z - EPS && cz <= b.z + b.dz + EPS) {
      centerSupported = true;
    }
  }

  const ratio = supportedArea / baseArea;
  if (ratio < MIN_SUPPORT_RATIO) return { ok: false, ratio };
  if (!centerSupported) return { ok: false, ratio };
  // Prevent heavy cargo crushing light underlying cartons
  if (unitWeightKg > supportingWeight * 1.25 + 150) return { ok: false, ratio };

  return { ok: true, ratio: Math.min(1, ratio) };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dedupeCandidates(
  points: Array<{ x: number; y: number; z: number }>,
  hold: AircraftSpec['hold'],
  dx: number,
  dy: number,
  dz: number,
): Array<{ x: number; y: number; z: number }> {
  const maxX = hold.lengthCm - dx;
  const maxY = hold.heightCm - dy;
  const maxZ = hold.widthCm - dz;
  if (maxX < -EPS || maxY < -EPS || maxZ < -EPS) return [];

  const seen = new Set<string>();
  const out: Array<{ x: number; y: number; z: number }> = [];
  for (const pt of points) {
    const cx = clamp(pt.x, 0, Math.max(0, maxX));
    const cy = clamp(pt.y, 0, Math.max(0, maxY));
    const cz = clamp(pt.z, 0, Math.max(0, maxZ));
    // Quantize to 0.5cm buckets to keep search deterministic and fast
    const key = `${Math.round(cx * 2)}:${Math.round(cy * 2)}:${Math.round(cz * 2)}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ x: cx, y: cy, z: cz });
    }
  }
  return out;
}

function computeLoadingSequence(placed: PlacedCargoUnit[], doorPosition: AircraftSpec['door']['position']): void {
  // Floor-first (Y asc), then deepest-from-door loaded first
  const ordered = [...placed].sort((a, b) => {
    if (Math.abs(a.y - b.y) > 2) return a.y - b.y;
    const aCenter = a.x + a.dx / 2;
    const bCenter = b.x + b.dx / 2;
    if (doorPosition === 'rear') {
      // Loaded from tail: nose (low X) loaded first
      if (Math.abs(aCenter - bCenter) > 5) return aCenter - bCenter;
    } else if (doorPosition === 'nose_and_rear') {
      // Center loaded first moving outward
      if (Math.abs(aCenter - bCenter) > 5) return aCenter - bCenter;
    } else {
      // Side door: furthest from door / front-to-back order
      if (Math.abs(aCenter - bCenter) > 5) return aCenter - bCenter;
    }
    // Same longitudinal bay: center out or port-to-starboard
    return a.z - b.z;
  });

  ordered.forEach((u, idx) => {
    u.sequence = idx + 1;
  });
}

function packUnitsIntoAircraft(
  aircraft: AircraftSpec,
  units: ExpandedUnit[],
  allUnitCountOverride?: number,
): AircraftPackResult {
  const hold = aircraft.hold;
  const xTargetPct = (aircraft.cgMinPct + aircraft.cgMaxPct) / 2;
  const xTargetCm = (xTargetPct / 100) * hold.lengthCm;
  const zCenterCm = hold.widthCm / 2;
  const cgLateralLimitCm = round1(hold.widthCm * 0.08);

  const sorted = sortUnitsForPacking(units);
  const placed: PlacedCargoUnit[] = [];
  const unplaced: UnplacedCargoUnit[] = [];

  let sumW = 0;
  let sumWX = 0;
  let sumWY = 0;
  let sumWZ = 0;

  for (const unit of sorted) {
    // 1. Payload weight limit check
    if (sumW + unit.weightKg > aircraft.maxPayloadKg + EPS) {
      unplaced.push({
        unitId: unit.unitId,
        sourceItemId: unit.sourceItemId,
        code: unit.code,
        name: unit.name,
        category: unit.category,
        weightKg: unit.weightKg,
        lengthCm: unit.lengthCm,
        widthCm: unit.widthCm,
        heightCm: unit.heightCm,
        reason: `최대 탑재중량 초과 (잔여 ${Math.max(0, Math.round(aircraft.maxPayloadKg - sumW)).toLocaleString()}kg)`,
      });
      continue;
    }

    // 2. Orientation & door/hold feasibility check
    const orientRes = getFeasibleOrientations(unit, aircraft);
    if (orientRes.options.length === 0) {
      unplaced.push({
        unitId: unit.unitId,
        sourceItemId: unit.sourceItemId,
        code: unit.code,
        name: unit.name,
        category: unit.category,
        weightKg: unit.weightKg,
        lengthCm: unit.lengthCm,
        widthCm: unit.widthCm,
        heightCm: unit.heightCm,
        reason: orientRes.failReason ?? '화물실 규격 초과',
      });
      continue;
    }

    let bestPlacement: {
      x: number;
      y: number;
      z: number;
      dx: number;
      dy: number;
      dz: number;
      rotated: boolean;
      supportRatio: number;
      score: number;
    } | null = null;

    // 3. Evaluate candidate anchors across feasible orientations
    for (const ori of orientRes.options) {
      const { dx, dy, dz, rotated } = ori;
      const rawPoints: Array<{ x: number; y: number; z: number }> = [];

      // Centerline ideal CG anchor (also forward bias for coldChain, aft bias for hazmat)
      const zoneBiasX =
        unit.category === 'coldChain'
          ? Math.max(0.2 * hold.lengthCm, xTargetCm - 0.16 * hold.lengthCm)
          : unit.category === 'hazmat'
            ? Math.min(0.82 * hold.lengthCm, xTargetCm + 0.18 * hold.lengthCm)
            : xTargetCm;

      rawPoints.push({ x: zoneBiasX - dx / 2, y: 0, z: zCenterCm - dz / 2 });
      rawPoints.push({ x: xTargetCm - dx / 2, y: 0, z: zCenterCm - dz / 2 });
      // Also port/starboard symmetric floor anchors around CG
      rawPoints.push({ x: xTargetCm - dx / 2, y: 0, z: Math.max(0, zCenterCm - dz - 2) });
      rawPoints.push({ x: xTargetCm - dx / 2, y: 0, z: Math.min(hold.widthCm - dz, zCenterCm + 2) });

      // Dynamic CG-counterbalance anchor: mirror current imbalance around target
      if (sumW > 0) {
        const curCgX = sumWX / sumW;
        const curCgZ = sumWZ / sumW;
        const idealX = ((sumW + unit.weightKg) * xTargetCm - sumWX) / unit.weightKg - dx / 2;
        const idealZ = ((sumW + unit.weightKg) * zCenterCm - sumWZ) / unit.weightKg - dz / 2;
        rawPoints.push({ x: idealX, y: 0, z: idealZ });
        if (curCgX > xTargetCm + 15) {
          rawPoints.push({ x: Math.max(0, xTargetCm - hold.lengthCm * 0.28 - dx / 2), y: 0, z: zCenterCm - dz / 2 });
        } else if (curCgX < xTargetCm - 15) {
          rawPoints.push({ x: xTargetCm + hold.lengthCm * 0.22 - dx / 2, y: 0, z: zCenterCm - dz / 2 });
        }
        if (curCgZ > zCenterCm + 10) {
          rawPoints.push({ x: xTargetCm - dx / 2, y: 0, z: Math.max(0, zCenterCm - dz - 4) });
        } else if (curCgZ < zCenterCm - 10) {
          rawPoints.push({ x: xTargetCm - dx / 2, y: 0, z: Math.min(hold.widthCm - dz, zCenterCm + 4) });
        }
      }

      // Adjacency points from already-placed cargo
      const gap = 3; // 3cm tie-down clearance margin
      for (const b of placed) {
        // Adjacent along ±X (on floor y=0 and matching y)
        rawPoints.push({ x: b.x + b.dx + gap, y: 0, z: b.z });
        rawPoints.push({ x: b.x - dx - gap, y: 0, z: b.z });
        rawPoints.push({ x: b.x + b.dx + gap, y: 0, z: zCenterCm - dz / 2 });
        rawPoints.push({ x: b.x - dx - gap, y: 0, z: zCenterCm - dz / 2 });
        // Adjacent along ±Z
        rawPoints.push({ x: b.x, y: 0, z: b.z + b.dz + gap });
        rawPoints.push({ x: b.x, y: 0, z: b.z - dz - gap });

        // Top stacking candidate (+Y) only if allowed
        if (!unit.floorOnly && unit.category !== 'heavy' && b.stackable && b.category !== 'fragile') {
          rawPoints.push({ x: b.x, y: b.y + b.dy, z: b.z });
          rawPoints.push({
            x: b.x + (b.dx - dx) / 2,
            y: b.y + b.dy,
            z: b.z + (b.dz - dz) / 2,
          });
        }
      }

      // Hazmat extra spacing anchors when coldChain already exists
      if (unit.category === 'hazmat') {
        for (const b of placed) {
          if (b.category === 'coldChain') {
            rawPoints.push({ x: b.x + b.dx + HAZMAT_COLD_SEPARATION_CM + 4, y: 0, z: b.z });
            rawPoints.push({ x: b.x - dx - HAZMAT_COLD_SEPARATION_CM - 4, y: 0, z: b.z });
          }
        }
      } else if (unit.category === 'coldChain') {
        for (const b of placed) {
          if (b.category === 'hazmat') {
            rawPoints.push({ x: b.x - dx - HAZMAT_COLD_SEPARATION_CM - 4, y: 0, z: b.z });
          }
        }
      }

      const candidates = dedupeCandidates(rawPoints, hold, dx, dy, dz);

      for (const cand of candidates) {
        const { x, y, z } = cand;
        if (unit.floorOnly && y > EPS) continue;

        // Bounds check
        if (x < -EPS || y < -EPS || z < -EPS) continue;
        if (x + dx > hold.lengthCm + EPS || y + dy > hold.heightCm + EPS || z + dz > hold.widthCm + EPS) {
          continue;
        }

        // Overlap & hazmat/coldChain separation check
        let invalid = false;
        for (const b of placed) {
          if (boxesOverlap3D(x, y, z, dx, dy, dz, b)) {
            invalid = true;
            break;
          }
          const isSeparatedPair =
            (unit.category === 'hazmat' && b.category === 'coldChain') ||
            (unit.category === 'coldChain' && b.category === 'hazmat');
          if (isSeparatedPair && boxGap3D(x, y, z, dx, dy, dz, b) < HAZMAT_COLD_SEPARATION_CM - EPS) {
            invalid = true;
            break;
          }
        }
        if (invalid) continue;

        // Physical gravity support check
        const support = checkSupport(x, y, z, dx, dz, unit.weightKg, placed);
        if (!support.ok) continue;

        // Multi-objective aviation score (lower is better)
        const newW = sumW + unit.weightKg;
        const newCgX = (sumWX + unit.weightKg * (x + dx / 2)) / newW;
        const newCgZ = (sumWZ + unit.weightKg * (z + dz / 2)) / newW;
        const newCgPct = (newCgX / hold.lengthCm) * 100;
        const latOffset = Math.abs(newCgZ - zCenterCm);

        const targetDevPct = Math.abs(newCgPct - xTargetPct);
        let lonPenalty = targetDevPct * 6.5;
        if (newCgPct < aircraft.cgMinPct) {
          lonPenalty += 220 + (aircraft.cgMinPct - newCgPct) * 35;
        } else if (newCgPct > aircraft.cgMaxPct) {
          lonPenalty += 220 + (newCgPct - aircraft.cgMaxPct) * 35;
        }

        const latRatio = latOffset / Math.max(1, cgLateralLimitCm);
        let latPenalty = latRatio * 24;
        if (latOffset > cgLateralLimitCm) {
          latPenalty += 120 + (latOffset - cgLateralLimitCm) * 5;
        }

        // Low center of gravity (height penalty) & spread compactness
        const heightPenalty = (y / hold.heightCm) * (unit.weightKg > 1500 ? 48 : 16);
        const boxCenterDistX = Math.abs(x + dx / 2 - xTargetCm) / hold.lengthCm;
        const boxCenterDistZ = Math.abs(z + dz / 2 - zCenterCm) / hold.widthCm;
        const compactPenalty = boxCenterDistX * 14 + boxCenterDistZ * 10;

        // Mild zone affinity: coldChain slightly forward, hazmat slightly aft
        let zonePenalty = 0;
        if (unit.category === 'coldChain') {
          zonePenalty = (x + dx / 2) / hold.lengthCm > 0.6 ? 12 : 0;
        } else if (unit.category === 'hazmat') {
          zonePenalty = (x + dx / 2) / hold.lengthCm < 0.4 ? 12 : 0;
        }

        // Prefer unrotated slightly on ties
        const rotPenalty = rotated ? 0.5 : 0;

        const score = lonPenalty + latPenalty + heightPenalty + compactPenalty + zonePenalty + rotPenalty;

        if (!bestPlacement || score < bestPlacement.score) {
          bestPlacement = {
            x: round1(x),
            y: round1(y),
            z: round1(z),
            dx: round1(dx),
            dy: round1(dy),
            dz: round1(dz),
            rotated,
            supportRatio: round2(support.ratio),
            score,
          };
        }
      }
    }

    if (bestPlacement) {
      const placedUnit: PlacedCargoUnit = {
        unitId: unit.unitId,
        sourceItemId: unit.sourceItemId,
        copyIndex: unit.copyIndex,
        code: unit.code,
        name: unit.name,
        category: unit.category,
        priority: unit.priority,
        x: bestPlacement.x,
        y: bestPlacement.y,
        z: bestPlacement.z,
        dx: bestPlacement.dx,
        dy: bestPlacement.dy,
        dz: bestPlacement.dz,
        origLengthCm: unit.lengthCm,
        origWidthCm: unit.widthCm,
        origHeightCm: unit.heightCm,
        weightKg: unit.weightKg,
        rotated: bestPlacement.rotated,
        stackable: unit.stackable,
        floorOnly: unit.floorOnly,
        supportRatio: bestPlacement.supportRatio,
        sequence: 0,
        note: unit.note,
      };
      placed.push(placedUnit);
      sumW += unit.weightKg;
      sumWX += unit.weightKg * (bestPlacement.x + bestPlacement.dx / 2);
      sumWY += unit.weightKg * (bestPlacement.y + bestPlacement.dy / 2);
      sumWZ += unit.weightKg * (bestPlacement.z + bestPlacement.dz / 2);
    } else {
      unplaced.push({
        unitId: unit.unitId,
        sourceItemId: unit.sourceItemId,
        code: unit.code,
        name: unit.name,
        category: unit.category,
        weightKg: unit.weightKg,
        lengthCm: unit.lengthCm,
        widthCm: unit.widthCm,
        heightCm: unit.heightCm,
        reason: '적재 공간 및 지지면 부족 (격리/바닥전용 제약 포함)',
      });
    }
  }

  computeLoadingSequence(placed, aircraft.door.position);

  const totalInputUnits = allUnitCountOverride ?? units.length;
  const totalWeightKg = units.reduce((acc, u) => acc + u.weightKg, 0);
  const totalVolumeM3 = units.reduce(
    (acc, u) => acc + (u.lengthCm * u.widthCm * u.heightCm) / 1_000_000,
    0,
  );
  const holdVolumeM3 = (hold.lengthCm * hold.widthCm * hold.heightCm) / 1_000_000;
  const placedVolumeM3 = placed.reduce((acc, u) => acc + (u.dx * u.dy * u.dz) / 1_000_000, 0);

  const cgXCm = sumW > 0 ? round1(sumWX / sumW) : round1(xTargetCm);
  const cgYCm = sumW > 0 ? round1(sumWY / sumW) : 0;
  const cgZCm = sumW > 0 ? round1(sumWZ / sumW) : round1(zCenterCm);
  const cgLongitudinalPct = round1((cgXCm / hold.lengthCm) * 100);
  const cgLateralOffsetCm = round1(cgZCm - zCenterCm);

  const cgLonInEnvelope =
    placed.length === 0 || (cgLongitudinalPct >= aircraft.cgMinPct && cgLongitudinalPct <= aircraft.cgMaxPct);
  const cgLatInEnvelope = placed.length === 0 || Math.abs(cgLateralOffsetCm) <= cgLateralLimitCm + EPS;
  const cgInEnvelope = cgLonInEnvelope && cgLatInEnvelope;

  const allPlaced = unplaced.length === 0 && placed.length > 0;
  const feasible = allPlaced && cgInEnvelope;

  const warnings: string[] = [];
  if (placed.length > 0 && !cgLonInEnvelope) {
    warnings.push(
      `종방향 무게중심(${cgLongitudinalPct}%)이 허용 구간(${aircraft.cgMinPct}~${aircraft.cgMaxPct}%)을 벗어났습니다.`,
    );
  }
  if (placed.length > 0 && !cgLatInEnvelope) {
    warnings.push(
      `횡방향 편차(${cgLateralOffsetCm > 0 ? '+' : ''}${cgLateralOffsetCm}cm)가 좌우 안전 한계(±${cgLateralLimitCm}cm)를 초과했습니다.`,
    );
  }
  if (unplaced.length > 0) {
    warnings.push(`${unplaced.length}개 화물을 적재하지 못했습니다.`);
  }

  let primaryFailureReason: string | null = null;
  if (unplaced.length > 0) {
    primaryFailureReason = unplaced[0].reason;
  } else if (!cgLonInEnvelope) {
    primaryFailureReason = `종방향 무게중심 이탈 (${cgLongitudinalPct}%)`;
  } else if (!cgLatInEnvelope) {
    primaryFailureReason = `횡방향 편차 초과 (±${Math.abs(cgLateralOffsetCm)}cm)`;
  }

  const weightUtilizationPct = round1(Math.min(100, (sumW / aircraft.maxPayloadKg) * 100));
  const volumeUtilizationPct = round1(Math.min(100, (placedVolumeM3 / holdVolumeM3) * 100));

  // Composite suitability score (0..100) for ranking display
  const placedRatio = units.length > 0 ? placed.length / units.length : 0;
  const cgLonPenalty = Math.abs(cgLongitudinalPct - xTargetPct) * 2.2;
  const cgLatPenalty = (Math.abs(cgLateralOffsetCm) / Math.max(1, cgLateralLimitCm)) * 12;
  const efficiencyBonus = Math.min(20, (weightUtilizationPct * 0.14 + volumeUtilizationPct * 0.14));
  const rightSizingPenalty = Math.min(22, Math.max(0, (aircraft.costIndex - 1) * 1.4));
  let suitabilityScore = placedRatio * 75 + efficiencyBonus - cgLonPenalty - cgLatPenalty - rightSizingPenalty;
  if (feasible) suitabilityScore += 18;
  else if (!allPlaced) suitabilityScore -= 18;
  else if (!cgInEnvelope) suitabilityScore -= 10;
  suitabilityScore = Math.round(clamp(suitabilityScore, 0, 100));

  return {
    aircraft,
    placedUnits: placed,
    unplacedUnits: unplaced,
    totalInputUnits,
    placedCount: placed.length,
    totalWeightKg: round1(totalWeightKg),
    placedWeightKg: round1(sumW),
    totalVolumeM3: round2(totalVolumeM3),
    holdVolumeM3: round2(holdVolumeM3),
    placedVolumeM3: round2(placedVolumeM3),
    weightUtilizationPct,
    volumeUtilizationPct,
    cgXCm,
    cgYCm,
    cgZCm,
    cgLongitudinalPct,
    cgLateralOffsetCm,
    cgLateralLimitCm,
    cgLonInEnvelope,
    cgLatInEnvelope,
    cgInEnvelope,
    allPlaced,
    feasible,
    primaryFailureReason,
    suitabilityScore,
    warnings,
  };
}

export function packAircraft(aircraft: AircraftSpec, cargoList: CargoItem[]): AircraftPackResult {
  const units = expandCargoList(cargoList);
  return packUnitsIntoAircraft(aircraft, units, units.length);
}

function buildFleetSorties(units: ExpandedUnit[]): {
  sorties: FleetSortie[];
  unplaced: UnplacedCargoUnit[];
} {
  let remaining = [...units];
  const sorties: FleetSortie[] = [];
  const maxSorties = 12;

  while (remaining.length > 0 && sorties.length < maxSorties) {
    // 1. Check if remaining fits into ANY single aircraft (tail downsizing!)
    const singleFeasible = AIRCRAFT_FLEET.map((ac) => packUnitsIntoAircraft(ac, remaining, remaining.length))
      .filter((r) => r.allPlaced && r.placedCount > 0)
      .sort((a, b) => {
        if (a.cgInEnvelope !== b.cgInEnvelope) return a.cgInEnvelope ? -1 : 1;
        return a.aircraft.costIndex - b.aircraft.costIndex;
      });

    if (singleFeasible.length > 0) {
      const chosen = singleFeasible[0];
      sorties.push({ sortieNumber: sorties.length + 1, pack: chosen });
      const placedIds = new Set(chosen.placedUnits.map((u) => u.unitId));
      remaining = remaining.filter((u) => !placedIds.has(u.unitId));
      break;
    }

    // 2. Otherwise pick the best cost-effective weight/count carrier for this sortie
    const trials = AIRCRAFT_FLEET.map((ac) => packUnitsIntoAircraft(ac, remaining, remaining.length)).filter(
      (r) => r.placedCount > 0,
    );

    if (trials.length === 0) {
      break;
    }

    trials.sort((a, b) => {
      // Score by payload carried per unit cost, strongly favoring CG-valid sorties
      const aRatio = a.placedWeightKg / a.aircraft.costIndex;
      const bRatio = b.placedWeightKg / b.aircraft.costIndex;
      if (Math.abs(b.placedWeightKg - a.placedWeightKg) > 2000) {
        // Favor higher absolute throughput when remaining is large so sorties stay compact
        const aScore = a.placedWeightKg * 0.72 + aRatio * 2.2 + (a.cgInEnvelope ? 5000 : 0);
        const bScore = b.placedWeightKg * 0.72 + bRatio * 2.2 + (b.cgInEnvelope ? 5000 : 0);
        return bScore - aScore;
      }
      if (a.cgInEnvelope !== b.cgInEnvelope) return a.cgInEnvelope ? -1 : 1;
      return a.aircraft.costIndex - b.aircraft.costIndex;
    });

    const best = trials[0];
    sorties.push({ sortieNumber: sorties.length + 1, pack: best });
    const placedIds = new Set(best.placedUnits.map((u) => u.unitId));
    remaining = remaining.filter((u) => !placedIds.has(u.unitId));
  }

  const unplaced: UnplacedCargoUnit[] = remaining.map((u) => ({
    unitId: u.unitId,
    sourceItemId: u.sourceItemId,
    code: u.code,
    name: u.name,
    category: u.category,
    weightKg: u.weightKg,
    lengthCm: u.lengthCm,
    widthCm: u.widthCm,
    heightCm: u.heightCm,
    reason: '최대 수송기(An-124) 규격 또는 편대 한계 초과',
  }));

  return { sorties, unplaced };
}

export function optimizeDispatch(cargoList: CargoItem[]): DispatchOptimizationResult {
  const units = expandCargoList(cargoList);
  const evaluations = AIRCRAFT_FLEET.map((ac) => packUnitsIntoAircraft(ac, units, units.length));

  const feasibleSingles = evaluations
    .filter((r) => r.feasible)
    .sort((a, b) => {
      if (a.aircraft.costIndex !== b.aircraft.costIndex) {
        return a.aircraft.costIndex - b.aircraft.costIndex;
      }
      return b.suitabilityScore - a.suitabilityScore;
    });

  let recommendedSingle: AircraftPackResult;
  if (feasibleSingles.length > 0) {
    recommendedSingle = feasibleSingles[0];
  } else {
    // Fallback: prioritize allPlaced first, then most placed items, then lowest cost
    recommendedSingle = [...evaluations].sort((a, b) => {
      if (a.allPlaced !== b.allPlaced) return a.allPlaced ? -1 : 1;
      if (a.placedCount !== b.placedCount) return b.placedCount - a.placedCount;
      if (a.cgInEnvelope !== b.cgInEnvelope) return a.cgInEnvelope ? -1 : 1;
      return a.aircraft.costIndex - b.aircraft.costIndex;
    })[0];
  }

  const { sorties, unplaced } = buildFleetSorties(units);
  const fleetTotalPlaced = sorties.reduce((acc, s) => acc + s.pack.placedCount, 0);
  const fleetTotalCostIndex = round1(sorties.reduce((acc, s) => acc + s.pack.aircraft.costIndex, 0));

  const totalWeightKg = round1(units.reduce((acc, u) => acc + u.weightKg, 0));
  const totalVolumeM3 = round2(
    units.reduce((acc, u) => acc + (u.lengthCm * u.widthCm * u.heightCm) / 1_000_000, 0),
  );
  const maxDimensionCm = units.reduce(
    (acc, u) => Math.max(acc, u.lengthCm, u.widthCm, u.heightCm),
    0,
  );
  const maxHeightCm = units.reduce((acc, u) => Math.max(acc, u.heightCm), 0);

  return {
    evaluations,
    recommendedSingle,
    hasFeasibleSingle: feasibleSingles.length > 0,
    fleetSorties: sorties,
    fleetTotalPlaced,
    fleetTotalUnits: units.length,
    fleetTotalCostIndex,
    fleetAllPlaced: unplaced.length === 0 && units.length > 0,
    fleetUnplacedUnits: unplaced,
    inputSummary: {
      totalLineItems: cargoList.length,
      totalUnits: units.length,
      totalWeightKg,
      totalVolumeM3,
      maxDimensionCm,
      maxHeightCm,
    },
  };
}
