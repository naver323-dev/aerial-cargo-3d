import React, { useRef, useState } from 'react';
import { Check, Copy, Database, Download, Upload, X } from 'lucide-react';
import {
  exportBackupJson,
  getSupabaseConfig,
  importBackupJson,
  isSupabaseFromEnv,
  saveSupabaseConfig,
  SUPABASE_SCHEMA_SQL,
  testSupabaseConnection,
} from '../services/storage';

interface StorageConfigModalProps {
  open: boolean;
  onClose: () => void;
  onDataUpdated: (message: string) => void;
}

export const StorageConfigModal: React.FC<StorageConfigModalProps> = ({
  open,
  onClose,
  onDataUpdated,
}) => {
  const existing = getSupabaseConfig();
  const envLocked = isSupabaseFromEnv();

  const [url, setUrl] = useState(existing?.url ?? '');
  const [anonKey, setAnonKey] = useState(existing?.anonKey ?? '');
  const [testState, setTestState] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleTest = async () => {
    setTesting(true);
    setTestState(null);
    const res = await testSupabaseConnection({ url, anonKey });
    setTestState(res);
    setTesting(false);
  };

  const handleSave = async () => {
    setTesting(true);
    const res = await testSupabaseConnection({ url, anonKey });
    setTesting(false);
    setTestState(res);
    if (!res.ok) return;
    saveSupabaseConfig({ url, anonKey });
    onDataUpdated('Supabase 클라우드 DB가 연결되었습니다. 데이터를 동기화합니다.');
    onClose();
  };

  const handleDisconnect = () => {
    saveSupabaseConfig(null);
    setUrl('');
    setAnonKey('');
    setTestState({ ok: true, message: 'Supabase 연결을 해제하고 브라우저 로컬 저장소 모드로 전환했습니다.' });
    onDataUpdated('로컬 저장소 모드로 전환되었습니다.');
  };

  const handleCopySql = async () => {
    await navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleExport = () => {
    const json = exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = `aerial-cargo-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(dlUrl);
  };

  const handleImport = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        importBackupJson(String(reader.result || '{}'));
        onDataUpdated('JSON 백업 파일에서 등록 화물 및 배정 계획을 복원했습니다.');
        onClose();
      } catch {
        setTestState({ ok: false, message: '올바른 JSON 백업 파일이 아닙니다.' });
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="데이터 저장소 및 Supabase 연동 설정">
      <div className="modal-card">
        <div className="modal-head">
          <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Database size={18} /> 데이터 저장소 및 Supabase 연동
          </h2>
          <button
            id="btn-close-storage-modal"
            type="button"
            className="btn btn-sm"
            onClick={onClose}
            aria-label="닫기"
          >
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          <div className="info-banner">
            기본적으로 모든 등록 화물과 배정 계획은 <strong>브라우저 로컬 저장소</strong>에 자동 저장됩니다.
            여러 기기에서 공유하려면 아래에서 <strong>Supabase PostgreSQL</strong> 프로젝트를 연결하거나 JSON
            파일로 백업·복원할 수 있습니다.
          </div>

          <div className="form-row-2">
            <button id="btn-export-json" type="button" className="btn" onClick={handleExport}>
              <Download size={14} /> JSON 백업 내보내기
            </button>
            <button
              id="btn-import-json"
              type="button"
              className="btn"
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={14} /> JSON 백업 불러오기
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              style={{ display: 'none' }}
              onChange={handleImport}
            />
          </div>

          <hr className="divider" />

          <div>
            <h3 style={{ margin: '0 0 8px', fontSize: 14 }}>Supabase 클라우드 DB 연결</h3>
            {envLocked && (
              <div className="info-banner ok" style={{ marginBottom: 8 }}>
                배포 환경변수(<code>VITE_SUPABASE_URL</code>)로 Supabase가 이미 연결되어 있습니다.
              </div>
            )}
            <div className="form-grid">
              <div className="field">
                <label htmlFor="input-sb-url">Project URL</label>
                <input
                  id="input-sb-url"
                  type="url"
                  placeholder="https://your-project.supabase.co"
                  value={url}
                  disabled={envLocked}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="input-sb-key">Anon Public Key</label>
                <input
                  id="input-sb-key"
                  type="password"
                  placeholder="eyJhbGciOiJIUzI1NiIs..."
                  value={anonKey}
                  disabled={envLocked}
                  onChange={(e) => setAnonKey(e.target.value)}
                />
              </div>
            </div>

            {testState && (
              <div className={`info-banner ${testState.ok ? 'ok' : 'err'}`} style={{ marginTop: 10 }}>
                {testState.message}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
              <button
                id="btn-sb-test"
                type="button"
                className="btn"
                disabled={testing || envLocked}
                onClick={handleTest}
              >
                {testing ? '확인 중...' : '연결 테스트'}
              </button>
              <button
                id="btn-sb-save"
                type="button"
                className="btn btn-primary"
                disabled={testing || envLocked}
                onClick={handleSave}
              >
                저장 및 동기화
              </button>
              {existing && !envLocked && (
                <button id="btn-sb-disconnect" type="button" className="btn" onClick={handleDisconnect}>
                  연결 해제
                </button>
              )}
            </div>
          </div>

          <hr className="divider" />

          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <strong style={{ fontSize: 12.5 }}>Supabase SQL Editor 실행용 테이블 스키마</strong>
              <button id="btn-copy-sql" type="button" className="btn btn-sm" onClick={handleCopySql}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? '복사됨' : 'SQL 복사'}
              </button>
            </div>
            <pre className="sql-pre">{SUPABASE_SCHEMA_SQL}</pre>
          </div>
        </div>
      </div>
    </div>
  );
};
