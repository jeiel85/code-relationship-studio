# Code Relationship Studio Design Bundle

이 문서는 CodeGraphy V4를 검증용으로 포크하고, `@codegraphy-dev/core`를 분석 엔진으로 활용하여
독립 데스크톱 코드 관계 탐색기를 구현하기 위한 설계 묶음이다.

- 작성 기준일: 2026-07-12
- 검토한 upstream: `joesobo/CodeGraphyV4`
- 검토한 upstream HEAD: `eb3e51df492ba334d6ac20ddeea8315575b19c85`
- 검토한 core package version: `1.7.2`
- 제품명: **미정**. 문서에서는 임시 명칭 `Code Relationship Studio`를 사용한다.
- 목표 플랫폼: Windows x64 우선, macOS/Linux 후속
- 기본 정책: 로컬 전용, 로그인 없음, 광고 없음, 원격 분석 없음, 텔레메트리 기본 비활성

## 핵심 결론

이 프로젝트는 CodeGraphy V4 전체를 제품 저장소로 포크하여 개조하지 않는다.

1. `codegraphy-evaluation` 저장소를 만들어 upstream 빌드·정확도·성능을 검증한다.
2. 별도의 제품 저장소 `code-relationship-studio`를 만든다.
3. 제품은 `@codegraphy-dev/core`를 정확한 버전으로 고정한다.
4. 모든 upstream 호출은 `packages/codegraphy-adapter` 내부로 격리한다.
5. 제품 고유의 그래프 모델, Electron UI, Monaco Editor, 파일 트리, 검색 및 저장 기능은 새로 구현한다.
6. upstream 변경은 호환성 테스트를 통과한 경우에만 수용한다.

## 문서 구성

| 파일 | 내용 |
|---|---|
| `00_executive_summary.md` | 제품 방향과 최종 권고 |
| `01_product_requirements.md` | 기능·비기능 요구사항 |
| `02_upstream_fork_strategy.md` | 포크, 의존성, upstream 동기화 전략 |
| `03_system_architecture.md` | 프로세스·패키지·IPC 아키텍처 |
| `04_graph_domain_model.md` | 노드·엣지·근거·신뢰도 모델 |
| `05_indexing_and_language_analysis.md` | 전체·증분 인덱싱과 언어 분석 |
| `06_desktop_ui_ux.md` | 파일 트리, 그래프, 에디터 UX |
| `07_editor_and_file_operations.md` | 편집, 저장, 충돌, 파일 작업 |
| `08_plugin_and_extension_model.md` | 플러그인 격리와 권한 모델 |
| `09_security_privacy_and_licensing.md` | Electron 보안, 로컬 정책, MIT 준수 |
| `10_testing_and_quality.md` | 테스트 피라미드와 품질 게이트 |
| `11_goal_implementation_plan.md` | 단계별 GOAL과 종료 조건 |
| `12_risks_and_mitigations.md` | 기술·제품·라이선스 위험 |
| `13_acceptance_criteria.md` | 제품 완료 판정 기준 |
| `14_repository_bootstrap.md` | 저장소 생성 및 초기 명령 |
| `15_source_references.md` | 검증 근거와 출처 |
| `implementation_backlog.csv` | 구현 백로그와 의존성 |
| `schemas/` | 제품 자체 데이터 계약 초안 |
| `adr/` | 주요 아키텍처 결정 기록 |
| `templates/` | upstream 평가 및 동기화 템플릿 |
| `diagrams/` | Mermaid 다이어그램 원본 |

## 권장 읽기 순서

`00 → 02 → 03 → 04 → 05 → 06 → 11 → 13`


---

# Executive Summary

## 1. 만들 제품

소스 프로젝트를 파일 트리와 관계 그래프로 탐색하고, 그래프에서 심볼을 선택하면 실제 소스 위치를
우측 에디터에 표시하는 독립 데스크톱 애플리케이션을 만든다.

기본 화면은 다음 세 영역이다.

- 좌측: 프로젝트 파일 트리와 심볼 아웃라인
- 중앙: 파일·클래스·함수·멤버·전역 변수·상수의 관계 그래프
- 우측: Monaco 기반 코드 에디터와 참조/호출자/피호출자 패널

## 2. CodeGraphy 활용 결론

CodeGraphy V4의 현재 코어는 VS Code에 의존하지 않는 headless 분석 엔진이다. 코어는 파일 탐색,
Tree-sitter 기반 언어 분석, 심볼과 관계 생성, LadybugDB 그래프 캐시, 플러그인 실행, 그래프 질의를
제공한다. 따라서 분석 기능을 처음부터 다시 만들 이유가 없다.

하지만 CodeGraphy의 VS Code 확장 UI를 독립 앱으로 직접 전환하는 것은 권장하지 않는다.

- VS Code Webview 및 Extension API 결합이 존재한다.
- 제품의 3패널 UX와 파일 편집 수명주기가 다르다.
- upstream 공개 표면이 계속 변경될 수 있다.
- 제품 그래프 모델을 upstream 모델과 동일하게 만들면 향후 교체가 어렵다.

## 3. 최종 저장소 전략

### 저장소 A — 평가용 포크

`jeiel85/codegraphy-evaluation`

- upstream을 가능한 한 변경 없이 추적한다.
- 제품 기능을 개발하지 않는다.
- Windows 빌드, 네이티브 의존성, 언어 정확도, 성능만 검증한다.
- `main`은 upstream `main`을 미러링한다.
- 실험은 `evaluation/*` 브랜치에서 한다.

### 저장소 B — 독립 제품

`jeiel85/code-relationship-studio`

- 독립 Electron 애플리케이션
- `@codegraphy-dev/core@1.7.2` 정확 버전 고정
- `codegraphy-adapter`만 upstream 타입과 함수를 안다.
- 제품 내부는 자체 `CanonicalGraph` 계약을 사용한다.
- CodeGraphy가 교체되더라도 UI와 제품 도메인은 유지한다.

## 4. 권장 기술 스택

| 영역 | 선택 |
|---|---|
| Desktop shell | Electron |
| UI | React + TypeScript + Vite |
| State | Zustand 또는 명시적 feature store |
| Editor | Monaco Editor |
| Graph first renderer | `react-force-graph-2d` 호환 계층 |
| Future large graph renderer | Sigma.js/WebGL 검토 |
| Analysis | `@codegraphy-dev/core` |
| Graph storage | upstream LadybugDB cache + 제품 projection cache |
| File watcher | Chokidar |
| Text search | bundled ripgrep |
| Validation | Zod |
| Unit/integration | Vitest |
| UI E2E | Playwright Electron |
| Packaging | electron-builder 또는 Electron Forge |
| Monorepo | pnpm workspaces + Turbo |

Electron을 선택하는 이유는 CodeGraphy Core가 Node.js 20 이상과 네이티브 Node 모듈을 사용하기 때문이다.
Tauri에서 Node 분석 프로세스를 별도로 운영하면 배포 구조가 이중화되어 초기 복잡도가 증가한다.

## 5. 제품 범위

이 제품은 VS Code 전체를 다시 만드는 IDE가 아니다.

**포함한다**

- 프로젝트 열기
- 파일 탐색
- 심볼 및 관계 인덱싱
- 관계 그래프 탐색
- 코드 미리보기와 제한된 편집
- 파일 저장, 변경 감지, 충돌 방지
- 그래프 검색, 필터, 깊이 탐색
- 영향 범위와 호출 경로 탐색
- 로컬 캐시와 프로젝트 설정
- 선택적 LSP 연동

**초기 범위에서 제외한다**

- 디버거
- 빌드 시스템 통합
- 터미널 에뮬레이터
- 확장 마켓플레이스
- 원격 협업
- 클라우드 동기화
- 임의 npm 플러그인의 무경고 자동 실행

## 6. 언어 지원 정책

CodeGraphy Core가 인식하는 언어와 제품이 품질을 보증하는 언어를 구분한다.

- Baseline recognized: upstream core가 제공하는 전체 언어
- Certified Tier 1: C#, TypeScript/JavaScript, Kotlin, Python
- Certified Tier 2: Dart, Java, Rust, Go
- Experimental: C/C++, Swift, Ruby, PHP, Lua, Scala, Objective-C, Pascal, Haskell
- Future custom plugin: VB6

Tier 1 언어는 실제 사용자 프로젝트와 고정 fixture를 이용해 호출·참조·상속 정확도를 검증한다.

## 7. 가장 중요한 성공 조건

1. 그래프의 각 관계가 실제 소스 위치와 분석 근거를 제시한다.
2. 분석이 불확실한 관계를 확정 관계처럼 표시하지 않는다.
3. 대규모 프로젝트에서도 전체 그래프를 무조건 렌더링하지 않는다.
4. 한 파일 변경 후 전체 프로젝트를 재분석하지 않는다.
5. CodeGraphy 업데이트가 제품 전체를 깨뜨리지 않는다.
6. 소스 코드가 사용자의 PC 밖으로 전송되지 않는다.


---

# Product Requirements

## 1. 사용자 문제

대규모 프로젝트에서 개발자는 파일명과 검색 결과만으로 다음 질문에 답하기 어렵다.

- 이 함수는 누가 호출하는가?
- 이 멤버 변수는 어디에서 읽고 수정되는가?
- 이 상수를 변경하면 어디에 영향이 가는가?
- 이 클래스가 어떤 인터페이스와 상속 관계를 가지는가?
- 특정 기능을 구성하는 파일과 심볼은 무엇인가?
- 처음 보는 프로젝트에서 어디부터 읽어야 하는가?

제품은 코드를 관계 그래프로 표현하되, 그래프와 실제 코드를 항상 왕복할 수 있어야 한다.

## 2. 핵심 사용자 흐름

### UC-01 프로젝트 열기

1. 사용자가 폴더를 선택한다.
2. 앱이 Git root와 언어 구성을 감지한다.
3. 기존 캐시 상태를 확인한다.
4. 캐시가 없거나 오래되었으면 인덱싱을 제안하거나 자동 수행한다.
5. 파일 트리와 초기 프로젝트 개요 그래프를 표시한다.

### UC-02 파일에서 그래프로 이동

1. 파일 트리에서 파일을 선택한다.
2. 에디터에 파일을 연다.
3. 중앙 그래프는 해당 파일과 1-hop 관계를 표시한다.
4. 파일 내부 심볼을 펼치면 클래스, 함수, 변수, 상수가 나타난다.

### UC-03 그래프에서 코드로 이동

1. 사용자가 함수 노드를 클릭한다.
2. 에디터가 정확한 파일과 범위를 연다.
3. 심볼 정의 범위를 강조한다.
4. 우측 보조 패널에 호출자, 피호출자, 참조, 타입 관계를 표시한다.

### UC-04 영향 범위 탐색

1. 노드의 컨텍스트 메뉴에서 `Show impact`를 선택한다.
2. 앱이 방향, 관계 종류, 최대 깊이를 입력받는다.
3. 관련 부분 그래프만 표시한다.
4. 각 엣지에 분석 근거와 신뢰도를 표시한다.

### UC-05 코드 편집

1. 에디터에서 코드를 수정한다.
2. 저장 시 원자적 파일 쓰기를 수행한다.
3. 파일 watcher가 자기 저장 이벤트와 외부 변경을 구분한다.
4. 변경 파일과 영향받은 분석 단위만 재인덱싱한다.
5. 변경된 그래프 부분을 애니메이션으로 갱신한다.

## 3. 기능 요구사항

### FR-100 Workspace

- FR-101: 로컬 폴더 열기
- FR-102: 최근 프로젝트 목록
- FR-103: 다중 루트 workspace는 후속 지원
- FR-104: `.gitignore` 및 사용자 exclude 적용
- FR-105: 프로젝트별 설정 저장
- FR-106: 캐시 상태 `fresh/stale/missing/unusable` 표시

### FR-200 File Explorer

- FR-201: VS Code와 유사한 계층형 파일 트리
- FR-202: 대규모 폴더 lazy loading
- FR-203: 새 파일, 새 폴더, 이름 변경, 삭제
- FR-204: Git ignored 파일 muted 표시
- FR-205: 파일 아이콘과 언어 표시
- FR-206: 선택 파일의 심볼 아웃라인

### FR-300 Graph

- FR-301: 마우스 휠 줌
- FR-302: pan, box selection, multi-selection
- FR-303: 노드 드래그와 위치 pin
- FR-304: 파일·폴더·패키지·심볼 노드
- FR-305: 관계 종류별 필터
- FR-306: 방향 및 최대 깊이 설정
- FR-307: focus neighborhood 모드
- FR-308: layout 변경
- FR-309: 검색 결과 강조
- FR-310: 그래프 JSON/PNG/SVG export
- FR-311: unresolved 및 heuristic 관계 표시
- FR-312: source evidence 열기

### FR-400 Editor

- FR-401: Monaco syntax highlighting
- FR-402: 정의 위치로 이동
- FR-403: multi-tab 및 preview tab
- FR-404: dirty 상태
- FR-405: 저장, 되돌리기, 외부 변경 감지
- FR-406: 찾기/바꾸기
- FR-407: 호출자·피호출자·참조 목록
- FR-408: 선택적 LSP hover, diagnostics, definition
- FR-409: binary/oversized file 안전 처리

### FR-500 Search and Query

- FR-501: 파일명 fuzzy search
- FR-502: 심볼명 search
- FR-503: ripgrep text search
- FR-504: relation query
- FR-505: shortest/bounded path
- FR-506: 최근 방문 심볼
- FR-507: 즐겨찾기

### FR-600 Indexing

- FR-601: full indexing
- FR-602: changed-file incremental indexing
- FR-603: 취소 가능
- FR-604: 진행률 및 처리 파일 표시
- FR-605: 실패 파일 격리
- FR-606: cache version migration
- FR-607: 분석기별 provenance 기록
- FR-608: index corruption 감지와 복구

## 4. 비기능 요구사항

### 성능 목표

아래 값은 구현 완료 판정을 위한 목표치이며 현재 CodeGraphy의 성능을 주장하는 수치가 아니다.

| 시나리오 | 목표 |
|---|---:|
| 1,000개 이하 소스 파일 최초 인덱싱 | 15초 이하 |
| 5,000개 이하 소스 파일 최초 인덱싱 | 75초 이하 |
| 단일 파일 변경 증분 갱신 | 2초 이하 |
| 3,000개 visible node 조작 | 평균 50 FPS 이상 |
| 10,000개 visible node 조작 | 평균 25 FPS 이상 |
| 파일 선택 후 에디터 표시 | 150ms 이하 |
| 심볼 선택 후 위치 이동 | 100ms 이하 |
| 검색 첫 결과 | 300ms 이하 |

측정 장비, fixture, warm/cold cache 여부를 성능 보고서에 기록한다.

### 신뢰성

- 앱 강제 종료 후 cache가 손상되지 않아야 한다.
- index 작업 중 종료되어도 이전 정상 cache를 유지한다.
- 파일 저장은 임시 파일 + atomic replace 또는 플랫폼 안전 쓰기를 사용한다.
- 외부 변경이 있는 dirty 파일을 자동 덮어쓰지 않는다.

### 개인정보

- 기본 상태에서 네트워크 요청 0건
- 텔레메트리 없음
- 로그인 없음
- 프로젝트 소스 업로드 없음
- plugin 설치는 명시적 사용자 행동으로만 수행

### 접근성

- 키보드로 모든 주요 기능 접근
- 그래프 색상만으로 관계를 구분하지 않음
- 노드 종류는 아이콘, 모양, 텍스트를 함께 사용
- 고대비 테마 지원
- 줌과 글꼴 크기 독립 조절

## 5. 명시적 비목표

- 완전한 IDE 대체
- 컴파일러 수준의 100% 정적 해석
- 동적 언어의 모든 runtime dispatch 해석
- 생성 코드와 reflection의 완전한 연결
- 모든 언어에 동일한 분석 정확도


---

# Upstream Fork and Dependency Strategy

## 1. 왜 평가용 포크가 필요한가

NPM 패키지만 사용하면 다음을 검증하기 어렵다.

- Windows x64에서 전체 upstream 테스트가 통과하는지
- Tree-sitter 및 LadybugDB 네이티브 모듈이 Electron과 호환되는지
- core 공개 API의 실제 변경 빈도
- 특정 언어 분석기의 결함을 upstream에 기여할 수 있는지
- 내부 구현을 읽어 adapter 경계를 올바르게 잡았는지

따라서 포크는 필요하지만 제품 저장소로 사용하지 않는다.

## 2. 저장소 운영 모델

### 평가용 포크

```text
origin   = git@github.com:jeiel85/codegraphy-evaluation.git
upstream = https://github.com/joesobo/CodeGraphyV4.git
```

브랜치 규칙:

```text
main                 upstream/main의 깨끗한 추적 브랜치
evaluation/windows   Windows 빌드 및 패키징 실험
evaluation/accuracy  언어 분석 정확도 fixture
evaluation/electron  Electron native module 호환성 실험
contrib/*            upstream 제출 예정 수정
```

금지사항:

- `main`에 제품 브랜딩 추가
- 제품 UI 추가
- 제품 전용 설정 포맷 추가
- upstream과 무관한 대규모 리팩터링
- 원본 저작권 고지 삭제

### 독립 제품 저장소

```text
code-relationship-studio/
  apps/desktop
  packages/codegraphy-adapter
  packages/graph-domain
  packages/workspace
  packages/editor
  packages/graph-renderer
  packages/plugin-host
```

## 3. 초기 의존 방식

제품 저장소에서는 다음처럼 정확 버전을 사용한다.

```json
{
  "dependencies": {
    "@codegraphy-dev/core": "1.7.2",
    "@codegraphy-dev/plugin-api": "<exact-compatible-version>"
  }
}
```

- caret(`^`)와 tilde(`~`)를 사용하지 않는다.
- lockfile을 커밋한다.
- Renovate/Dependabot 자동 merge를 금지한다.
- core update는 별도 compatibility PR에서 수행한다.

## 4. Adapter 경계

제품 코드에서 `@codegraphy-dev/core`를 import할 수 있는 위치는 오직
`packages/codegraphy-adapter`이다.

```ts
export interface AnalysisEnginePort {
  inspectWorkspace(root: string): Promise<WorkspaceInspection>;
  indexWorkspace(request: IndexWorkspaceRequest): Promise<IndexResult>;
  refreshChangedFiles(request: RefreshFilesRequest): Promise<RefreshResult>;
  readGraph(request: ReadGraphRequest): Promise<CanonicalGraphSnapshot>;
  querySymbols(query: SymbolQuery): Promise<CanonicalSymbol[]>;
  findPaths(query: PathQuery): Promise<CanonicalPath[]>;
  dispose(): Promise<void>;
}
```

금지 예:

```ts
// apps/desktop에서 금지
import { indexCodeGraphyWorkspace } from '@codegraphy-dev/core';
```

허용 예:

```ts
import { AnalysisEnginePort } from '@product/analysis-contract';
```

## 5. Mapping 정책

CodeGraphy 타입을 제품 저장소에 그대로 노출하지 않는다.

```text
CodeGraphy IGraphNode
        ↓
CodeGraphyMapper
        ↓
CanonicalGraphNode
        ↓
RendererProjection
```

매핑 시 보존할 필드:

- upstream node/edge id
- source path
- symbol kind
- source range
- analyzer/plugin provenance
- relation kind
- metadata
- 원본 payload의 schema version

제품이 추가할 필드:

- canonical id
- confidence
- resolution status
- UI grouping
- visit/favorite state
- projection visibility
- product cache version

## 6. Upstream 업데이트 절차

1. 평가용 포크의 `main`을 upstream 최신으로 fast-forward한다.
2. upstream changelog와 `packages/core/src/index.ts` export diff를 검토한다.
3. core package version을 평가 브랜치에서 갱신한다.
4. adapter contract tests를 실행한다.
5. 4개 Tier 1 언어 fixture를 재인덱싱한다.
6. snapshot graph diff를 검토한다.
7. Electron Windows packaged build smoke test를 실행한다.
8. 성능 regression이 기준치를 넘으면 업데이트를 보류한다.
9. 통과하면 제품 저장소에 compatibility PR을 연다.

## 7. Upstream 변경 수용 기준

다음 중 하나라도 발생하면 자동 업데이트하지 않는다.

- canonical node 수가 설명 없이 5% 이상 변함
- ground-truth relation precision이 2%p 이상 하락
- full index 시간이 15% 이상 증가
- incremental index 시간이 20% 이상 증가
- native module packaging 실패
- adapter가 3개 이상의 별도 compatibility branch를 요구
- cache migration이 destructive함

## 8. 소스 vendoring 전환 조건

NPM 의존을 기본으로 유지한다. 다음 조건에서만 core source vendoring 또는 maintained fork를 검토한다.

- 필요한 버그 수정이 upstream에 장기간 반영되지 않음
- 공개 API가 반복적으로 breaking change
- 제품에 필수인 캐시 또는 query 기능이 export되지 않음
- upstream 패키지 배포가 중단됨
- Electron ABI 대응이 upstream 일정과 맞지 않음

vendoring 시에도 MIT 고지와 변경 내역을 유지한다.


---

# System Architecture

## 1. 프로세스 구성

```mermaid
flowchart LR
    R[Electron Renderer<br/>React + Monaco + Graph] -->|typed IPC| M[Electron Main]
    M -->|request/event protocol| A[Analysis Utility Process]
    M -->|request/event protocol| F[File System Service]
    M -->|request/event protocol| S[Search Process<br/>ripgrep]
    A --> C[CodeGraphy Adapter]
    C --> CG[@codegraphy-dev/core]
    CG --> LC[(.codegraphy/graph.lbug)]
    A --> PC[(Product Projection Cache)]
    M --> W[File Watcher]
    M --> P[Plugin Host Process]
```

## 2. 프로세스 책임

### Renderer

- UI 렌더링
- 화면 상태와 사용자 선택
- Monaco model 관리
- visible graph projection
- 그래프 layout state
- 직접적인 Node.js 파일 접근 금지
- upstream core import 금지

### Main

- 창 수명주기
- workspace 권한
- IPC validation
- 파일 작업
- watcher
- analysis process 관리
- crash recovery
- application settings
- deep link와 protocol 제한

### Analysis Utility Process

- CodeGraphy adapter
- full/incremental indexing
- graph cache query
- canonical graph mapping
- CPU 집약적 분석
- 취소와 progress event
- renderer crash와 독립

Electron `utilityProcess` 또는 별도 Node child process를 사용한다. 분석 작업을 main thread에서 실행하지 않는다.

### Plugin Host

- 선택적으로 설치된 plugin 실행
- 기본 분석 프로세스와 분리
- crash 격리
- plugin별 timeout과 메모리 제한
- 명시적으로 신뢰된 plugin만 실행

## 3. 패키지 구조

```text
apps/
  desktop/
    src/main/
    src/preload/
    src/renderer/

packages/
  analysis-contract/
  codegraphy-adapter/
  graph-domain/
  graph-query/
  graph-projection/
  graph-renderer/
  workspace-model/
  file-operations/
  editor-bridge/
  search/
  plugin-contract/
  plugin-host/
  settings/
  diagnostics/
  test-fixtures/
```

### 의존 방향

```text
apps/desktop
  ├─ graph-renderer
  ├─ editor-bridge
  ├─ workspace-model
  └─ analysis-contract

codegraphy-adapter
  ├─ analysis-contract
  ├─ graph-domain
  └─ @codegraphy-dev/core

graph-renderer
  └─ graph-domain

plugin-host
  └─ plugin-contract
```

`graph-domain`은 Electron, React, Monaco, CodeGraphy에 의존하지 않는다.

## 4. IPC 원칙

- 모든 메시지는 discriminated union
- preload에서 allowlist API만 노출
- Zod로 양쪽 검증
- request id, workspace id, cancellation id 포함
- 파일 경로는 workspace root 밖으로 탈출할 수 없음
- 대용량 graph는 pagination 또는 chunk stream
- renderer에서 임의 채널명 전송 금지

예시:

```ts
type DesktopRequest =
  | {{ type: 'workspace/open'; requestId: string; path: string }}
  | {{ type: 'index/start'; requestId: string; workspaceId: string; mode: 'full' | 'incremental' }}
  | {{ type: 'graph/neighborhood'; requestId: string; nodeId: string; depth: number }}
  | {{ type: 'file/read'; requestId: string; path: string }}
  | {{ type: 'file/write'; requestId: string; path: string; expectedVersion: string; content: string }};
```

## 5. 캐시 계층

### Upstream Graph Cache

- 위치: `<workspace>/.codegraphy/graph.lbug`
- 소유자: CodeGraphy Core
- 제품이 schema를 직접 수정하지 않음

### Product Projection Cache

- 위치 기본값: 사용자 app data
- workspace 내부 저장은 opt-in
- canonical node id, UI projection, layout pin, query indexes 저장
- source code 원문 저장 금지
- cache key에 다음 포함:
  - workspace fingerprint
  - product graph schema version
  - CodeGraphy core version
  - plugin set fingerprint
  - workspace settings fingerprint

## 6. 오류 격리

- 분석 프로세스 crash: UI는 파일 탐색과 편집을 유지
- cache corruption: cache 격리 후 재인덱싱
- plugin crash: 해당 plugin disable 제안
- renderer crash: dirty buffer 복구 journal 사용
- file watcher overflow: full rescan 수행
- query timeout: partial result와 timeout 상태 반환

## 7. Observability

외부 텔레메트리는 없지만 로컬 진단은 제공한다.

- 구조화된 JSONL 로그
- 개인정보가 포함될 수 있는 파일 내용은 로그 금지
- 경로는 사용자 선택 시 redact export
- index phase별 시간
- analyzer별 오류 수
- node/edge 수
- memory high-water mark
- crash report 로컬 저장
- 사용자가 직접 export할 때만 파일 생성


---

# Canonical Graph Domain Model

## 1. 자체 모델이 필요한 이유

upstream 그래프 모델은 CodeGraphy 기능과 버전에 맞춰 변경될 수 있다. 제품 UI와 저장 형식이 upstream
타입을 직접 사용하면 업데이트 비용이 전체 애플리케이션으로 전파된다. 따라서 제품 내부 표준 모델을 둔다.

## 2. 노드 종류

```ts
type CanonicalNodeKind =
  | 'workspace'
  | 'directory'
  | 'package'
  | 'namespace'
  | 'module'
  | 'file'
  | 'class'
  | 'interface'
  | 'struct'
  | 'enum'
  | 'typeAlias'
  | 'function'
  | 'method'
  | 'constructor'
  | 'property'
  | 'field'
  | 'variable'
  | 'constant'
  | 'parameter'
  | 'test'
  | 'externalPackage'
  | 'unknown';
```

## 3. 엣지 종류

```ts
type CanonicalEdgeKind =
  | 'contains'
  | 'imports'
  | 'typeImports'
  | 'calls'
  | 'references'
  | 'reads'
  | 'writes'
  | 'inherits'
  | 'implements'
  | 'overrides'
  | 'instantiates'
  | 'returns'
  | 'typeOf'
  | 'tests'
  | 'dependsOn'
  | 'aliases'
  | 'unresolved';
```

upstream 관계가 더 세밀하거나 plugin-specific이면 `rawKind`에 보존하고, canonical kind로 가장 가까운
분류를 제공한다. 의미를 잃는 매핑은 하지 않고 `unknown` 또는 `unresolved`로 남긴다.

## 4. 관계 정확도 모델

```ts
type ResolutionStatus =
  | 'exact'
  | 'inferred'
  | 'heuristic'
  | 'ambiguous'
  | 'unresolved';

interface RelationConfidence {
  status: ResolutionStatus;
  score?: number;      // analyzer가 실제 근거를 제공할 때만 사용
  reasonCode: string;  // 예: SAME_FILE_SYMBOL, TYPE_RESOLVED, NAME_ONLY
}
```

`score`는 근거 없이 임의 계산하지 않는다. 분석기가 점수 의미를 정의하지 않으면 status와 reason만 사용한다.

UI 규칙:

- exact: 일반 실선
- inferred: 점선 또는 배지
- heuristic: 경고 배지
- ambiguous: 후보 수 표시
- unresolved: target placeholder

색상만으로 상태를 구분하지 않는다.

## 5. Source Evidence

모든 관계는 가능하면 근거를 가진다.

```ts
interface SourceRange {
  path: string;
  start: { line: number; column: number };
  end: { line: number; column: number };
}

interface RelationEvidence {
  id: string;
  analyzerId: string;
  analyzerVersion?: string;
  source: SourceRange;
  target?: SourceRange;
  expression?: string;     // 원문 전체가 아닌 짧은 표시용
  resolutionReason: string;
}
```

라인과 컬럼은 내부적으로 0-based UTF-16 위치로 정규화한다. Tree-sitter byte offset과 Monaco UTF-16
position 변환을 adapter가 담당한다.

## 6. Canonical ID

```text
node-id =
  sha256(
    workspace-id +
    language +
    repo-relative-path +
    node-kind +
    qualified-name +
    normalized-signature
  )
```

요구사항:

- 동일 index에서 결정적
- 경로 separator 정규화
- 대소문자 민감도는 filesystem 정책 반영
- overload signature 구분
- anonymous symbol에 source anchor 사용
- upstream id는 별도 `sourceIds`에 보존

rename 안정성은 별도 `contentFingerprint`로 보조하되, rename 후 동일 노드라고 확정할 수 없으면 새 ID로 본다.

## 7. 핵심 타입

```ts
interface CanonicalGraphNode {
  id: string;
  kind: CanonicalNodeKind;
  name: string;
  qualifiedName?: string;
  language?: string;
  location?: SourceRange;
  parentId?: string;
  sourceIds: Array<{ provider: string; id: string }>;
  metadata: Record<string, string | number | boolean | null>;
}

interface CanonicalGraphEdge {
  id: string;
  kind: CanonicalEdgeKind;
  sourceId: string;
  targetId: string;
  direction: 'directed' | 'undirected';
  confidence: RelationConfidence;
  evidence: RelationEvidence[];
  rawKind?: string;
  metadata: Record<string, string | number | boolean | null>;
}

interface CanonicalGraphSnapshot {
  schemaVersion: number;
  workspaceId: string;
  generatedAt: string;
  engine: { id: string; version: string };
  nodes: CanonicalGraphNode[];
  edges: CanonicalGraphEdge[];
}
```

## 8. Graph Projection

저장 그래프와 표시 그래프를 구분한다.

```text
Canonical Graph
   ↓ query/filter/depth/group
Visible Projection
   ↓ renderer adaptation
Runtime Layout Graph
```

렌더러 노드에 물리 좌표, hover, selection 상태를 넣지 않는다. 이 상태는 renderer layer에만 존재한다.

## 9. 대규모 그래프 원칙

- 초기 화면에 전체 심볼을 펼치지 않음
- file/package overview부터 시작
- focus node 주변 N-hop만 materialize
- folder/package collapse
- 동일 종류 관계 bundle
- label은 zoom level에 따라 표시
- 10,000개 이상 visible node에서는 force simulation 자동 제한
- pin된 노드와 사용자의 탐색 context 유지


---

# Indexing and Language Analysis

## 1. 파이프라인

```mermaid
flowchart TD
    A[Workspace Inspection] --> B[File Discovery]
    B --> C[Language Classification]
    C --> D[Parse / Symbol Extraction]
    D --> E[File-local Relations]
    E --> F[Project-wide Resolution]
    F --> G[Plugin Enrichment]
    G --> H[CodeGraphy Graph Cache]
    H --> I[Canonical Mapping]
    I --> J[Projection Indexes]
```

## 2. Full Index

1. workspace path 정규화와 권한 확인
2. settings와 exclude fingerprint 계산
3. 파일 discovery
4. language routing
5. 파일별 분석
6. project-wide pre-analysis index 사용
7. plugin lifecycle 실행
8. 임시 graph cache 생성
9. cache validation
10. 성공 시 기존 cache와 교체
11. canonical projection 생성
12. UI에 snapshot version 전송

전체 작업은 취소 가능해야 하며, 취소 시 기존 정상 cache를 보존한다.

## 3. Incremental Index

변경 이벤트를 바로 처리하지 않고 150~300ms debounce window로 묶는다.

이벤트 종류:

- create
- modify
- delete
- rename 추정
- config change
- plugin change
- Git branch change

단일 파일 변경 흐름:

```text
watch event
  → content/version 확인
  → upstream engine state invalidation
  → changed file refresh
  → affected relation 재해석
  → graph patch 생성
  → canonical patch 적용
  → renderer patch 전송
```

full re-index 조건:

- settings의 include/exclude 변경
- analyzer/plugin version 변경
- cache schema 변경
- 대규모 branch checkout
- watcher overflow
- project-wide symbol index가 무효화되는 변경
- 변경 파일 비율이 임계치를 초과

임계치는 고정하지 않고 fixture를 통해 결정하며 설정 가능하게 한다.

## 4. 파일 버전

```ts
interface FileVersion {
  path: string;
  size: number;
  mtimeNs: string;
  contentHash?: string;
}
```

- 빠른 경로: size + mtime
- 충돌 또는 정확성 필요 시 content hash
- dirty editor buffer는 disk version과 별도 관리
- 저장 전 분석은 opt-in `analyzeUnsavedBuffer` 기능으로 후속 구현

## 5. 분석 정확도 등급

### Tier 1 Certified

C#, TypeScript/JavaScript, Kotlin, Python

각 언어 fixture에는 다음을 포함한다.

- namespace/module
- import alias
- class/interface
- inheritance/implementation
- overload
- constructor
- static/instance member
- local/global constant
- field read/write
- direct function call
- method call
- unresolved external dependency
- test-to-production relation

### Tier 2 Certified

Dart, Java, Rust, Go

Tier 1과 동일한 fixture 기준을 통과한 후 승격한다.

### VB6 전략

upstream core의 기본 지원 목록에 VB6는 없다. 별도 plugin을 설계한다.

1. 초기: 파일, Module/Class/Form, Sub/Function, Const, Declare, Implements 추출
2. 다음: call과 global/member reference
3. 다음: FRM/CTL 프로젝트 메타데이터와 VBP 관계
4. 한계: late binding, COM dispatch, default property는 heuristic 표시

VB6 관계를 정확하다고 가장하지 않고 confidence와 reason을 반드시 기록한다.

## 6. Ground Truth 평가

fixture마다 사람이 작성한 기대 관계 파일을 둔다.

```json
{
  "relations": [
    {
      "source": "OrderService.PlaceOrder",
      "kind": "calls",
      "target": "PaymentGateway.Pay",
      "expectedStatus": "exact"
    }
  ]
}
```

지표:

```text
precision = true_positive / (true_positive + false_positive)
recall    = true_positive / (true_positive + false_negative)
```

0으로 나누는 경우는 N/A로 표시한다. 언어와 관계 종류별로 분리해 보고한다.

초기 품질 게이트:

- Tier 1 direct call precision ≥ 0.95
- Tier 1 inheritance precision ≥ 0.98
- Tier 1 symbol location accuracy = 1.00
- ambiguous case를 exact로 잘못 표시하는 비율 ≤ 0.01
- crash 없이 분석되는 fixture 비율 = 1.00

이는 제품 목표이며 upstream의 현재 보장값이 아니다.

## 7. Generated and Vendor Code

기본 exclude:

- node_modules
- .git
- build/dist/out
- generated
- vendor
- binary assets
- minified files
- lockfiles

사용자는 포함할 수 있지만, 포함 시 성능 경고를 표시한다.

## 8. 실패 처리

- 한 파일 parser failure가 전체 index를 실패시키지 않음
- 오류 파일은 diagnostic node로 표시 가능
- analyzer id, file path, error code, stack redaction 기록
- 같은 오류 반복은 aggregate
- cache write 실패 시 기존 cache 유지


---

# Desktop UI and UX

## 1. 기본 레이아웃

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│ Project  Search  View  Graph  Index  Help                       Status      │
├───────────────┬──────────────────────────────────┬──────────────────────────┤
│ FILE EXPLORER │ CODE RELATIONSHIP GRAPH          │ CODE EDITOR              │
│               │                                  │                          │
│ ▾ src         │   [OrderService] ──calls──▶      │ OrderService.cs          │
│   ▾ service   │       [PaymentGateway]           │                          │
│     Order...  │          │                       │ 42  public void ...       │
│   ▾ model     │        reads                     │                          │
│               │          ▼                       ├──────────────────────────┤
│ OUTLINE       │       [MAX_RETRY]                │ RELATION DETAILS         │
│ class ...     │                                  │ Callers / Callees / Ref  │
├───────────────┴──────────────────────────────────┴──────────────────────────┤
│ Index: Fresh | 8,421 nodes | 13,208 edges | C# | branch: main              │
└─────────────────────────────────────────────────────────────────────────────┘
```

패널은 resize 가능하고 layout을 workspace별로 저장한다.

## 2. 탐색 원칙

- 한 번 클릭: preview와 선택
- 더블 클릭: pinned editor tab
- Enter: 선택 노드 열기
- Space: 노드 주변 관계 임시 펼치기
- Esc: 현재 focus layer 닫기
- Alt+Left/Right: 탐색 history
- Ctrl+P: 파일/심볼 quick open
- Ctrl+Shift+F: 전체 텍스트 검색
- F: selected node fit
- 0: 전체 visible graph fit
- +/-: zoom
- Ctrl/Cmd+click: 다중 선택

## 3. 파일 트리

### 기능

- virtualized tree
- lazy folder expansion
- Git ignored muted
- dirty/open 파일 배지
- 분석 오류 배지
- context menu
- reveal active editor
- filter input
- compact folder option

### 심볼 아웃라인

선택 파일의 심볼을 계층으로 표시한다.

```text
OrderService
  fields
    repository
    MAX_RETRY
  methods
    PlaceOrder(...)
    Validate(...)
```

아웃라인 클릭은 그래프와 에디터를 동시에 이동시킨다.

## 4. 그래프 기본 모드

### Overview

- package/folder/file 중심
- symbol은 접힘
- 신규 프로젝트 이해에 사용

### Symbol Focus

- 선택 파일 또는 심볼 주변 관계
- 기본 depth 1
- calls/references/inherits 우선

### Impact

- incoming/outgoing 방향 선택
- 관계 종류 선택
- depth와 node limit
- 변경 영향 분석

### Path

- source와 target 사이 bounded path
- 여러 경로가 있으면 길이와 관계 종류로 정렬

## 5. Zoom Level of Detail

| Zoom | 표시 |
|---|---|
| 매우 멀리 | package/folder cluster와 node count |
| 멀리 | file node와 주요 edge bundle |
| 중간 | 주요 symbol과 labels |
| 가까이 | 모든 visible symbol label, edge arrow |
| 매우 가까이 | signature, metric badge, evidence affordance |

label을 항상 렌더링하지 않는다. 화면 충돌과 GPU 부하를 줄인다.

## 6. 노드 선택 동기화

선택 상태의 단일 source of truth는 `NavigationSelection`이다.

```ts
interface NavigationSelection {
  workspaceId: string;
  nodeIds: string[];
  primaryNodeId?: string;
  source: 'tree' | 'graph' | 'editor' | 'search' | 'history';
  revealMode: 'none' | 'preview' | 'pinned';
}
```

tree, graph, editor가 서로 직접 호출하지 않고 selection store를 통해 동기화한다. 순환 이벤트는
`navigationTransactionId`로 방지한다.

## 7. 관계 상세 패널

엣지 또는 관계를 선택하면 다음을 표시한다.

- 관계 종류
- source와 target
- exact/inferred/heuristic 상태
- 분석기와 버전
- source evidence 목록
- 해당 코드 열기
- 같은 관계의 모든 evidence
- 왜 이 관계로 판단했는지 reason code
- raw upstream kind

## 8. Empty/Error States

- 프로젝트 미선택
- 인덱스 없음
- 인덱싱 중
- 분석기 미지원 파일
- cache 손상
- 관계 없음
- node limit 초과
- native module 오류

각 상태는 사용자가 취할 수 있는 한 가지 명확한 action을 제공한다.

## 9. 편집과 그래프 갱신 UX

저장 직후:

1. status bar에 `Updating graph…`
2. 이전 그래프는 유지
3. 변경 node/edge patch 수신
4. 삭제 edge fade-out, 신규 edge fade-in
5. 현재 선택이 삭제되면 가장 가까운 file node로 fallback
6. 재배치로 전체 그래프가 흔들리지 않도록 기존 좌표 보존


---

# Editor and File Operations

## 1. 에디터 역할

Monaco Editor를 사용하지만 VS Code 전체 워크벤치를 복제하지 않는다.

초기 필수:

- syntax highlighting
- line numbers
- minimap optional
- find/replace
- undo/redo
- multi-tab
- preview tab
- dirty state
- save/save all
- source range reveal
- read-only historical view
- basic diagnostics display

후속:

- LSP hover
- go to definition
- completion
- semantic tokens
- rename symbol

## 2. Monaco Model URI

```text
code-rel://<workspace-id>/<repo-relative-path>
```

실제 절대경로를 renderer에 필요 이상 노출하지 않는다. Main process가 workspace id와 상대경로를 검증해
실제 경로로 변환한다.

## 3. 안전한 읽기

- 허용된 workspace root 내부만 읽기
- symlink traversal 검사
- 최대 기본 파일 크기 5MB
- binary detection
- encoding 감지 실패 시 read-only hex 안내
- newline style 유지
- BOM 유지
- 원본 encoding을 확실히 보존할 수 없으면 저장 전 경고

## 4. 저장 계약

```ts
interface WriteFileRequest {
  workspaceId: string;
  relativePath: string;
  expectedDiskVersion: {
    size: number;
    mtimeNs: string;
    hash?: string;
  };
  content: string;
  encoding: 'utf8' | 'utf8-bom';
  newline: 'lf' | 'crlf';
}
```

저장 결과:

```ts
type WriteFileResult =
  | { status: 'saved'; newVersion: FileVersion }
  | { status: 'conflict'; diskVersion: FileVersion; diskContent?: string }
  | { status: 'permissionDenied' }
  | { status: 'outsideWorkspace' }
  | { status: 'failed'; errorCode: string };
```

## 5. 외부 변경 충돌

dirty buffer에서 disk version이 바뀌면 자동 reload 또는 overwrite하지 않는다.

사용자 선택:

- Compare
- Reload from disk
- Keep editor version and overwrite
- Save as new file

Compare는 3-way merge가 아니라 초기에는 editor vs disk 2-way diff를 제공한다.

## 6. 파일 조작

- 새 파일/폴더
- rename
- trash 이동 우선
- permanent delete는 별도 확인
- undo 가능한 작업 journal
- case-only rename은 Windows에서 임시 이름을 거쳐 처리
- Git 상태가 dirty인 파일 삭제 시 경고
- 그래프 context menu와 파일 트리가 동일 command bus 사용

## 7. LSP 아키텍처

```text
Renderer Monaco
   ↕ protocol messages
Main LSP Gateway
   ↕ stdio
Language Server Process
```

언어 서버는 자동 다운로드하지 않는다.

- 시스템에 설치된 server 탐지
- 사용자가 실행 경로 지정
- project별 enable
- trust warning
- crash restart 제한
- LSP 결과와 CodeGraphy 관계를 구분하여 표시

LSP는 editor intelligence를 강화하지만 canonical graph의 유일한 source가 아니다.

## 8. Unsaved Buffer Analysis

초기 버전은 disk 저장 후 그래프 갱신을 기본으로 한다. 후속 기능으로 unsaved buffer 분석을 지원한다.

지원 시 요구사항:

- overlay filesystem
- disk cache 오염 금지
- buffer snapshot id
- 저장 시 overlay 폐기
- 분석 결과에 `transient: true`
- 앱 재시작 후 복원하지 않음


---

# Plugin and Extension Model

## 1. 기본 입장

CodeGraphy plugin은 npm package runtime을 로드할 수 있으므로 실질적으로 로컬 코드 실행 권한을 가진다.
따라서 일반 사용자가 임의 plugin을 안전한 데이터 파일처럼 생각하게 해서는 안 된다.

## 2. Plugin 종류

### Analyzer Plugin

- 특정 언어 또는 프레임워크 분석
- symbol과 relation 생성
- 예: VB6, Vue, Godot

### Graph Decorator

- 노드 메트릭 또는 표시 정보 추가
- canonical graph 의미를 변경하지 않음

### Exporter

- graph snapshot을 다른 형식으로 출력
- source file 쓰기 권한 없음

### UI Contribution

초기에는 허용하지 않는다. 임의 HTML/JS를 renderer에 삽입하지 않는다.

## 3. 실행 모델

```text
Desktop Main
   → Plugin Host Process
       → trusted analyzer plugin
       → restricted request API
```

- plugin별 별도 process 또는 worker 검토
- plugin crash가 core process를 종료하지 않게 함
- request timeout
- output schema validation
- maximum output size
- plugin stdout/stderr capture
- 동일 plugin 연속 crash 시 자동 disable

## 4. 권한 선언

```json
{
  "id": "product.plugin.vb6",
  "version": "1.0.0",
  "capabilities": [
    "workspace.readSource",
    "graph.emitSymbols",
    "graph.emitRelations"
  ],
  "network": false,
  "exec": false,
  "writeWorkspace": false
}
```

현재 Node 프로세스만으로 강력한 보안 sandbox를 보장하기 어렵기 때문에, 권한 선언은 투명성과 정책
검증에 사용한다. 신뢰하지 않는 plugin을 안전하게 실행할 수 있다고 과장하지 않는다.

## 5. 설치 정책

초기 출시:

- built-in plugin만 지원
- 개발자 모드에서 local linked plugin
- 설치 시 package, version, publisher, permissions 표시
- 자동 업데이트 없음
- checksum 기록

후속:

- curated registry
- 서명
- review status
- reproducible package hash

## 6. API 안정성

제품 자체 plugin API는 upstream plugin API와 별개다.

```text
Product Plugin API
   ↓ adapter
CodeGraphy Plugin API
```

이를 통해 upstream API version 변경 시 product plugin을 모두 깨뜨리지 않는다.

## 7. VB6 Plugin 우선 설계

VB6 plugin은 다음 파일을 인식한다.

- `.vbp`
- `.vbw`
- `.bas`
- `.cls`
- `.frm`
- `.ctl`

초기 node:

- Project
- Module
- Class
- Form
- UserControl
- Sub
- Function
- Property Get/Let/Set
- Const
- Public/Private variable
- Declare
- Event

초기 edge:

- contains
- imports/uses project reference
- calls
- reads
- writes
- implements
- handles event
- references control

COM late binding과 default member 해석은 heuristic으로 제한한다.


---

# Security, Privacy, and Licensing

## 1. 기본 보안 모델

프로젝트 소스는 민감 정보로 취급한다.

- 네트워크 전송 없음
- 원격 font/icon/script 로드 금지
- renderer에서 Node integration 비활성
- context isolation 활성
- sandbox 활성
- CSP 적용
- navigation과 new-window 차단
- custom protocol allowlist
- shell open은 명시적 URL/경로 검증
- IPC payload schema validation
- workspace root path boundary validation

Electron 설정 예:

```ts
new BrowserWindow({
  webPreferences: {
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    preload: preloadPath,
    webSecurity: true,
  }
});
```

## 2. 로컬 전용 정책

기본 설치에서 다음을 포함하지 않는다.

- analytics SDK
- crash upload SDK
- 광고 SDK
- login SDK
- remote config
- cloud sync
- source code AI API

업데이트 확인 기능을 넣을 경우 source code와 무관한 앱 버전 요청만 수행하며 설정에서 비활성화할 수 있게 한다.

## 3. Electron Supply Chain

- exact dependency versions
- lockfile
- npm lifecycle script 검토
- native module checksum
- SBOM 생성
- dependency license report
- vulnerability scan
- release artifact signing
- Windows code signing 권장
- reproducible build 가능 범위 기록

## 4. CodeGraphy 라이선스

검토한 upstream은 MIT License이며 다음을 허용한다.

- 사용
- 수정
- 병합
- 배포
- sublicense
- 판매

조건:

- 저작권 고지 유지
- MIT permission notice 유지

제품 배포물에 다음을 포함한다.

```text
ThirdPartyNotices.txt
licenses/CodeGraphyV4-MIT.txt
licenses/<other-dependency>.txt
```

CodeGraphy의 원본 저작권 고지를 삭제하거나 제품 전체를 원저작물처럼 표시하지 않는다.

## 5. 브랜드

MIT 라이선스는 이름과 로고에 대한 상표권 허가를 자동으로 의미하지 않는다. 따라서:

- 제품 이름에 `CodeGraphy`를 사용하지 않음
- CodeGraphy 로고 재사용하지 않음
- About 화면에 `Uses components from CodeGraphy V4` 식으로 사실 관계만 표시
- 최종 브랜드는 별도 상표 검색 후 확정

## 6. 플러그인 위험

npm plugin은 로컬 소스 읽기와 프로세스 실행이 가능할 수 있다. 초기에는 built-in 또는 명시적으로 신뢰된
plugin만 허용한다. plugin sandbox가 완성되기 전에는 “안전한 제3자 plugin 생태계”를 출시 범위에 넣지 않는다.

## 7. 파일 삭제

- 기본 삭제는 OS trash
- permanent delete는 별도 동작
- workspace 밖의 파일은 조작 금지
- symlink target이 workspace 밖이면 기본적으로 write/delete 금지
- recursive delete는 대상 수와 경로 표시 후 확인


---

# Testing and Quality Strategy

## 1. 테스트 계층

### Unit

- canonical ID
- CodeGraphy mapping
- path normalization
- range conversion
- query and filter
- settings migration
- IPC validation
- file conflict detection

### Contract

- adapter가 기대하는 upstream exports 존재
- CodeGraphy graph payload를 canonical model로 변환
- core version compatibility
- plugin API version compatibility
- cache status mapping

### Integration

- fixture workspace full index
- changed-file refresh
- cache corruption recovery
- renderer-main-analysis IPC
- file watcher event coalescing
- Monaco save conflict

### E2E

- 프로젝트 열기
- graph node 클릭 → 정확한 코드 위치
- 파일 트리 선택 → graph focus
- 편집/저장 → graph patch
- 검색 → 결과 선택
- 앱 재시작 → layout와 최근 프로젝트 복원
- packaged Windows build

## 2. Golden Fixture

언어별 최소 2개 fixture:

- compact: 10~30 files, 모든 관계를 사람이 검토
- scale: 1,000+ generated source files, 성능과 안정성 측정

fixture source는 저작권이 명확한 자체 생성 코드로 한다.

## 3. Snapshot 정책

graph 전체 JSON을 무분별하게 snapshot하지 않는다.

snapshot 대상:

- sorted canonical node summaries
- sorted edge summaries
- relation evidence identifiers
- schema version

좌표, 생성 시간, 임시 id는 제외한다.

## 4. 품질 게이트

| Gate | 기준 |
|---|---|
| Typecheck | 오류 0 |
| Lint | 오류 0 |
| Unit/Integration | 모두 통과 |
| Tier 1 ground truth | 정의된 precision/recall 기준 통과 |
| Adapter contract | 지원 core version 전체 통과 |
| E2E | Windows packaged smoke 포함 |
| Security | Electron hardening checklist 통과 |
| License | SBOM과 third-party notices 생성 |
| Performance | regression threshold 이내 |

## 5. Coverage

라인 coverage 하나만 목표로 삼지 않는다.

- 도메인과 adapter branch coverage ≥ 90%
- IPC validation branch coverage ≥ 95%
- file operation conflict paths 100%
- UI view code는 핵심 사용자 흐름 E2E로 보완
- mutation test는 canonical mapping, path validation, save conflict에 우선 적용

## 6. Upstream Compatibility Matrix

```text
product version | core version | plugin-api version | Electron | Node ABI | status
```

지원하지 않는 core 버전으로 실행되면 명확한 오류를 표시하고 임의로 계속하지 않는다.

## 7. 성능 측정

각 결과에 기록:

- CPU
- RAM
- OS
- storage type
- source file count
- total line count
- language distribution
- cold/warm cache
- visible node/edge count
- core version
- product version

평균, p50, p95를 구분한다. 한 번 실행한 값만으로 성능을 단정하지 않는다.

## 8. Release Candidate Checklist

- clean Windows VM 설치
- SmartScreen/signature 확인
- 한글 경로 workspace
- 공백/긴 경로
- read-only folder
- network disconnected
- antivirus enabled
- 5,000 file fixture
- dirty editor crash recovery
- uninstall 후 프로젝트 파일 보존


---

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


---

# Risks and Mitigations

| ID | 위험 | 영향 | 대응 |
|---|---|---|---|
| R-01 | upstream public API 변화 | adapter compile 실패 | exact pin, contract tests, compatibility PR |
| R-02 | native module Electron ABI 문제 | packaged app 실행 실패 | GOAL 0 선검증, rebuild matrix, utility process |
| R-03 | 정적 분석 false positive | 사용자 신뢰 상실 | confidence/evidence, certified language gates |
| R-04 | 전체 그래프 과밀 | 탐색 불가, 렌더링 저하 | neighborhood projection, LOD, cluster |
| R-05 | incremental invalidation 오류 | 오래된 관계 표시 | graph diff tests, periodic integrity check |
| R-06 | plugin 악성 코드 | 소스 유출/시스템 위험 | built-in only 초기, trust warning, process isolation |
| R-07 | Electron 메모리 사용 | 대형 프로젝트 제한 | graph chunking, worker process, cache pagination |
| R-08 | Monaco를 IDE처럼 확장 | 범위 폭증 | light editing 명시, LSP optional |
| R-09 | 파일 저장 충돌 | 사용자 코드 손실 | expected version, atomic write, diff dialog |
| R-10 | upstream 유지 중단 | 분석 엔진 리스크 | adapter abstraction, maintained fork 조건 |
| R-11 | MIT 고지 누락 | 라이선스 위반 | automated third-party notices gate |
| R-12 | 이름/로고 혼동 | 상표·제품 정체성 문제 | 독립 브랜드, 원본 로고 미사용 |
| R-13 | VB6 분석 난도 | 오해 가능한 관계 | 단계적 plugin, heuristic 표시 |
| R-14 | cache가 repo를 오염 | Git 변경 노이즈 | product cache app data 기본, .gitignore 안내 |
| R-15 | symlink 경로 탈출 | workspace 밖 수정 | realpath boundary validation |
| R-16 | branch checkout 대량 이벤트 | watcher 폭주 | batch/overflow detection, controlled rescan |

## Stop Conditions

다음이 확인되면 현재 접근을 중단하고 구조를 재평가한다.

- core가 Electron과 안정적으로 패키징되지 않음
- Tier 1 관계 정확도가 제품 가치에 미치지 못함
- incremental API가 실제로 전체 재분석과 동일한 비용
- upstream 라이선스 또는 주요 의존성 라이선스가 제품 배포와 충돌
- adapter로 격리할 수 없을 정도로 내부 구현 의존이 필요
- 5,000 file 기준 메모리/시간이 수용 불가하며 개선 경로가 없음

중단은 실패가 아니라 기반 선택 검증의 결과로 기록한다.


---

# Acceptance Criteria

## A. 프로젝트 열기

- [ ] Windows 한글/공백 경로 프로젝트를 열 수 있다.
- [ ] workspace 밖 파일을 읽거나 수정할 수 없다.
- [ ] cache fresh/stale/missing/unusable 상태를 구분한다.
- [ ] index 취소 후 이전 cache가 유지된다.

## B. 파일 트리

- [ ] 폴더가 lazy loading된다.
- [ ] 파일 선택 시 우측 에디터가 열린다.
- [ ] active editor가 트리에서 reveal된다.
- [ ] 외부 create/delete/rename이 반영된다.
- [ ] Git ignored 상태가 muted로 표시된다.

## C. 그래프

- [ ] 휠로 줌인/줌아웃된다.
- [ ] pan, box select, multi-select가 동작한다.
- [ ] 파일, 클래스, 함수, 변수, 상수 노드를 구분한다.
- [ ] 관계 종류를 필터링할 수 있다.
- [ ] focus node 주변 깊이를 조절할 수 있다.
- [ ] node 클릭 시 정확한 코드 위치가 열린다.
- [ ] edge 클릭 시 source evidence가 표시된다.
- [ ] heuristic/ambiguous/unresolved가 exact와 구분된다.

## D. 에디터

- [ ] preview tab과 pinned tab을 구분한다.
- [ ] dirty 상태를 표시한다.
- [ ] 저장 시 CRLF/LF와 BOM을 보존한다.
- [ ] 외부 변경 conflict에서 자동 덮어쓰기하지 않는다.
- [ ] 앱 crash 후 dirty buffer recovery가 가능하다.
- [ ] oversized/binary file을 안전하게 거부한다.

## E. 인덱싱

- [ ] full index가 진행률을 제공한다.
- [ ] 실패 파일 하나가 전체 index를 중단하지 않는다.
- [ ] 단일 파일 저장 후 incremental update한다.
- [ ] 삭제된 symbol과 edge를 제거한다.
- [ ] cache corruption을 감지하고 복구한다.

## F. 정확도

- [ ] Tier 1 fixture의 symbol location accuracy가 100%다.
- [ ] direct call precision 목표를 충족한다.
- [ ] inheritance precision 목표를 충족한다.
- [ ] false positive와 unresolved를 보고서에서 구분한다.
- [ ] 제품 UI에 certified/experimental 언어 상태가 표시된다.

## G. 보안/개인정보

- [ ] 기본 실행에서 네트워크 요청이 없다.
- [ ] renderer nodeIntegration이 비활성이다.
- [ ] preload API가 allowlist다.
- [ ] IPC payload가 schema validation된다.
- [ ] symlink path escape가 차단된다.
- [ ] source code와 content가 로그에 남지 않는다.
- [ ] 텔레메트리, 광고, 로그인 기능이 없다.

## H. 배포

- [ ] clean Windows VM에서 설치/실행/제거된다.
- [ ] native dependencies가 포함된다.
- [ ] ThirdPartyNotices와 MIT 고지가 포함된다.
- [ ] uninstall이 workspace와 cache 정책을 명확히 따른다.
- [ ] release artifact hash를 생성한다.


---

# Repository Bootstrap

## 1. 평가용 포크

GitHub UI에서 `joesobo/CodeGraphyV4`를 포크한 뒤 저장소 이름을 `codegraphy-evaluation`로 지정한다.

```bash
git clone git@github.com:jeiel85/codegraphy-evaluation.git
cd codegraphy-evaluation
git remote add upstream https://github.com/joesobo/CodeGraphyV4.git
git fetch upstream
git branch --set-upstream-to=upstream/main main
```

동기화:

```bash
git fetch upstream
git switch main
git merge --ff-only upstream/main
git push origin main
```

평가 브랜치:

```bash
git switch -c evaluation/windows
corepack enable
pnpm install --frozen-lockfile
pnpm run build
pnpm run lint
pnpm run typecheck
pnpm run test
```

## 2. 제품 저장소

```bash
mkdir code-relationship-studio
cd code-relationship-studio
git init
corepack enable
pnpm init
```

추천 root:

```json
{
  "private": true,
  "packageManager": "pnpm@10.32.0",
  "workspaces": ["apps/*", "packages/*"],
  "scripts": {
    "build": "turbo run build",
    "test": "turbo run test",
    "lint": "turbo run lint",
    "typecheck": "turbo run typecheck"
  }
}
```

## 3. 초기 package 생성

```text
apps/desktop
packages/analysis-contract
packages/codegraphy-adapter
packages/graph-domain
packages/workspace-model
packages/file-operations
packages/editor-bridge
packages/graph-renderer
packages/settings
packages/diagnostics
packages/test-fixtures
```

## 4. CodeGraphy 의존성

`packages/codegraphy-adapter/package.json`에만 추가한다.

```json
{
  "name": "@product/codegraphy-adapter",
  "private": true,
  "dependencies": {
    "@codegraphy-dev/core": "1.7.2",
    "zod": "<exact-version>"
  }
}
```

실제 plugin-api 호환 버전은 upstream lockfile과 package metadata를 평가 브랜치에서 확인한 후 exact pin한다.

## 5. Native Module Spike

GOAL 0에서 별도 최소 앱으로 확인한다.

```text
electron-core-spike/
  main.ts
  analysis-child.ts
  fixture/
```

검증 항목:

- dev 실행
- packaged 실행
- `@ladybugdb/core` 로드
- tree-sitter language load
- index 수행
- app 종료 후 child 정리
- Windows Defender 환경

## 6. 초기 CI

```text
build
lint
typecheck
unit
adapter-contract
fixture-index
electron-packaged-smoke
license-report
```

Windows native lane을 Linux CI로 대체하지 않는다.


---

# Source References

## 검토 기준

- 검토일: 2026-07-12
- Repository: https://github.com/joesobo/CodeGraphyV4
- Observed upstream HEAD: https://github.com/joesobo/CodeGraphyV4/commit/eb3e51df492ba334d6ac20ddeea8315575b19c85
- VS Code Marketplace: https://marketplace.visualstudio.com/items?itemName=codegraphy.codegraphy

## 확인한 사실

### Headless core

`packages/core/README.md`는 core를 workspace indexing, Graph Cache, plugin management, Graph Query,
CLI를 담당하는 headless package로 설명한다.

- https://github.com/joesobo/CodeGraphyV4/blob/main/packages/core/README.md

### Core package

검토 당시 `@codegraphy-dev/core` package version은 `1.7.2`이며 Node.js 20 이상, Tree-sitter,
`@ladybugdb/core` 등을 사용한다.

- https://github.com/joesobo/CodeGraphyV4/blob/main/packages/core/package.json

### Public exports

core entry point는 workspace index, changed-file refresh, Graph Cache, graph nodes/edges, symbol query 관련
다수 함수를 export한다.

- https://github.com/joesobo/CodeGraphyV4/blob/main/packages/core/src/index.ts

### Plugin API

plugin API는 analysis node/symbol/relation, graph data, lifecycle, graph view event 및 plugin contract 타입을
제공한다.

- https://github.com/joesobo/CodeGraphyV4/blob/main/packages/plugin-api/src/index.ts

### Interactions

공식 interaction 문서는 node click/double-click, scroll zoom, pan, box selection, filters, depth, 2D/3D,
export 등을 설명한다.

- https://github.com/joesobo/CodeGraphyV4/blob/main/docs/INTERACTIONS.md

### License

upstream root license는 MIT이며 2026 Joe Soboleski 저작권 고지를 포함한다.

- https://github.com/joesobo/CodeGraphyV4/blob/main/LICENSE

## 주의

CodeGraphy 문서는 프로젝트가 work in progress이며 public surface가 evolving 상태라고 명시한다.
따라서 이 설계서는 exact version pin과 adapter isolation을 필수로 한다.

이 문서는 법률 자문이 아니다. 실제 배포 전 전체 dependency license scan과 제품명 상표 검토가 필요하다.


---

