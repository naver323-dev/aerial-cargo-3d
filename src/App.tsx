import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  Database,
  FolderOpen,
  Layers,
  Minus,
  Package,
  Plane,
  Plus,
  Scale,
  Trash2,
  X,
} from 'lucide-react';
import { CargoHold3D } from './components/CargoHold3D';
import { StorageConfigModal } from './components/StorageConfigModal';
import { getDoorLabel } from './engine/fleet';
import { optimizeDispatch } from './engine/optimizer';
import { SCENARIO_MANIFESTS, ULD_TEMPLATES } from './engine/presets';
import {
  AircraftId,
  CargoCategory,
  CargoItem,
  CargoPriority,
  CATEGORY_META,
  DispatchMode,
  SavedDispatchPlan,
} from './engine/types';
import {
  deleteDispatchPlan,
  deleteRegisteredCargo,
  loadRegisteredCargo,
  loadSavedPlans,
  saveDispatchPlan,
  saveRegisteredCargo,
} from './services/storage';

type LeftTab = 'input' | 'catalog' | 'manifest';

interface FormState {
  name: string;
  code: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  weightKg: string;
  quantity: string;
  category: CargoCategory;
  priority: CargoPriority;
  allowRotation: boolean;
  stackable: boolean;
  floorOnly: boolean;
  note: string;
}

const INITIAL_FORM: FormState = {
  name: '표준 항공 화물 팔레트',
  code: 'PLT-101',
  lengthCm: '240',
  widthCm: '180',
  heightCm: '140',
  weightKg: '1650',
  quantity: '1',
  category: 'standard',
  priority: 'normal',
  allowRotation: true,
  stackable: true,
  floorOnly: false,
  note: '',
};

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function App() {
  const [activeScenarioId, setActiveScenarioId] = useState<string>(SCENARIO_MANIFESTS[1].id);
  const [manifest, setManifest] = useState<CargoItem[]>(SCENARIO_MANIFESTS[1].items);
  const [registeredCargo, setRegisteredCargo] = useState<CargoItem[]>([]);
  const [savedPlans, setSavedPlans] = useState<SavedDispatchPlan[]>([]);
  const [storageSource, setStorageSource] = useState<'local' | 'supabase'>('local');

  const [leftTab, setLeftTab] = useState<LeftTab>('manifest');
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [dispatchMode, setDispatchMode] = useState<DispatchMode>('auto_single');
  const [manualAircraftId, setManualAircraftId] = useState<AircraftId>('C130J');
  const [selectedSortieIndex, setSelectedSortieIndex] = useState(0);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);

  const [storageModalOpen, setStorageModalOpen] = useState(false);
  const [plansModalOpen, setPlansModalOpen] = useState(false);
  const [planTitleInput, setPlanTitleInput] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.clearTimeout((window as unknown as { __acToast?: number }).__acToast);
    (window as unknown as { __acToast?: number }).__acToast = window.setTimeout(
      () => setToast(null),
      3200,
    );
  };

  const refreshPersistence = async () => {
    const [cargoRes, plansRes] = await Promise.all([loadRegisteredCargo(), loadSavedPlans()]);
    setRegisteredCargo(cargoRes.items);
    setSavedPlans(plansRes.plans);
    setStorageSource(cargoRes.source === 'supabase' || plansRes.source === 'supabase' ? 'supabase' : 'local');
    if (cargoRes.warning) showToast(cargoRes.warning);
  };

  useEffect(() => {
    void refreshPersistence();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Run 3D optimization engine whenever manifest changes
  const optimization = useMemo(() => optimizeDispatch(manifest), [manifest]);

  // Keep sortie index in bounds
  useEffect(() => {
    if (selectedSortieIndex >= optimization.fleetSorties.length) {
      setSelectedSortieIndex(0);
    }
  }, [optimization.fleetSorties.length, selectedSortieIndex]);

  // Decide which AircraftPackResult is displayed in the 3D simulator
  const activePack = useMemo(() => {
    if (dispatchMode === 'auto_fleet' && optimization.fleetSorties.length > 0) {
      return optimization.fleetSorties[selectedSortieIndex]?.pack ?? optimization.fleetSorties[0].pack;
    }
    if (dispatchMode === 'manual') {
      return (
        optimization.evaluations.find((e) => e.aircraft.id === manualAircraftId) ??
        optimization.recommendedSingle
      );
    }
    return optimization.recommendedSingle;
  }, [dispatchMode, optimization, selectedSortieIndex, manualAircraftId]);

  // Clear selected unit when aircraft changes
  useEffect(() => {
    setSelectedUnitId(null);
  }, [activePack.aircraft.id, selectedSortieIndex, dispatchMode]);

  // Map unplaced reasons by sourceItemId for manifest status badges
  const unplacedBySource = useMemo(() => {
    const map = new Map<string, string[]>();
    const list =
      dispatchMode === 'auto_fleet'
        ? optimization.fleetUnplacedUnits
        : activePack.unplacedUnits;
    for (const u of list) {
      const reasons = map.get(u.sourceItemId) ?? [];
      reasons.push(u.reason);
      map.set(u.sourceItemId, reasons);
    }
    return map;
  }, [dispatchMode, optimization.fleetUnplacedUnits, activePack.unplacedUnits]);

  const handleLoadScenario = (scenarioId: string) => {
    const sc = SCENARIO_MANIFESTS.find((s) => s.id === scenarioId);
    if (!sc) return;
    setActiveScenarioId(sc.id);
    setManifest(sc.items.map((item) => ({ ...item, id: makeId('m') })));
    setDispatchMode(sc.recommendedMode);
    setSelectedSortieIndex(0);
    setSelectedUnitId(null);
    showToast(`시나리오 불러오기: ${sc.title}`);
  };

  const applyUldTemplate = (tplId: string) => {
    const tpl = ULD_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setForm((prev) => ({
      ...prev,
      name: `${tpl.label} ${tpl.desc}`,
      code: tpl.code,
      lengthCm: String(tpl.lengthCm),
      widthCm: String(tpl.widthCm),
      heightCm: String(tpl.heightCm),
      weightKg: String(tpl.weightKg),
      category: tpl.category,
      stackable: tpl.stackable,
      floorOnly: tpl.floorOnly,
      allowRotation: tpl.allowRotation,
    }));
  };

  const parseFormCargo = (): CargoItem | null => {
    const lengthCm = Number(form.lengthCm);
    const widthCm = Number(form.widthCm);
    const heightCm = Number(form.heightCm);
    const weightKg = Number(form.weightKg);
    const quantity = Math.max(1, Math.min(50, Math.floor(Number(form.quantity) || 1)));

    if (!form.name.trim()) {
      showToast('화물 명칭을 입력해 주세요.');
      return null;
    }
    if (
      !Number.isFinite(lengthCm) ||
      !Number.isFinite(widthCm) ||
      !Number.isFinite(heightCm) ||
      lengthCm < 10 ||
      widthCm < 10 ||
      heightCm < 10
    ) {
      showToast('화물 치수(가로·세로·높이)는 10cm 이상으로 입력해 주세요.');
      return null;
    }
    if (!Number.isFinite(weightKg) || weightKg < 1) {
      showToast('화물 중량은 1kg 이상으로 입력해 주세요.');
      return null;
    }

    return {
      id: makeId('item'),
      code: form.code.trim().toUpperCase().slice(0, 14) || 'CARGO',
      name: form.name.trim().slice(0, 80),
      category: form.category,
      lengthCm,
      widthCm,
      heightCm,
      weightKg,
      quantity,
      allowRotation: form.allowRotation,
      stackable: form.category === 'fragile' ? false : form.stackable,
      floorOnly: form.category === 'heavy' ? true : form.floorOnly,
      priority: form.priority,
      note: form.note.trim(),
    };
  };

  const handleAddToManifest = (e: React.FormEvent) => {
    e.preventDefault();
    const item = parseFormCargo();
    if (!item) return;
    setActiveScenarioId('');
    setManifest((prev) => [item, ...prev]);
    setLeftTab('manifest');
    showToast(`적재 목록에 추가됨: ${item.name} (${item.quantity}개)`);
  };

  const handleSaveToCatalog = async () => {
    const item = parseFormCargo();
    if (!item) return;
    const preset: CargoItem = { ...item, id: makeId('reg') };
    const res = await saveRegisteredCargo(preset);
    setRegisteredCargo(res.items);
    setStorageSource(res.source);
    setLeftTab('catalog');
    showToast(res.warning ?? `등록 화물 카탈로그에 저장됨: ${preset.code}`);
  };

  const handleLoadFromCatalog = (preset: CargoItem) => {
    setActiveScenarioId('');
    setManifest((prev) => [{ ...preset, id: makeId('m'), quantity: preset.quantity || 1 }, ...prev]);
    setLeftTab('manifest');
    showToast(`등록 화물 불러옴: ${preset.name}`);
  };

  const handleDeletePreset = async (id: string) => {
    const res = await deleteRegisteredCargo(id);
    setRegisteredCargo(res.items);
    setStorageSource(res.source);
    showToast(res.warning ?? '등록 화물에서 삭제되었습니다.');
  };

  const handleUpdateQty = (id: string, delta: number) => {
    setActiveScenarioId('');
    setManifest((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, quantity: Math.max(1, Math.min(50, item.quantity + delta)) }
          : item,
      ),
    );
  };

  const handleRemoveManifestItem = (id: string) => {
    setActiveScenarioId('');
    setManifest((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSavePlan = async () => {
    if (manifest.length === 0) {
      showToast('저장할 화물 목록이 비어 있습니다.');
      return;
    }
    const title =
      planTitleInput.trim() ||
      `${activePack.aircraft.shortName} 수송 계획 (${new Date().toLocaleDateString('ko-KR')})`;
    const now = new Date().toISOString();
    const plan: SavedDispatchPlan = {
      id: makeId('plan'),
      title,
      dispatchMode,
      primaryAircraftId: activePack.aircraft.id,
      sortieCount: dispatchMode === 'auto_fleet' ? optimization.fleetSorties.length : 1,
      totalItems: activePack.totalInputUnits,
      placedItems: activePack.placedCount,
      totalWeightKg: activePack.totalWeightKg,
      volumeUtilizationPct: activePack.volumeUtilizationPct,
      weightUtilizationPct: activePack.weightUtilizationPct,
      cgLongitudinalPct: activePack.cgLongitudinalPct,
      cgLateralOffsetCm: activePack.cgLateralOffsetCm,
      cgInEnvelope: activePack.cgInEnvelope,
      manifest,
      createdAt: now,
      updatedAt: now,
    };
    const res = await saveDispatchPlan(plan);
    setSavedPlans(res.plans);
    setStorageSource(res.source);
    setPlanTitleInput('');
    showToast(res.warning ?? `배정 계획 저장됨: ${title}`);
  };

  const handleLoadPlan = (plan: SavedDispatchPlan) => {
    setActiveScenarioId('');
    setManifest(plan.manifest.map((item) => ({ ...item, id: makeId('m') })));
    setDispatchMode(plan.dispatchMode);
    if (plan.dispatchMode === 'manual') {
      setManualAircraftId(plan.primaryAircraftId);
    }
    setPlansModalOpen(false);
    showToast(`저장된 계획 불러옴: ${plan.title}`);
  };

  const handleDeletePlan = async (id: string) => {
    const res = await deleteDispatchPlan(id);
    setSavedPlans(res.plans);
    setStorageSource(res.source);
    showToast(res.warning ?? '저장된 배정 계획이 삭제되었습니다.');
  };

  const sortedBySequence = useMemo(
    () => [...activePack.placedUnits].sort((a, b) => a.sequence - b.sequence),
    [activePack.placedUnits],
  );

  const cgLonStatusClass = !activePack.cgLonInEnvelope
    ? 'err'
    : activePack.placedCount > 0
      ? 'ok'
      : '';
  const cgLatStatusClass = !activePack.cgLatInEnvelope
    ? 'err'
    : activePack.placedCount > 0
      ? 'ok'
      : '';

  return (
    <div className="app-shell">
      {/* Header */}
      <header className="app-header">
        <div className="header-inner">
          <div className="brand-group">
            <div className="brand-icon" aria-hidden="true">
              <Plane size={21} />
            </div>
            <div className="brand-title-wrap">
              <h1>3D 공중 화물수송 및 적재 최적화 체계</h1>
              <p className="brand-subtitle">
                화물 규격·중량·취급 조건 기반 최적 수송기 자동 배정 · 무게중심(CG) 균형 및 3D 적재 시뮬레이션
              </p>
            </div>
          </div>

          <div className="header-actions">
            <button
              id="btn-open-plans"
              type="button"
              className="btn"
              onClick={() => setPlansModalOpen(true)}
            >
              <FolderOpen size={15} /> 배정 계획 ({savedPlans.length})
            </button>
            <button
              id="btn-open-storage"
              type="button"
              className={`status-chip ${storageSource === 'supabase' ? 'supabase' : ''}`}
              onClick={() => setStorageModalOpen(true)}
            >
              <Database size={13} />
              {storageSource === 'supabase' ? 'Supabase 동기화됨' : '로컬 저장 / DB 연결'}
            </button>
          </div>
        </div>
      </header>

      {/* Scenario Quick-Load Bar */}
      <div className="scenario-bar" role="region" aria-label="대표 수송 시나리오 불러오기">
        <span className="scenario-bar-label">
          <Layers size={14} /> 시나리오 프리셋:
        </span>
        {SCENARIO_MANIFESTS.map((sc) => (
          <button
            key={sc.id}
            id={`btn-scenario-${sc.id}`}
            type="button"
            className={`scenario-btn ${activeScenarioId === sc.id ? 'active' : ''}`}
            onClick={() => handleLoadScenario(sc.id)}
            title={sc.description}
          >
            {sc.shortLabel}
          </button>
        ))}
      </div>

      {/* Main Workspace */}
      <main className="workspace-grid">
        {/* Left Column: Input / Catalog / Active Manifest */}
        <section className="left-column" aria-label="화물 입력 및 등록 화물 관리">
          <div className="panel">
            <div className="panel-body" style={{ paddingBottom: 10 }}>
              <div className="tabs-bar" role="tablist">
                <button
                  id="tab-input"
                  role="tab"
                  aria-selected={leftTab === 'input'}
                  type="button"
                  className={`tab-btn ${leftTab === 'input' ? 'active' : ''}`}
                  onClick={() => setLeftTab('input')}
                >
                  화물 직접 입력
                </button>
                <button
                  id="tab-catalog"
                  role="tab"
                  aria-selected={leftTab === 'catalog'}
                  type="button"
                  className={`tab-btn ${leftTab === 'catalog' ? 'active' : ''}`}
                  onClick={() => setLeftTab('catalog')}
                >
                  등록 화물 ({registeredCargo.length})
                </button>
                <button
                  id="tab-manifest"
                  role="tab"
                  aria-selected={leftTab === 'manifest'}
                  type="button"
                  className={`tab-btn ${leftTab === 'manifest' ? 'active' : ''}`}
                  onClick={() => setLeftTab('manifest')}
                >
                  적재 목록 ({optimization.inputSummary.totalUnits})
                </button>
              </div>

              {leftTab === 'input' && (
                <form onSubmit={handleAddToManifest} className="form-grid">
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 5 }}>
                      표준 ULD / 팔레트 규격 빠른 채우기
                    </div>
                    <div className="uld-chips">
                      {ULD_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          id={`btn-uld-${tpl.id}`}
                          type="button"
                          className="uld-chip"
                          onClick={() => applyUldTemplate(tpl.id)}
                          title={`${tpl.lengthCm}×${tpl.widthCm}×${tpl.heightCm}cm, ${tpl.weightKg}kg`}
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="form-row-2">
                    <div className="field">
                      <label htmlFor="input-cargo-name">화물 명칭</label>
                      <input
                        id="input-cargo-name"
                        type="text"
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        placeholder="예: 정밀 광학 모듈"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="input-cargo-code">식별 코드</label>
                      <input
                        id="input-cargo-code"
                        type="text"
                        maxLength={14}
                        value={form.code}
                        onChange={(e) => setForm({ ...form, code: e.target.value })}
                        placeholder="예: OPT-01"
                      />
                    </div>
                  </div>

                  <div className="form-row-3">
                    <div className="field">
                      <label htmlFor="input-cargo-l">길이 L (cm)</label>
                      <input
                        id="input-cargo-l"
                        type="number"
                        min={10}
                        max={3600}
                        value={form.lengthCm}
                        onChange={(e) => setForm({ ...form, lengthCm: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="input-cargo-w">폭 W (cm)</label>
                      <input
                        id="input-cargo-w"
                        type="number"
                        min={10}
                        max={640}
                        value={form.widthCm}
                        onChange={(e) => setForm({ ...form, widthCm: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="input-cargo-h">높이 H (cm)</label>
                      <input
                        id="input-cargo-h"
                        type="number"
                        min={10}
                        max={440}
                        value={form.heightCm}
                        onChange={(e) => setForm({ ...form, heightCm: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="form-row-2">
                    <div className="field">
                      <label htmlFor="input-cargo-weight">단위 중량 (kg)</label>
                      <input
                        id="input-cargo-weight"
                        type="number"
                        min={1}
                        max={150000}
                        value={form.weightKg}
                        onChange={(e) => setForm({ ...form, weightKg: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="input-cargo-qty">수량 (개)</label>
                      <input
                        id="input-cargo-qty"
                        type="number"
                        min={1}
                        max={50}
                        value={form.quantity}
                        onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="form-row-2">
                    <div className="field">
                      <label htmlFor="select-cargo-category">화물 분류 / 취급 속성</label>
                      <select
                        id="select-cargo-category"
                        value={form.category}
                        onChange={(e) => {
                          const cat = e.target.value as CargoCategory;
                          setForm((prev) => ({
                            ...prev,
                            category: cat,
                            stackable: cat === 'fragile' || cat === 'heavy' ? false : prev.stackable,
                            floorOnly: cat === 'heavy' ? true : prev.floorOnly,
                          }));
                        }}
                      >
                        {Object.entries(CATEGORY_META).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="select-cargo-priority">수송 우선순위</label>
                      <select
                        id="select-cargo-priority"
                        value={form.priority}
                        onChange={(e) => setForm({ ...form, priority: e.target.value as CargoPriority })}
                      >
                        <option value="normal">일반 수송</option>
                        <option value="urgent">긴급 우선</option>
                      </select>
                    </div>
                  </div>

                  <div className="checkbox-row">
                    <label className="check-label">
                      <input
                        id="chk-allow-rot"
                        type="checkbox"
                        checked={form.allowRotation}
                        onChange={(e) => setForm({ ...form, allowRotation: e.target.checked })}
                      />
                      90° 수평 회전 허용
                    </label>
                    <label className="check-label">
                      <input
                        id="chk-stackable"
                        type="checkbox"
                        checked={form.category !== 'fragile' && form.stackable}
                        disabled={form.category === 'fragile'}
                        onChange={(e) => setForm({ ...form, stackable: e.target.checked })}
                      />
                      상단 적재 허용
                    </label>
                    <label className="check-label">
                      <input
                        id="chk-floor-only"
                        type="checkbox"
                        checked={form.category === 'heavy' || form.floorOnly}
                        disabled={form.category === 'heavy'}
                        onChange={(e) => setForm({ ...form, floorOnly: e.target.checked })}
                      />
                      바닥 전용 (Y=0)
                    </label>
                  </div>

                  <div className="field">
                    <label htmlFor="input-cargo-note">취급 메모 (선택)</label>
                    <input
                      id="input-cargo-note"
                      type="text"
                      value={form.note}
                      onChange={(e) => setForm({ ...form, note: e.target.value })}
                      placeholder="예: 무진동 결박, 전방 구역 배치 등"
                    />
                  </div>

                  <div className="form-actions">
                    <button id="btn-add-manifest" type="submit" className="btn btn-primary">
                      <Plus size={15} /> 적재 목록에 추가
                    </button>
                    <button
                      id="btn-save-catalog"
                      type="button"
                      className="btn"
                      onClick={handleSaveToCatalog}
                    >
                      <BookmarkPlus size={15} /> 등록 화물로 저장
                    </button>
                  </div>
                </form>
              )}

              {leftTab === 'catalog' && (
                <div className="item-list">
                  {registeredCargo.length === 0 ? (
                    <div className="empty-state">등록된 화물 프리셋이 없습니다.</div>
                  ) : (
                    registeredCargo.map((preset) => {
                      const meta = CATEGORY_META[preset.category];
                      return (
                        <div key={preset.id} className="cargo-row">
                          <div className="cargo-row-top">
                            <div className="cargo-row-title">
                              <span className="cargo-code">{preset.code}</span>
                              <span>{preset.name}</span>
                            </div>
                            <span
                              className="cat-badge"
                              style={{ background: meta.badgeBg, color: meta.badgeText }}
                            >
                              {meta.shortLabel}
                            </span>
                          </div>
                          <div className="cargo-meta">
                            <span>
                              {preset.lengthCm}×{preset.widthCm}×{preset.heightCm}cm
                            </span>
                            <span>{preset.weightKg.toLocaleString()}kg</span>
                            {preset.floorOnly && <span>바닥전용</span>}
                            {!preset.stackable && <span>상단적재금지</span>}
                          </div>
                          <div className="cargo-row-bottom">
                            <button
                              id={`btn-load-preset-${preset.id}`}
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => handleLoadFromCatalog(preset)}
                            >
                              <Plus size={13} /> 적재 목록에 불러오기
                            </button>
                            <button
                              id={`btn-del-preset-${preset.id}`}
                              type="button"
                              className="btn-danger-ghost"
                              onClick={() => handleDeletePreset(preset.id)}
                              aria-label={`${preset.name} 삭제`}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {leftTab === 'manifest' && (
                <div className="item-list">
                  {manifest.length === 0 ? (
                    <div className="empty-state">
                      적재할 화물이 없습니다.
                      <br />
                      <strong>화물 직접 입력</strong> 또는 상단 시나리오를 선택하세요.
                    </div>
                  ) : (
                    manifest.map((item) => {
                      const meta = CATEGORY_META[item.category];
                      const fails = unplacedBySource.get(item.id) ?? [];
                      return (
                        <div key={item.id} className={`cargo-row ${fails.length > 0 ? 'has-error' : ''}`}>
                          <div className="cargo-row-top">
                            <div className="cargo-row-title">
                              <span className="cargo-code">{item.code}</span>
                              <span>{item.name}</span>
                            </div>
                            <span
                              className="cat-badge"
                              style={{ background: meta.badgeBg, color: meta.badgeText }}
                            >
                              {meta.shortLabel}
                            </span>
                          </div>
                          <div className="cargo-meta">
                            <span>
                              {item.lengthCm}×{item.widthCm}×{item.heightCm}cm
                            </span>
                            <span>{item.weightKg.toLocaleString()}kg/개</span>
                            {item.priority === 'urgent' && (
                              <span style={{ color: 'var(--err)', fontWeight: 700 }}>긴급</span>
                            )}
                          </div>
                          {fails.length > 0 && (
                            <div style={{ fontSize: 11.5, color: 'var(--err)', fontWeight: 600 }}>
                              미적재 {fails.length}개: {fails[0]}
                            </div>
                          )}
                          <div className="cargo-row-bottom">
                            <div className="qty-stepper">
                              <button
                                type="button"
                                aria-label="수량 감소"
                                onClick={() => handleUpdateQty(item.id, -1)}
                              >
                                <Minus size={12} />
                              </button>
                              <span>{item.quantity}</span>
                              <button
                                type="button"
                                aria-label="수량 증가"
                                onClick={() => handleUpdateQty(item.id, 1)}
                              >
                                <Plus size={12} />
                              </button>
                            </div>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                {(item.weightKg * item.quantity).toLocaleString()}kg
                              </span>
                              <button
                                type="button"
                                className="btn-danger-ghost"
                                onClick={() => handleRemoveManifestItem(item.id)}
                                aria-label={`${item.name} 제거`}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            <div className="manifest-summary">
              <div className="summary-kv">
                <span>총 화물 수량</span>
                <strong>{optimization.inputSummary.totalUnits} EA</strong>
              </div>
              <div className="summary-kv">
                <span>총 화물 중량</span>
                <strong>{optimization.inputSummary.totalWeightKg.toLocaleString()} kg</strong>
              </div>
              <div className="summary-kv">
                <span>총 체적</span>
                <strong>{optimization.inputSummary.totalVolumeM3.toFixed(1)} m³</strong>
              </div>
            </div>
          </div>

          {/* Handling Rules Reference Card */}
          <div className="panel">
            <div className="panel-header">
              <h2 className="panel-title">
                <Scale size={15} /> 화물 적재·배치 제약 기준
              </h2>
            </div>
            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 7, fontSize: 12 }}>
              {Object.entries(CATEGORY_META).map(([k, meta]) => (
                <div key={k} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span className="cat-badge" style={{ background: meta.badgeBg, color: meta.badgeText }}>
                    {meta.shortLabel}
                  </span>
                  <span style={{ color: 'var(--text-secondary)', textAlign: 'right' }}>{meta.ruleSummary}</span>
                </div>
              ))}
              <p className="hint-text" style={{ marginTop: 4 }}>
                상단 적재 시 하부 지지율 75% 이상 및 무게중심 지지 검증을 수행하며, 좌·우 횡방향 편차는 화물실 폭의
                ±8% 이내로 최적화합니다.
              </p>
            </div>
          </div>
        </section>

        {/* Right Column: Optimal Assignment + 3D Simulator + Fleet Comparison + Load Sheet */}
        <section className="right-column" aria-label="수송기 배정 결과 및 3D 시뮬레이션">
          {/* Optimal Aircraft Hero Banner */}
          <div className="dispatch-banner">
            <div className="dispatch-top">
              <div className="dispatch-headline">
                {dispatchMode === 'auto_fleet' ? (
                  <>
                    <span className={`dispatch-eyebrow ${optimization.fleetAllPlaced ? 'ok' : 'warn'}`}>
                      <CheckCircle2 size={13} />
                      다중 편대 자동 분할 배정 ({optimization.fleetSorties.length}기 투입 ·{' '}
                      {optimization.fleetTotalPlaced}/{optimization.fleetTotalUnits}개 적재)
                    </span>
                    <h2 className="dispatch-aircraft-name">
                      {selectedSortieIndex + 1}호기: {activePack.aircraft.name}
                    </h2>
                  </>
                ) : dispatchMode === 'manual' ? (
                  <>
                    <span className={`dispatch-eyebrow ${activePack.feasible ? 'ok' : 'err'}`}>
                      수동 기종 비교 모드 · {activePack.feasible ? '적재 적합' : '제약 초과 / 점검 필요'}
                    </span>
                    <h2 className="dispatch-aircraft-name">{activePack.aircraft.name}</h2>
                  </>
                ) : optimization.hasFeasibleSingle ? (
                  <>
                    <span className="dispatch-eyebrow ok">
                      <CheckCircle2 size={13} /> 단일 최적 수송기 자동 배정 완료 (운용비용 지수{' '}
                      {activePack.aircraft.costIndex})
                    </span>
                    <h2 className="dispatch-aircraft-name">{activePack.aircraft.name}</h2>
                  </>
                ) : (
                  <>
                    <span className="dispatch-eyebrow err">
                      <AlertTriangle size={13} /> 단일 기체 적재 불가 — 편대 자동 분할(
                      {optimization.fleetSorties.length}기)을 권장합니다
                    </span>
                    <h2 className="dispatch-aircraft-name">
                      {activePack.aircraft.name} (부분 적재 {activePack.placedCount}/
                      {activePack.totalInputUnits})
                    </h2>
                  </>
                )}
                <div className="dispatch-sub">
                  화물실 {activePack.aircraft.hold.lengthCm}×{activePack.aircraft.hold.widthCm}×
                  {activePack.aircraft.hold.heightCm}cm · {getDoorLabel(activePack.aircraft.door.position)} (
                  {activePack.aircraft.door.widthCm}×{activePack.aircraft.door.heightCm}cm) · 최대 탑재{' '}
                  {activePack.aircraft.maxPayloadKg.toLocaleString()}kg
                </div>
              </div>

              <div className="mode-pills" role="group" aria-label="배정 모드 선택">
                <button
                  id="btn-mode-single"
                  type="button"
                  className={`mode-pill ${dispatchMode === 'auto_single' ? 'active' : ''}`}
                  onClick={() => setDispatchMode('auto_single')}
                >
                  단일 최적 배정
                </button>
                <button
                  id="btn-mode-fleet"
                  type="button"
                  className={`mode-pill ${dispatchMode === 'auto_fleet' ? 'active' : ''}`}
                  onClick={() => {
                    setDispatchMode('auto_fleet');
                    setSelectedSortieIndex(0);
                  }}
                >
                  편대 분할 ({optimization.fleetSorties.length}기)
                </button>
                <button
                  id="btn-mode-manual"
                  type="button"
                  className={`mode-pill ${dispatchMode === 'manual' ? 'active' : ''}`}
                  onClick={() => {
                    setManualAircraftId(activePack.aircraft.id);
                    setDispatchMode('manual');
                  }}
                >
                  기종 수동 비교
                </button>
              </div>
            </div>

            {dispatchMode === 'auto_fleet' && optimization.fleetSorties.length > 0 && (
              <div className="sortie-strip">
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                  편대 호기 선택:
                </span>
                {optimization.fleetSorties.map((s, idx) => (
                  <button
                    key={s.sortieNumber}
                    id={`btn-sortie-${s.sortieNumber}`}
                    type="button"
                    className={`sortie-btn ${selectedSortieIndex === idx ? 'active' : ''}`}
                    onClick={() => setSelectedSortieIndex(idx)}
                  >
                    <Plane size={13} />
                    {s.sortieNumber}호기 · {s.pack.aircraft.shortName} ({s.pack.placedCount}개 /{' '}
                    {(s.pack.placedWeightKg / 1000).toFixed(1)}t)
                  </button>
                ))}
              </div>
            )}

            {(() => {
              const displayWarnings =
                dispatchMode === 'auto_fleet'
                  ? [
                      ...activePack.warnings.filter((w) => !w.includes('적재하지 못했습니다')),
                      ...(optimization.fleetUnplacedUnits.length > 0
                        ? [
                            `편대 전체 기준 ${optimization.fleetUnplacedUnits.length}개 화물을 적재하지 못했습니다.`,
                          ]
                        : []),
                    ]
                  : activePack.warnings;
              const hasUnplacedErr =
                dispatchMode === 'auto_fleet'
                  ? optimization.fleetUnplacedUnits.length > 0
                  : activePack.unplacedUnits.length > 0;
              return displayWarnings.length > 0 ? (
                <div className={`warning-box ${hasUnplacedErr ? 'error' : ''}`}>
                  {displayWarnings.map((w, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              ) : null;
            })()}
          </div>

          {/* 3D Interactive Cargo Hold Visualizer */}
          <CargoHold3D
            packResult={activePack}
            selectedUnitId={selectedUnitId}
            onSelectUnit={setSelectedUnitId}
          />

          {/* 5-Metric Telemetry Strip */}
          <div className="telemetry-strip">
            <div className="metric-tile">
              <span className="metric-label">탑재 중량 / 허용률</span>
              <span className="metric-value">{activePack.weightUtilizationPct.toFixed(1)}%</span>
              <span className="metric-sub">
                {Math.round(activePack.placedWeightKg).toLocaleString()} /{' '}
                {activePack.aircraft.maxPayloadKg.toLocaleString()} kg
              </span>
              <div className="metric-bar">
                <div
                  className={`metric-bar-fill ${activePack.weightUtilizationPct > 92 ? 'warn' : ''}`}
                  style={{ width: `${Math.min(100, activePack.weightUtilizationPct)}%` }}
                />
              </div>
            </div>

            <div className="metric-tile">
              <span className="metric-label">화물실 용적률</span>
              <span className="metric-value">{activePack.volumeUtilizationPct.toFixed(1)}%</span>
              <span className="metric-sub">
                {activePack.placedVolumeM3.toFixed(1)} / {activePack.holdVolumeM3.toFixed(1)} m³
              </span>
              <div className="metric-bar">
                <div
                  className="metric-bar-fill"
                  style={{ width: `${Math.min(100, activePack.volumeUtilizationPct)}%` }}
                />
              </div>
            </div>

            <div className="metric-tile">
              <span className="metric-label">종방향 무게중심 (Pitch CG)</span>
              <span className={`metric-value ${cgLonStatusClass}`}>
                {activePack.cgLongitudinalPct.toFixed(1)}%
              </span>
              <span className="metric-sub">
                안전 {activePack.aircraft.cgMinPct}~{activePack.aircraft.cgMaxPct}%
              </span>
              <div className="cg-track" aria-label="종방향 무게중심 게이지">
                <div
                  className="cg-safe-zone"
                  style={{
                    left: `${activePack.aircraft.cgMinPct}%`,
                    width: `${activePack.aircraft.cgMaxPct - activePack.aircraft.cgMinPct}%`,
                  }}
                />
                <div
                  className={`cg-pin ${!activePack.cgLonInEnvelope ? 'out' : ''}`}
                  style={{ left: `${Math.max(2, Math.min(98, activePack.cgLongitudinalPct))}%` }}
                />
              </div>
            </div>

            <div className="metric-tile">
              <span className="metric-label">횡방향 편차 (Roll CG)</span>
              <span className={`metric-value ${cgLatStatusClass}`}>
                {activePack.cgLateralOffsetCm > 0 ? '+' : ''}
                {activePack.cgLateralOffsetCm.toFixed(1)}cm
              </span>
              <span className="metric-sub">좌우 한계 ±{activePack.cgLateralLimitCm}cm</span>
              <div className="cg-track" aria-label="횡방향 무게중심 게이지">
                <div className="cg-safe-zone" style={{ left: '30%', width: '40%' }} />
                <div
                  className={`cg-pin ${!activePack.cgLatInEnvelope ? 'out' : ''}`}
                  style={{
                    left: `${Math.max(
                      4,
                      Math.min(
                        96,
                        50 + (activePack.cgLateralOffsetCm / Math.max(1, activePack.cgLateralLimitCm * 2.5)) * 50,
                      ),
                    )}%`,
                  }}
                />
              </div>
            </div>

            <div className="metric-tile">
              <span className="metric-label">
                {dispatchMode === 'auto_fleet' ? '편대 전체 적재 수량' : '적재 완료 수량'}
              </span>
              {(() => {
                const isFleet = dispatchMode === 'auto_fleet';
                const placed = isFleet ? optimization.fleetTotalPlaced : activePack.placedCount;
                const total = isFleet ? optimization.fleetTotalUnits : activePack.totalInputUnits;
                const unplaced = isFleet
                  ? optimization.fleetUnplacedUnits.length
                  : activePack.unplacedUnits.length;
                return (
                  <>
                    <span className={`metric-value ${unplaced > 0 ? 'err' : placed > 0 ? 'ok' : ''}`}>
                      {placed} / {total}
                    </span>
                    <span className="metric-sub">
                      {isFleet
                        ? `현재 ${selectedSortieIndex + 1}호기 ${activePack.placedCount}개 탑재${
                            unplaced > 0 ? ` · 미적재 ${unplaced}개` : ''
                          }`
                        : unplaced === 0
                          ? '전량 정상 적재'
                          : `${unplaced}개 미적재 발생`}
                    </span>
                    <div className="metric-bar">
                      <div
                        className={`metric-bar-fill ${unplaced > 0 ? 'err' : 'ok'}`}
                        style={{
                          width: `${total > 0 ? (placed / total) * 100 : 0}%`,
                        }}
                      />
                    </div>
                  </>
                );
              })()}
            </div>
          </div>

          {/* 6-Aircraft Suitability Comparison */}
          <div className="panel">
            <div className="panel-header">
              <h2 className="panel-title">
                <Plane size={15} /> 수송기 기종별 적합도 평가 (클릭하여 3D 미리보기)
              </h2>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                출입문·치수·중량·무게중심(CG) 동시 검증
              </span>
            </div>
            <div className="panel-body">
              <div className="fleet-grid">
                {optimization.evaluations.map((ev) => {
                  const isRec =
                    optimization.hasFeasibleSingle &&
                    ev.aircraft.id === optimization.recommendedSingle.aircraft.id;
                  const isSelected = activePack.aircraft.id === ev.aircraft.id && dispatchMode !== 'auto_fleet';
                  return (
                    <button
                      key={ev.aircraft.id}
                      id={`btn-fleet-${ev.aircraft.id}`}
                      type="button"
                      className={`fleet-card ${isSelected ? 'selected' : ''} ${isRec ? 'recommended' : ''}`}
                      onClick={() => {
                        setManualAircraftId(ev.aircraft.id);
                        setDispatchMode('manual');
                      }}
                    >
                      <div className="fleet-card-head">
                        <span className="fleet-card-name">{ev.aircraft.shortName}</span>
                        {isRec ? (
                          <span className="fleet-pill best">최적 배정</span>
                        ) : ev.feasible ? (
                          <span className="fleet-pill ok">적합 ({ev.suitabilityScore}점)</span>
                        ) : (
                          <span className="fleet-pill no">부적합</span>
                        )}
                      </div>
                      <div className="fleet-specs">
                        화물실 {(ev.aircraft.hold.lengthCm / 100).toFixed(1)}×
                        {(ev.aircraft.hold.widthCm / 100).toFixed(1)}×
                        {(ev.aircraft.hold.heightCm / 100).toFixed(1)}m · 최대{' '}
                        {(ev.aircraft.maxPayloadKg / 1000).toFixed(1)}t
                      </div>
                      <div className="fleet-specs">
                        적재 {ev.placedCount}/{ev.totalInputUnits}개 · CG {ev.cgLongitudinalPct}% · 비용지수{' '}
                        {ev.aircraft.costIndex}
                      </div>
                      <div className={`fleet-reason ${ev.feasible ? 'ok' : ''}`}>
                        {ev.feasible
                          ? `전량 적재 및 CG 안전구간(${ev.aircraft.cgMinPct}~${ev.aircraft.cgMaxPct}%) 충족`
                          : ev.primaryFailureReason}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Loadmaster Stowage Sequence Table */}
          <div className="panel">
            <div className="panel-header">
              <h2 className="panel-title">
                <Package size={15} /> 적재 명세표 및 투입 순서 ({activePack.aircraft.shortName})
              </h2>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <input
                  id="input-plan-title"
                  type="text"
                  placeholder="저장할 계획 이름 (선택)"
                  value={planTitleInput}
                  onChange={(e) => setPlanTitleInput(e.target.value)}
                  style={{
                    padding: '5px 10px',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 7,
                    fontSize: 12,
                    width: 190,
                  }}
                />
                <button id="btn-save-plan" type="button" className="btn btn-dark btn-sm" onClick={handleSavePlan}>
                  <BookmarkPlus size={13} /> 계획 저장
                </button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>순번</th>
                    <th>화물 코드 / 명칭</th>
                    <th>분류</th>
                    <th>배치 좌표 X · Y · Z (cm)</th>
                    <th>적재 치수 L × H × W</th>
                    <th>중량</th>
                    <th>지지율</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedBySequence.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="empty-state">
                        이 수송기에 적재된 화물이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    sortedBySequence.map((u) => {
                      const meta = CATEGORY_META[u.category];
                      return (
                        <tr
                          key={u.unitId}
                          className={selectedUnitId === u.unitId ? 'selected' : ''}
                          onClick={() => setSelectedUnitId(u.unitId)}
                        >
                          <td>
                            <span className="seq-badge">#{u.sequence}</span>
                          </td>
                          <td>
                            <div style={{ fontWeight: 600 }}>
                              <span className="cargo-code" style={{ marginRight: 6 }}>
                                {u.code}
                              </span>
                              {u.name}
                            </div>
                          </td>
                          <td>
                            <span
                              className="cat-badge"
                              style={{ background: meta.badgeBg, color: meta.badgeText }}
                            >
                              {meta.shortLabel}
                            </span>
                          </td>
                          <td className="mono">
                            {u.x} · {u.y} · {u.z}
                          </td>
                          <td className="mono">
                            {u.dx}×{u.dy}×{u.dz}cm{' '}
                            {u.rotated && (
                              <span style={{ color: 'var(--accent)', fontWeight: 700, fontSize: 11 }}>
                                (90°회전)
                              </span>
                            )}
                          </td>
                          <td className="mono">{u.weightKg.toLocaleString()} kg</td>
                          <td className="mono">{Math.round(u.supportRatio * 100)}%</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>

      {/* Saved Dispatch Plans Modal */}
      {plansModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="저장된 수송 배정 계획 목록">
          <div className="modal-card">
            <div className="modal-head">
              <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <FolderOpen size={18} /> 저장된 배정·적재 계획 ({savedPlans.length})
              </h2>
              <button
                id="btn-close-plans-modal"
                type="button"
                className="btn btn-sm"
                onClick={() => setPlansModalOpen(false)}
              >
                <X size={14} />
              </button>
            </div>
            <div className="modal-body">
              {savedPlans.length === 0 ? (
                <div className="empty-state">
                  저장된 배정 계획이 없습니다.
                  <br />
                  적재 명세표 우측 상단의 <strong>계획 저장</strong> 버튼을 눌러 보관하세요.
                </div>
              ) : (
                savedPlans.map((plan) => (
                  <div key={plan.id} className="cargo-row">
                    <div className="cargo-row-top">
                      <div className="cargo-row-title">
                        <span>{plan.title}</span>
                        <span className="cargo-code">{plan.primaryAircraftId}</span>
                      </div>
                      <span
                        className="fleet-pill"
                        style={{
                          background: plan.cgInEnvelope ? 'var(--ok-soft)' : 'var(--err-soft)',
                          color: plan.cgInEnvelope ? 'var(--ok)' : 'var(--err)',
                        }}
                      >
                        CG {plan.cgLongitudinalPct}%
                      </span>
                    </div>
                    <div className="cargo-meta">
                      <span>{plan.placedItems}/{plan.totalItems}개</span>
                      <span>{Math.round(plan.totalWeightKg).toLocaleString()}kg</span>
                      <span>용적률 {plan.volumeUtilizationPct}%</span>
                      <span>{plan.sortieCount}기 투입</span>
                      <span>{new Date(plan.updatedAt).toLocaleString('ko-KR')}</span>
                    </div>
                    <div className="cargo-row-bottom">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleLoadPlan(plan)}
                      >
                        이 계획 불러오기
                      </button>
                      <button
                        type="button"
                        className="btn-danger-ghost"
                        onClick={() => handleDeletePlan(plan.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Storage / Supabase Config Modal */}
      <StorageConfigModal
        open={storageModalOpen}
        onClose={() => setStorageModalOpen(false)}
        onDataUpdated={(msg) => {
          showToast(msg);
          void refreshPersistence();
        }}
      />

      {/* Toast */}
      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
