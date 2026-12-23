import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_REGISTERED_CARGO } from '../engine/presets';
import { AircraftId, CargoItem, DispatchMode, SavedDispatchPlan, SupabaseConfig } from '../engine/types';

const LS_CARGO_KEY = 'aerial_cargo_3d_registered_cargo_v1';
const LS_PLANS_KEY = 'aerial_cargo_3d_saved_plans_v1';
const LS_SUPABASE_CFG_KEY = 'aerial_cargo_3d_supabase_cfg_v1';

let cachedClient: SupabaseClient | null = null;
let cachedCfgSig = '';

export function getSupabaseConfig(): SupabaseConfig | null {
  const envUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (envUrl && envKey) {
    return { url: envUrl.trim(), anonKey: envKey.trim() };
  }
  try {
    const raw = localStorage.getItem(LS_SUPABASE_CFG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SupabaseConfig>;
    if (parsed.url && parsed.anonKey) {
      return { url: parsed.url.trim(), anonKey: parsed.anonKey.trim() };
    }
  } catch {
    return null;
  }
  return null;
}

export function isSupabaseFromEnv(): boolean {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
}

export function saveSupabaseConfig(cfg: SupabaseConfig | null): void {
  cachedClient = null;
  cachedCfgSig = '';
  if (!cfg || !cfg.url.trim() || !cfg.anonKey.trim()) {
    localStorage.removeItem(LS_SUPABASE_CFG_KEY);
    return;
  }
  localStorage.setItem(
    LS_SUPABASE_CFG_KEY,
    JSON.stringify({ url: cfg.url.trim(), anonKey: cfg.anonKey.trim() }),
  );
}

function getClient(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg) return null;
  const sig = `${cfg.url}|${cfg.anonKey}`;
  if (cachedClient && cachedCfgSig === sig) return cachedClient;
  try {
    cachedClient = createClient(cfg.url, cfg.anonKey);
    cachedCfgSig = sig;
    return cachedClient;
  } catch {
    return null;
  }
}

export async function testSupabaseConnection(
  cfg: SupabaseConfig,
): Promise<{ ok: boolean; message: string }> {
  if (!cfg.url.trim().startsWith('https://') || cfg.anonKey.trim().length < 20) {
    return { ok: false, message: '올바른 Supabase Project URL(https://...)과 Anon Key를 입력해 주세요.' };
  }
  try {
    const client = createClient(cfg.url.trim(), cfg.anonKey.trim());
    const { error } = await client.from('cargo_presets').select('id').limit(1);
    if (error) {
      return {
        ok: false,
        message: `테이블 조회 실패: ${error.message} (SQL Editor에서 supabase/schema.sql 실행 여부를 확인하세요.)`,
      };
    }
    return { ok: true, message: 'Supabase 연결 및 cargo_presets 테이블 확인이 완료되었습니다.' };
  } catch (err) {
    return {
      ok: false,
      message: `연결 오류: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function readLocalCargo(): CargoItem[] {
  try {
    const raw = localStorage.getItem(LS_CARGO_KEY);
    if (!raw) return DEFAULT_REGISTERED_CARGO;
    const parsed = JSON.parse(raw) as CargoItem[];
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // ignore corrupt storage
  }
  return DEFAULT_REGISTERED_CARGO;
}

function writeLocalCargo(items: CargoItem[]): void {
  localStorage.setItem(LS_CARGO_KEY, JSON.stringify(items));
}

function readLocalPlans(): SavedDispatchPlan[] {
  try {
    const raw = localStorage.getItem(LS_PLANS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedDispatchPlan[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalPlans(plans: SavedDispatchPlan[]): void {
  localStorage.setItem(LS_PLANS_KEY, JSON.stringify(plans));
}

interface DbCargoRow {
  id: string;
  name: string;
  code: string;
  category: CargoItem['category'];
  length_cm: number;
  width_cm: number;
  height_cm: number;
  weight_kg: number;
  quantity: number;
  allow_rotation: boolean;
  stackable: boolean;
  floor_only: boolean;
  priority: CargoItem['priority'];
  note: string;
}

function toCargoItem(row: DbCargoRow): CargoItem {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    category: row.category,
    lengthCm: Number(row.length_cm),
    widthCm: Number(row.width_cm),
    heightCm: Number(row.height_cm),
    weightKg: Number(row.weight_kg),
    quantity: Number(row.quantity),
    allowRotation: Boolean(row.allow_rotation),
    stackable: Boolean(row.stackable),
    floorOnly: Boolean(row.floor_only),
    priority: row.priority,
    note: row.note || '',
  };
}

function toDbCargoRow(item: CargoItem): DbCargoRow {
  return {
    id: item.id,
    name: item.name,
    code: item.code,
    category: item.category,
    length_cm: item.lengthCm,
    width_cm: item.widthCm,
    height_cm: item.heightCm,
    weight_kg: item.weightKg,
    quantity: item.quantity,
    allow_rotation: item.allowRotation,
    stackable: item.stackable,
    floor_only: item.floorOnly,
    priority: item.priority,
    note: item.note || '',
  };
}

interface DbPlanRow {
  id: string;
  title: string;
  dispatch_mode: DispatchMode;
  primary_aircraft_id: AircraftId;
  sortie_count: number;
  total_items: number;
  placed_items: number;
  total_weight_kg: number;
  volume_utilization_pct: number;
  weight_utilization_pct: number;
  cg_longitudinal_pct: number;
  cg_lateral_offset_cm: number;
  cg_in_envelope: boolean;
  manifest_json: CargoItem[];
  created_at: string;
  updated_at: string;
}

function toPlanItem(row: DbPlanRow): SavedDispatchPlan {
  return {
    id: row.id,
    title: row.title,
    dispatchMode: row.dispatch_mode,
    primaryAircraftId: row.primary_aircraft_id,
    sortieCount: Number(row.sortie_count),
    totalItems: Number(row.total_items),
    placedItems: Number(row.placed_items),
    totalWeightKg: Number(row.total_weight_kg),
    volumeUtilizationPct: Number(row.volume_utilization_pct),
    weightUtilizationPct: Number(row.weight_utilization_pct),
    cgLongitudinalPct: Number(row.cg_longitudinal_pct),
    cgLateralOffsetCm: Number(row.cg_lateral_offset_cm),
    cgInEnvelope: Boolean(row.cg_in_envelope),
    manifest: Array.isArray(row.manifest_json) ? row.manifest_json : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function loadRegisteredCargo(): Promise<{
  items: CargoItem[];
  source: 'supabase' | 'local';
  warning?: string;
}> {
  const client = getClient();
  if (client) {
    try {
      const { data, error } = await client
        .from('cargo_presets')
        .select('*')
        .order('updated_at', { ascending: false });
      if (error) throw error;
      if (data && data.length > 0) {
        const mapped = (data as DbCargoRow[]).map(toCargoItem);
        writeLocalCargo(mapped);
        return { items: mapped, source: 'supabase' };
      }
      // Supabase connected but empty: keep defaults locally
      return { items: readLocalCargo(), source: 'supabase' };
    } catch (err) {
      return {
        items: readLocalCargo(),
        source: 'local',
        warning: `Supabase 조회 실패(로컬 캐시 사용): ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }
  return { items: readLocalCargo(), source: 'local' };
}

export async function saveRegisteredCargo(
  item: CargoItem,
): Promise<{ items: CargoItem[]; source: 'supabase' | 'local'; warning?: string }> {
  const current = readLocalCargo();
  const next = [item, ...current.filter((x) => x.id !== item.id)];
  writeLocalCargo(next);

  const client = getClient();
  if (client) {
    try {
      const { error } = await client
        .from('cargo_presets')
        .upsert({ ...toDbCargoRow(item), updated_at: new Date().toISOString() });
      if (error) throw error;
      return { items: next, source: 'supabase' };
    } catch (err) {
      return {
        items: next,
        source: 'local',
        warning: `로컬에는 저장됨 (Supabase 동기화 실패: ${err instanceof Error ? err.message : String(err)})`,
      };
    }
  }
  return { items: next, source: 'local' };
}

export async function deleteRegisteredCargo(
  id: string,
): Promise<{ items: CargoItem[]; source: 'supabase' | 'local'; warning?: string }> {
  const current = readLocalCargo();
  const next = current.filter((x) => x.id !== id);
  writeLocalCargo(next);

  const client = getClient();
  if (client) {
    try {
      const { error } = await client.from('cargo_presets').delete().eq('id', id);
      if (error) throw error;
      return { items: next, source: 'supabase' };
    } catch (err) {
      return {
        items: next,
        source: 'local',
        warning: `로컬에서 삭제됨 (Supabase 동기화 실패: ${err instanceof Error ? err.message : String(err)})`,
      };
    }
  }
  return { items: next, source: 'local' };
}

export async function loadSavedPlans(): Promise<{
  plans: SavedDispatchPlan[];
  source: 'supabase' | 'local';
  warning?: string;
}> {
  const client = getClient();
  if (client) {
    try {
      const { data, error } = await client
        .from('dispatch_plans')
        .select('*')
        .order('updated_at', { ascending: false });
      if (error) throw error;
      if (data) {
        const mapped = (data as DbPlanRow[]).map(toPlanItem);
        writeLocalPlans(mapped);
        return { plans: mapped, source: 'supabase' };
      }
    } catch (err) {
      return {
        plans: readLocalPlans(),
        source: 'local',
        warning: `Supabase 배정계획 조회 실패: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }
  return { plans: readLocalPlans(), source: 'local' };
}

export async function saveDispatchPlan(
  plan: SavedDispatchPlan,
): Promise<{ plans: SavedDispatchPlan[]; source: 'supabase' | 'local'; warning?: string }> {
  const current = readLocalPlans();
  const next = [plan, ...current.filter((x) => x.id !== plan.id)];
  writeLocalPlans(next);

  const client = getClient();
  if (client) {
    try {
      const { error } = await client.from('dispatch_plans').upsert({
        id: plan.id,
        title: plan.title,
        dispatch_mode: plan.dispatchMode,
        primary_aircraft_id: plan.primaryAircraftId,
        sortie_count: plan.sortieCount,
        total_items: plan.totalItems,
        placed_items: plan.placedItems,
        total_weight_kg: plan.totalWeightKg,
        volume_utilization_pct: plan.volumeUtilizationPct,
        weight_utilization_pct: plan.weightUtilizationPct,
        cg_longitudinal_pct: plan.cgLongitudinalPct,
        cg_lateral_offset_cm: plan.cgLateralOffsetCm,
        cg_in_envelope: plan.cgInEnvelope,
        manifest_json: plan.manifest,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      return { plans: next, source: 'supabase' };
    } catch (err) {
      return {
        plans: next,
        source: 'local',
        warning: `로컬에는 저장됨 (Supabase 동기화 실패: ${err instanceof Error ? err.message : String(err)})`,
      };
    }
  }
  return { plans: next, source: 'local' };
}

export async function deleteDispatchPlan(
  id: string,
): Promise<{ plans: SavedDispatchPlan[]; source: 'supabase' | 'local'; warning?: string }> {
  const current = readLocalPlans();
  const next = current.filter((x) => x.id !== id);
  writeLocalPlans(next);

  const client = getClient();
  if (client) {
    try {
      const { error } = await client.from('dispatch_plans').delete().eq('id', id);
      if (error) throw error;
      return { plans: next, source: 'supabase' };
    } catch (err) {
      return {
        plans: next,
        source: 'local',
        warning: `로컬에서 삭제됨 (Supabase 동기화 실패: ${err instanceof Error ? err.message : String(err)})`,
      };
    }
  }
  return { plans: next, source: 'local' };
}

export function exportBackupJson(): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      registeredCargo: readLocalCargo(),
      savedPlans: readLocalPlans(),
    },
    null,
    2,
  );
}

export function importBackupJson(jsonText: string): {
  registeredCargo: CargoItem[];
  savedPlans: SavedDispatchPlan[];
} {
  const parsed = JSON.parse(jsonText) as {
    registeredCargo?: CargoItem[];
    savedPlans?: SavedDispatchPlan[];
  };
  const cargo = Array.isArray(parsed.registeredCargo) ? parsed.registeredCargo : readLocalCargo();
  const plans = Array.isArray(parsed.savedPlans) ? parsed.savedPlans : readLocalPlans();
  writeLocalCargo(cargo);
  writeLocalPlans(plans);
  return { registeredCargo: cargo, savedPlans: plans };
}

export const SUPABASE_SCHEMA_SQL = `-- 3D 공중 화물수송 및 적재 최적화 체계 — Supabase SQL 스키마
create table if not exists public.cargo_presets (
  id text primary key,
  name text not null,
  code text not null,
  category text not null check (category in ('standard','fragile','heavy','coldChain','hazmat')),
  length_cm numeric(8,2) not null,
  width_cm numeric(8,2) not null,
  height_cm numeric(8,2) not null,
  weight_kg numeric(10,2) not null,
  quantity integer not null default 1,
  allow_rotation boolean not null default true,
  stackable boolean not null default true,
  floor_only boolean not null default false,
  priority text not null default 'normal',
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dispatch_plans (
  id text primary key,
  title text not null,
  dispatch_mode text not null,
  primary_aircraft_id text not null,
  sortie_count integer not null default 1,
  total_items integer not null,
  placed_items integer not null,
  total_weight_kg numeric(12,2) not null default 0,
  volume_utilization_pct numeric(5,2) not null default 0,
  weight_utilization_pct numeric(5,2) not null default 0,
  cg_longitudinal_pct numeric(5,2) not null default 50,
  cg_lateral_offset_cm numeric(8,2) not null default 0,
  cg_in_envelope boolean not null default true,
  manifest_json jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.cargo_presets enable row level security;
alter table public.dispatch_plans enable row level security;
create policy "Allow anon read write cargo_presets" on public.cargo_presets for all using (true) with check (true);
create policy "Allow anon read write dispatch_plans" on public.dispatch_plans for all using (true) with check (true);`;
