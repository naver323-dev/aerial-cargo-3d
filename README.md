# 3D 공중 화물수송 및 적재 최적화 체계 (Aerial Cargo 3D)

화물 정보(크기 `L × W × H cm`, 중량 `kg`, 수량, 취급 제약)를 직접 입력하거나 등록된 화물 카탈로그·시나리오를 불러오면, **6종 항공 수송기 기종을 자동 평가하여 최적의 수송기(또는 다중 편대)를 배정하고 무게중심(CG)과 지지 안정성을 반영한 3D 수화물 배치를 실시간 시뮬레이션**하는 체계입니다.

- **라이브 웹 데모 (GitHub Pages)**: https://naver323-dev.github.io/aerial-cargo-3d/
- **저장소**: https://github.com/naver323-dev/aerial-cargo-3d
- **원클릭 Vercel 배포**: [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/naver323-dev/aerial-cargo-3d)

## 주요 기능

1. **화물 입력 및 등록 화물 카탈로그 관리**
   - 표준 항공 ULD / 군용 팔레트(`LD3`, `PMC`, `463L`, `EUR`, `중장비 크레이트`) 원클릭 규격 입력
   - 화물 취급 속성 지원: `일반`, `파손주의(상단적재금지)`, `중량물(바닥전용)`, `콜드체인`, `위험물`, 90° 수평 회전 허용 여부, 긴급도
   - 기본 탑재 카탈로그 8종 + 4종 실전 수송 시나리오 제공
   - 사용자 등록 화물 및 배정 계획 영구 저장 (`localStorage` 즉시 저장 + JSON 백업/복원 + **Supabase** 클라우드 DB 양방향 동기화)

2. **항공공학 기반 3D 적재 및 수송기 자동 배정 엔진 (`src/engine/optimizer.ts`)**
   - 대상 기종 6종: `CN-235M`, `C-130J-30`, `B767-300F`, `C-17 글로브마스터 III`, `B747-8F`, `An-124 루슬란`
   - 출입문 단면(`W × H`) 및 화물실 치수(`L × W × H`) 검증, 90° 수평 회전 최적화, 최대 탑재중량 검사
   - 3D 비겹침(AABB), `바닥전용/중량물` `y=0` 강제, 하부 지지율 `>= 75%` 및 무게중심 지지 검증, `파손주의` 상부 적재 금지, `위험물 ↔ 콜드체인` 최소 `40 cm` 격리
   - 종방향(Pitch) 허용 무게중심 구간 및 횡방향(Roll) 좌·우 편차 최소화 최적화
   - 단일 기체 용량 초과 시 **다중 편대 자동 분할(Multi-Sortie Fleet Dispatch)** 및 마지막 호기 다운사이징

3. **인터랙티브 3D 화물실 시뮬레이터 (`src/components/CargoHold3D.tsx`)**
   - 비례 반투명 기체 동체 외형 투시(노즈·날개·수직미익·후방 램프)
   - 화물실 데크 그리드, 미터 스테이션 눈금, 롤러 트랙, 허용 CG 안전 구간 표시
   - 실시간 3D 무게중심(CG) 수직 투영 마커(정상: 에메랄드, 이탈: 크림슨)
   - 카테고리별 색상 구분 화물 박스, 식별코드/중량 텍스처 라벨, 클릭 시 상세 좌표 HUD 표시
   - 카메라 프리셋(`3D 등각`, `측면 Pitch CG`, `상단 Roll CG`, `후방 도어`) 및 **단계별 적재 순서 애니메이션 재생 슬라이더**

## Supabase 클라우드 DB 연결 방법

별도 환경변수 없이도 앱 우측 상단 **데이터 연동** 창에서 연결할 수 있습니다.

1. Supabase 프로젝트를 생성한 뒤 **SQL Editor**에서 [`supabase/schema.sql`](./supabase/schema.sql)을 실행합니다.
2. 앱 상단 **데이터 연동** 버튼 → **Supabase 클라우드 연결**에 `Project URL`과 `Anon Public Key`를 입력하고 연결 테스트 후 저장합니다.
3. 환경변수로 고정 배포(Vercel 등)하려면 아래 값을 설정하세요.
   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_ANON_KEY
   ```

> `supabase/schema.sql`의 RLS 정책은 빠른 프로토타이핑을 위한 공개 정책입니다. 다중 사용자 실서비스 운영 시에는 Supabase Auth를 연결하고 `auth.uid()` 기반 정책으로 전환하세요.

## 로컬 실행

```bash
npm install
npm run dev
```

프로덕션 빌드:

```bash
npm run build
npm run preview
```
