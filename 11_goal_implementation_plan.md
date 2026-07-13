# Goal-Based Implementation Plan

각 GOAL은 독립적으로 검증 가능한 크기로 나눈다. 다음 GOAL로 넘어가기 전에 종료 조건을 충족해야 한다.

## GOAL 0 — Upstream Evaluation Fork

### 목적

CodeGraphy V4가 제품 기반으로 실제 사용 가능한지 확인한다.

### 작업

- 평가용 fork 생성
- upstream remote 설정
- Windows x64 빌드
- root build/test/lint/typecheck
- core CLI index/status 실행
- Tier 1 샘플 4개 인덱싱
- Electron child process에서 core import 실험
- LadybugDB/Tree-sitter native packaging 조사

### 산출물

- evaluation report
- compatibility matrix
- known limitations
- upstream patch 후보

### 종료 조건

- Windows에서 core build 및 최소 index 성공
- `indexCodeGraphyWorkspace` 호출 성공
- graph cache 읽기 성공
- 치명적인 라이선스 문제 없음
- Electron 배포가 불가능하다는 blocker 없음

---

## GOAL 1 — Product Monorepo Bootstrap

### 작업

- pnpm/Turbo monorepo
- Electron + React + Vite
- strict TypeScript
- Vitest/Playwright
- feature-first folder rule
- CI build/lint/typecheck/test
- local-only security defaults
- blank 3-panel shell

### 종료 조건

- packaged Windows app 실행
- renderer에 Node API 노출 없음
- preload allowlist 테스트 통과
- 3개 패널 resize 및 layout persistence

---

## GOAL 2 — Analysis Contract and CodeGraphy Adapter

### 작업

- `AnalysisEnginePort`
- exact core dependency
- workspace inspect/status
- full index
- cache read
- node/edge/symbol mapping
- progress/cancel
- adapter contract tests

### 종료 조건

- UI 없이 CLI test harness에서 fixture index
- canonical snapshot 생성
- source range 변환 정확
- upstream 타입이 adapter 밖으로 노출되지 않음

---

## GOAL 3 — Canonical Graph and Query Layer

### 작업

- node/edge/evidence schema
- deterministic IDs
- neighborhood query
- incoming/outgoing
- bounded path
- filter
- projection cache
- schema migration

### 종료 조건

- 동일 fixture 반복 index 결과 결정적
- 1-hop/2-hop query 정확
- cache version mismatch 안전 복구
- 10,000 node synthetic query 성능 기준 통과

---

## GOAL 4 — Workspace and File Explorer

### 작업

- project open
- recent list
- lazy tree
- icon/language
- ignore state
- outline
- file operations command bus
- watcher

### 종료 조건

- 100,000-entry synthetic tree에서 UI freeze 없음
- 파일 선택 이벤트가 editor와 graph selection store로 전달
- workspace 밖 path 거부
- 외부 create/delete/rename 반영

---

## GOAL 5 — Graph Canvas

### 작업

- renderer abstraction
- 2D force graph
- zoom/pan/select/drag
- node/edge styles
- focus neighborhood
- depth/filter
- LOD
- layout persistence
- export

### 종료 조건

- mouse wheel zoom 정상
- 3,000 visible node 목표 FPS
- selected node와 edge keyboard 접근
- 전체 graph 대신 projection만 렌더링
- renderer 교체 가능한 port 유지

---

## GOAL 6 — Monaco Editor and Navigation

### 작업

- Monaco tabs
- preview/pinned tab
- file read
- source reveal
- dirty state
- safe save
- conflict dialog
- navigation history

### 종료 조건

- graph symbol 클릭 시 정확한 줄/열
- tree 선택과 graph 선택이 순환 없이 동기화
- 외부 변경 dirty conflict 방지
- CRLF/BOM fixture 보존

---

## GOAL 7 — Incremental Graph Refresh

### 작업

- watcher batching
- changed-file refresh
- graph patch protocol
- stale relation removal
- stable layout update
- branch change handling

### 종료 조건

- 한 파일 저장 후 전체 index를 실행하지 않음
- 단일 파일 갱신 목표 시간 충족
- 삭제된 symbol/edge가 남지 않음
- 선택과 pin 위치가 가능한 범위에서 유지

---

## GOAL 8 — Search, Filters, and Relationship Inspector

### 작업

- quick open
- symbol search
- ripgrep
- relation inspector
- evidence view
- impact mode
- path mode
- favorites/history

### 종료 조건

- 검색 첫 결과 목표 시간
- evidence 클릭 시 source range 이동
- ambiguous/unresolved 상태가 명확히 표시
- path node limit와 timeout 처리

---

## GOAL 9 — Tier 1 Language Certification

### 작업

- C# fixture
- TypeScript/JavaScript fixture
- Kotlin fixture
- Python fixture
- precision/recall report
- false positive triage
- upstream issue/patch

### 종료 조건

- 정의된 정확도 기준 충족
- 모든 symbol location 정확
- 지원 한계 문서화
- language badge에 certified/experimental 표시

---

## GOAL 10 — Plugin Host and VB6 Baseline

### 작업

- product plugin contract
- plugin host process
- capability manifest
- timeout/crash isolation
- local linked plugin
- VB6 project/module/symbol extraction

### 종료 조건

- plugin crash가 앱을 종료하지 않음
- output schema validation
- VB6 기본 symbol graph 표시
- heuristic 관계가 exact로 표시되지 않음

---

## GOAL 11 — Release Hardening

### 작업

- updater 정책
- code signing
- SBOM
- third-party notices
- crash recovery
- cache repair
- accessibility
- Windows installer/uninstaller
- clean VM validation

### 종료 조건

- release checklist 전부 통과
- 네트워크 차단 상태 핵심 기능 정상
- source upload/telemetry 없음 검증
- 사용자 프로젝트 파일을 uninstall이 삭제하지 않음

---

## GOAL 12 — Production Release

### 작업

- onboarding
- sample project
- diagnostics export
- user documentation
- known limitations
- versioning/migration
- rollback package

### 종료 조건

- 신규 사용자가 문서 없이 프로젝트를 열고 graph→code 탐색 가능
- cache migration/rollback test
- critical/open blocker 0
- release artifact hash와 서명 공개
