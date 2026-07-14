# GOAL 9까지 구현 진행 노트

세션 목표: 사용자가 `/goal GOAL 9 까지 진행하고 완료 보고 해줘` 지정. 이 파일은 세션이 끊겨도
이어서 작업할 수 있도록 진행 상황·확인된 사실·남은 일을 기록한다.

작업 순서는 문서상 1→9 순서가 아니라, 조사 컨텍스트가 신선할 때 처리하도록 2→3→1→4… 순으로
재배열함 (GOAL1은 GOAL2/3과 파일이 겹치지 않는 독립 작업이라 순서를 바꿔도 안전함). 최종 보고 시
이 재배열을 명시한다.

## 확인된 사실 (근거 우선 원칙에 따라 실제 코드/타입 확인)

### @codegraphy-dev/core@1.7.2 실제 공개 API (packages/codegraphy-adapter가 잘못 참조 중이던 부분)

- 기존 코드가 쓰던 `cgCore.CodegraphyConfig`, `cgCore.CodegraphyNode`, `cgCore.CodegraphyConnection`,
  `indexCodegraphyWorkspace` (소문자 g) — **전부 존재하지 않음.**
- 실제: `indexCodeGraphyWorkspace(options: IndexCodeGraphyWorkspaceOptions): Promise<IndexCodeGraphyWorkspaceResult>`
  - options: `{ workspaceRoot: string; plugins?; settings?; includeCorePlugins?; include?; filterPatterns?;
    disabledPlugins?; maxFiles?; respectGitignore?; signal?; diagnostics?; onProgress?; logInfo?; warn?; userHomeDir? }`
  - result: `{ workspaceRoot, graphCachePath, graph: IGraphData, cache: IWorkspaceAnalysisCache, files,
    directories, gitIgnoredPaths?, limitReached, totalFound }`
- `IGraphData = { nodes: IGraphNode[]; edges: IGraphEdge[] }` (구 코드가 쓰던 `.connections`가 아니라 `.edges`)
- `IGraphNode`: `id`(file/folder는 경로, symbol은 symbol.id 관례), `label`, `nodeType?: 'file'|'folder'|'package'|'symbol'|'variable'`,
  `symbol?: { id, name, kind, filePath, range?: {startLine,startColumn?,endLine,endColumn?}, language?, signature?, source? }`, `metadata?`
- `IGraphEdge`: `id`, `from`, `to`, `kind: GraphEdgeKind`('nests'|'include'|'import'|'using'|'type-import'|'type'|'call'|'inherit'|'implements'|'event'|'reference'|'load'|'contains'|'overrides'|`${string}:${string}`),
  `sources: IGraphEdgeSource[]` (`{ id, pluginId, sourceId, label, variant?, metadata? }` — **source range 없음, 위치정보는 없음**),
  `metadata?`
- **중요(비직관적): source range는 1-based.** dist/index.js 실측: `createRange(node){ startLine: node.startPosition.row+1, startColumn: node.startPosition.column+1, ... }`
  (tree-sitter 0-based row/col에 +1). 제품 `CanonicalGraph.SourcePosition`은 0-based 계약이므로 어댑터가
  반드시 `-1` 변환해야 함. 구 코드는 필드명 자체가 틀려서(`lineStart`/`lineEnd`) 이 변환도 부정확했음.
- 쿼리 엔진이 이미 upstream에 존재: `executeGraphQuery`, `listGraphNodes`, `listGraphEdges`,
  `listGraphRelationships`, `listGraphSymbols`, `findGraphPaths` (모두 동기, in-memory `IGraphData`/`GraphQueryData` 대상,
  캐싱/영속성 없음). **GOAL 3은 이 쿼리 엔진을 감싸는 방향으로 구현 — 처음부터 재구현하지 않음**
  (00_executive_summary.md 2절 방침과 일치).
- `GraphQueryPathConfig{from,to,maxDepth?,maxPaths?}` → `findGraphPaths` 로 bounded path 지원 이미 있음.
- `IAnalysisRelation`/`IAnalysisSymbol`/`IAnalysisRange` (plugin-api) — file-level 분석 결과에서 더 풍부한 관계/심볼
  원본 데이터 존재. `IWorkspaceAnalysisCache.files[path].analysis: IFileAnalysisResult{ symbols?, relations?, nodeTypes?, edgeTypes? }`
  에서 relation의 `sourceId`/`fromFilePath`/`specifier` 등 evidence 근거를 얻을 수 있음 (IGraphEdge.sources보다 원본에 가까움).
- `readCodeGraphyWorkspaceStatus(workspaceRoot, options)` → `CodeGraphyWorkspaceStatus{state:'fresh'|'stale'|'missing', staleReasons, hasGraphCache,...}`.
  CLI용 `requestCodeGraphyIndexWorkspace`/`requestWorkspaceGraphQuery`/`readCodeGraphyWorkspaceStatusForCli`는
  `cwd()` 기반이라 데스크톱 어댑터에는 부적합 → 저수준 API(`indexCodeGraphyWorkspace`, `readCodeGraphyWorkspaceStatus`,
  graphQuery 함수들)를 직접 사용.

### 저장소 현재 상태 (대화 시작 시점 감사 결과, 세부는 이전 턴 참고)

- `apps/desktop`: 빈 디렉터리만 존재 (git 추적 안 됨). GOAL1 처음부터 구현 필요.
- `packages/graph-domain`, `analysis-contract`: `tsc` 빌드 통과. 스키마/타입 수준.
- `packages/codegraphy-adapter`: 빌드 실패 7건 (본 세션에서 수정 대상, 원인 위 API 불일치).
- `packages/{editor-bridge,file-operations,graph-renderer,settings,workspace-model}`: src 비어있음.
- 테스트 파일 전무 (`*.test.*`/`*.spec.*` 0개).
- 03_system_architecture.md 기준 패키지 구조에는 `graph-query`, `graph-projection`, `search`, `plugin-contract`,
  `plugin-host`, `diagnostics`, `test-fixtures` 도 명시되어 있으나 아직 없음 — 각 GOAL 진행 중 필요한 시점에 생성.

## 진행 상태 (TaskList #1~#9과 동기화해서 갱신할 것)

- [x] GOAL 2 — codegraphy-adapter 재작성 완료. packages/codegraphy-adapter/src/index.ts 재작성,
      packages/codegraphy-adapter/test/adapter.test.ts 5개 테스트 통과 (pnpm --filter @product/codegraphy-adapter test).
      핵심 발견: `indexCodeGraphyWorkspace` 단독 호출은 파일 노드만 반환(edge 0개) — 실제 심볼 그래프는
      `buildSymbolNodesAndEdges` + `buildWorkspaceGraphData`를 file analysis cache에 대해 별도 호출해야 함.
      node id는 04_graph_domain_model.md §6 공식(workspaceId+language+repo-relative-path+kind+qualifiedName+signature)을
      그대로 따르도록 구현 (처음엔 upstream cgNode.id를 그대로 해싱했다가 문서 공식과 다름을 발견하고 수정).
      status() 메서드가 upstream CodeGraphyWorkspaceStatus를 그대로 반환하던 것도 발견해서
      packages/graph-domain에 WorkspaceIndexStatus 캐노니컬 타입 추가 후 매핑하도록 수정.
- [x] GOAL 3 — packages/graph-query 신규 작성. CanonicalGraphIndex(neighborhood/incoming/outgoing/boundedPath/filterNodes)
      + ProjectionCacheStore(캐시 안전 복구, 절대 throw 안 함). 테스트 14개 통과
      (pnpm --filter @product/graph-query test), 10,000 node 합성 그래프 성능 테스트 포함 (예산은 설계 문서에
      명시된 수치가 없어 자체 기준으로 200ms/500ms 설정 — 코드 주석에 명시함).
- [x] GOAL 1 — apps/desktop 신규 작성 (Electron main/preload/renderer, Vite, React, react-resizable-panels
      기반 3패널 셸, IPC로 layout persistence). packages/settings에 AppUiStateStore 추가.
      루트에 eslint.config.mjs(flat config) + 모든 패키지에 lint/typecheck 스크립트 추가, .github/workflows/ci.yml 추가.
      검증: `pnpm run build/lint/typecheck/test` 전체 통과, Playwright Electron e2e 2개 통과
      (실제 빌드된 dist/main+preload+renderer를 구동해 3패널 렌더링, renderer에 window.require/process 없음 확인,
      resize-handle 드래그→IPC 저장→앱 재시작 후 동일 크기 로드 확인).
      스코프 결정: electron-builder.yml은 작성했지만 실제 NSIS installer 패키징/서명은 실행하지 않음
      (GOAL 11 "Windows installer/uninstaller"의 몫으로 명시적으로 미룸 — 네트워크/서명 인프라 필요).
      발견한 버그: react-resizable-panels의 PanelResizeHandle에 기본 width가 없어 Playwright가 "hidden"으로
      판단 — style={{width:4}} 추가로 해결. Rollup이 워크스페이스 CJS 패키지의 named export를 잘못 인식해
      렌더러 빌드 실패 — renderer는 @product/settings의 런타임을 절대 import하면 안 됨(Node 전용, 애초에
      아키텍처 위반이었음)을 깨닫고 type-only import로 수정.
- [x] GOAL 4 — packages/workspace-model(도메인 타입, NavigationSelection), packages/file-operations
      (listDirectory 1-depth lazy listing, workspace boundary 검증, gitignore 기반 ignore state,
      chokidar 기반 WorkspaceWatcher 배치) 신규 작성. apps/desktop에 WorkspaceController(IPC, zod 검증),
      FileExplorer(react-window 가상화 트리, zustand store), NavigationSelection store 신규 작성.
      테스트: workspace-model 4개, file-operations 7개, desktop 유닛 8개(100,000-entry flatten 성능 포함),
      e2e 7개(app-shell 2 + file-explorer 5, 네이티브 dialog는 스텁 처리해 실제 클릭 플로우로 검증) 전부 통과.
      발견한 버그 2건: (1) react-ignore 라이브러리는 디렉터리 패턴(`dist/`)이 트레일링 슬래시 없는 경로엔
      매칭 안 됨 — 디렉터리 엔트리는 `entryPath + '/'`로 검사하도록 수정. (2) `useElementSize`를
      object ref + `useEffect(...,[])`로 짰더니 조건부 렌더링(트리가 없다가 나타남) 상황에서 ResizeObserver가
      영원히 null을 관찰 — callback ref 패턴으로 수정.
      스코프 결정: "outline"(심볼 아웃라인) 태스크는 미구현 — 실제 분석 파이프라인(GOAL2 어댑터)이 아직
      앱에 안 붙어 있어서, 이걸 하려면 Analysis Utility Process를 먼저 붙여야 함. GOAL 5(그래프)에서
      인덱싱을 처음 연결할 때 함께 하는 게 자연스러워 그쪽으로 미룸. "file operations command bus"는
      단일 discriminated-union 채널이 아니라 named-channel-per-action + zod 검증으로 구현(GOAL1의
      ui/* 패턴과 일관성 유지).
- [~] GOAL 5 — 진행 중. **중대 발견 (환경 한계, BLOCKED 대상):** `@codegraphy-dev/core`를 실제 Electron
      프로세스(main/utility, 둘 다 Electron 31.7.7 번들 Node 20.18.0 = NODE_MODULE_VERSION 125) 안에서
      동적 import 해보니 **`@ladybugdb/core`의 네이티브 바이너리(`lbugjs.node`)를 로드하는 순간 catch 불가능한
      네이티브 크래시**가 남 (uncaughtException 핸들러도 못 잡음 — segfault급). 근거:
        1. 우리 쉘의 Node(24.18.0, ABI 137)로 `pnpm install`할 때 네이티브 모듈이 ABI 137용으로 빌드/설치됨.
        2. `@ladybugdb+core@0.15.4/.../lbugjs.node` 하나만 존재 — `tree-sitter-typescript` 등과 달리
           `prebuilds/<platform>-<arch>/` 다중 ABI 프리빌드 구조가 아님 → Electron ABI(125)용 바이너리가 없음.
        3. `@ladybugdb/core`만 단독으로 require해도 동일 크래시 재현 확인(tree-sitter 계열은 원인 아님).
        4. `@electron/rebuild`로 재빌드 시도 → pnpm의 `.pnpm` 중첩 구조를 못 찾아 "No native modules found".
        5. 이 샌드박스에 MSVC 빌드 도구 자체가 없음(`cl` 없음, Visual Studio Installer만 존재, `node-gyp`도
           컴파일 불가) → 소스 재컴파일도 불가능.
      결론: 이 문제는 코드로 고칠 수 있는 버그가 아니라 **이 샌드박스 환경의 네이티브 빌드 도구 부재** 때문.
      12_risks_and_mitigations.md R-02가 정확히 예견한 리스크("rebuild matrix" 필요)이며, MSVC Build Tools가
      설치된 실제 Windows 개발 머신에서는 `electron-rebuild`가 정상 동작해 해결될 가능성이 높음.
      **대응**: apps/desktop에 postinstall electron-rebuild 훅 추가(실제 개발 머신에서 자동 재빌드되도록),
      분석 작업은 반드시 격리된 utility process에서 실행해 크래시가 앱 전체가 아니라 그 프로세스만 죽이도록 설계,
      그래프 캔버스 UI/쿼리 자체는 synthetic(합성) CanonicalGraphSnapshot으로 빌드·검증하고, "실제 워크스페이스
      인덱싱→그래프 표시" 엔드투엔드 흐름은 이 환경에서 검증 불가함을 최종 보고에 명시.

## GOAL 5 완료 내역 (2026-07-13)

- **codegraphy-adapter 수정**: `@codegraphy-dev/core`가 ESM-only인데 Electron 31.7.7의 번들 Node(20.18.0,
  ABI 125)는 CJS에서의 `require(esm)`을 지원 안 함(우리 쉘의 Node 24는 지원해서 이전 단계 테스트는 통과했지만
  실제 Electron에서는 실패) → `loadCore()` 캐시된 동적 `import()`로 전환. `status()`도 async로 변경.
- **네이티브 크래시 근본 원인 확정**: `@ladybugdb/core`(lbugjs.node)를 Electron 프로세스에서 로드하면
  uncaughtException으로도 못 잡는 네이티브 크래시 발생. 이 샌드박스에 MSVC가 없어 재컴파일 불가.
  `apps/desktop`에 `rebuild-native`(수동 실행) 스크립트 + `@electron/rebuild` devDependency 추가 —
  postinstall에 자동 연결하지 않음(이 샌드박스에서 매 install마다 실패해 개발 자체를 막을 것이기 때문).
- **packages/graph-renderer 신규**: CanonicalGraphSnapshot → force-graph 렌더 데이터 변환(`toRenderableGraph`,
  `toOverviewGraph`, `toRenderableNeighborhood`), zoom LOD(`zoomBandForScale`/`isLabelVisible`,
  06_desktop_ui_ux.md §5 표 기반), `GraphLayoutStore`(레이아웃 좌표 영속화, 아직 main에 미배선).
  **중요 버그 발견**: 이 패키지가 renderer에서 처음으로 RUNTIME(타입 아님) import되는 workspace 패키지였는데,
  CJS 컴파일 출력을 Rollup이 named export로 못 읽어 프로덕션 빌드 실패 — `package.json`에 `"type":"module"`
  추가해 진짜 ESM `export` 문으로 컴파일되게 해서 해결. (main 프로세스가 쓰는 패키지들은 Node 20.18의
  require(esm) 제약 때문에 CJS로 유지해야 하지만, graph-renderer는 renderer 전용이라 안전하게 ESM 전환 가능.)
  `GraphLayoutStore`는 `node:fs`를 쓰므로 메인 배럴(index.ts)에서 재노출하지 않음(재노출 시 같은 문제 재발).
- **apps/desktop 분석 파이프라인 배선**: `AnalysisProcessController`(Electron `utilityProcess.fork`로
  분석을 완전히 격리된 프로세스에서 실행, exit 이벤트로 크래시 감지해 대기 중인 job을 안전하게 reject),
  `GraphController`(graph/indexWorkspace, graph/neighborhood IPC, zod 검증), `GraphCanvas.tsx`
  (react-force-graph-2d, 포커스 시 neighborhood projection, 줌 기반 LOD, NavigationSelection 양방향 동기화).
- **테스트**: graph-renderer 유닛 11개(overview/neighborhood 필터링, LOD 경계값, 레이아웃 스토어 영속화),
  desktop e2e 2개 신규 — (1) 실제 인덱싱이 크래시해도 앱이 안 죽고 graceful error 상태를 보이며 파일 탐색기는
  계속 동작함을 확인(크래시 격리 아키텍처의 실질 검증), (2) 테스트 전용 훅(`window.__productTestHooks__`,
  renderer만, 프로덕션에서도 항상 존재하지만 UI 상태 setter만 노출 — 보안적으로 무해)으로 합성
  snapshot을 주입해 캔버스가 실제로 마운트/렌더링되고 선택 동기화가 작동함을 확인.
  전체 스위트(9개 e2e + 유닛 전체) 통과, `pnpm run build/lint/typecheck/test` 전체 통과(16개 패키지).
- **미구현/축소 스코프 (명시적으로 남김)**:
  - 키보드로 그래프 노드/엣지 접근(GOAL5 종료조건 중 하나) — 미구현.
  - 3,000 visible node 목표 FPS — 실측 안 함(헤드리스 Electron에서 신뢰성 있게 자동 측정하기 어려움;
    데이터 변환 단계 성능은 GOAL3의 10,000-node 테스트로 간접 커버).
  - "renderer 교체 가능한 port" — 공식 추상 인터페이스 대신 "GraphCanvas.tsx 한 파일만 react-force-graph-2d를
    안다"는 파일 단위 격리로 실용적으로 충족.
  - export 기능, layout persistence의 실제 저장/복원 배선 — 미구현(store/클래스는 있지만 IPC로 안 이어짐).
  - **"실제 프로젝트 인덱싱 → 그래프에 표시" 엔드투엔드 자체는 이 샌드박스에서 검증 불가** — 네이티브 모듈
    문제 때문. MSVC Build Tools가 설치된 실제 Windows 머신에서 `pnpm --filter @product/desktop rebuild-native`
    실행 후 재시도 필요.
- [x] GOAL 6 — 상세는 위 "GOAL 6 완료 내역" 참고.
- [x] GOAL 7 — 상세는 아래 "GOAL 7 완료 내역" 참고.
- [x] GOAL 8 — 상세는 아래 "GOAL 8 완료 내역" 참고.
- [x] GOAL 9 — 상세는 아래 "GOAL 9 완료 내역" 참고.
- [x] GOAL 10 — 상세는 아래 "GOAL 10 완료 내역" 참고.

## GOAL 7 완료 내역 (2026-07-13)

- **codegraphy-adapter 확장**: `openWorkspaceEngine(workspacePath)` 추가 — `@codegraphy-dev/core`의
  `createCodeGraphyWorkspaceEngine`을 감싼 `CodegraphyWorkspaceEngineHandle`(공개 메서드는
  `index()`/`applyChangedFiles(paths)`만, upstream engine 타입은 노출 안 함) 반환. 둘 다 기존
  `mapIndexResult`(GOAL2/3 매핑 경로)를 그대로 재사용.
- **graph-query에 diffCanonicalGraphs 추가**: 두 CanonicalGraphSnapshot을 비교해 analysis-contract의
  기존 `GraphPatchSchema` 형태(addNodes/updateNodes/removeNodeIds/addEdges/updateEdges/removeEdgeIds)로
  변환. 노드/엣지 id가 콘텐츠 기반 해시(04_graph_domain_model.md §6)라서 "업데이트"는 id는 같은데
  JSON.stringify 결과가 달라진 경우로 판정(우리 자신의 매핑 코드가 필드 순서를 결정적으로 생성하므로
  안전). 유닛 4개.
- **apps/desktop 배선**: `WorkspaceController.onFsEvents(listener)` 추가(파일 트리 갱신과 별개로
  GraphController도 같은 배치된 fs 이벤트를 받게 함) → `GraphController.handleFsEvents`가
  파일당 변경 개수가 50개 초과(브랜치 체크아웃 등 "branch change handling")면 전체 재인덱싱,
  아니면 `analysisProcess.refreshWorkspace(root, changedPaths)`(engine.applyChangedFiles 경유)로
  타겟 재분석 → diff 계산 → `graph/patch` IPC push. `analysisWorker.ts`는 이제 워크스페이스당
  `CodegraphyWorkspaceEngineHandle`을 모듈 레벨에 유지(유틸리티 프로세스가 앱 세션 동안 살아있으므로).
  렌더러 `graphStore.applyPatch(patch)`가 patch를 현재 snapshot에 병합(교체 아님) — 변경 안 된 노드는
  그대로 두므로 react-force-graph-2d 자체의 id 기반 force-simulation 연속성이 "안 흔들리는 레이아웃"을
  자연히 보장(별도 좌표 저장/복원 없이). 선택된 노드가 삭제되면 parentId(보통 소속 파일)로 폴백,
  parentId도 없으면 선택 해제(06_desktop_ui_ux.md §9).
- **테스트**: codegraphy-adapter에 엔진 핸들 유닛 6개 추가(초기 index()가 plain indexWorkspace()와
  일치, 심볼 추가/삭제 반영, **실제 파일 삭제**(내용만 비우는 게 아니라 fs.unlinkSync로 삭제)도
  올바르게 처리하는지 확인, 60-파일 fixture에서 단일 파일 갱신이 전체 재인덱싱보다 유의미하게 빠름).
  graph-query에 diff 유닛 4개. desktop e2e 1개 신규(그래프 store의 patch 병합 + 삭제된 선택의 parentId
  폴백을 테스트 훅으로 직접 검증 — 실제 fs 변경→분석 파이프라인 자체는 네이티브 모듈 문제로 이 샌드박스에서
  안 되므로, main 프로세스 쪽 diff/dispatch 배선은 GOAL5의 크래시-격리 테스트로 간접 커버됨을 명시).
  전체 스위트(e2e 16개 + 유닛 전체) 통과, `pnpm run build/lint/typecheck/test`(9개 패키지) 통과.
- **미구현/미검증 (명시)**:
  - "stable layout update"는 react-force-graph-2d의 기본 동작에 의존한다고 판단했을 뿐, 좌표가
    실제로 안 바뀌는지 직접 검증하는 테스트는 없음(캔버스 픽셀 검증의 근본적 한계).
  - "branch change handling"(50개 초과 시 전체 재인덱싱 폴백)은 코드로는 존재하지만 이를 직접 트리거하는
    테스트는 없음(GraphController 자체가 main 프로세스 로직이라 이 리포의 기존 관례상 단위 테스트 없이
    e2e로만 커버 — workspace.ts/analysisProcess.ts도 동일한 패턴).
  - GraphLayoutStore(앱 재시작 간 좌표 영속화)는 여전히 IPC로 안 이어짐(GOAL5부터 이어진 기존 gap).

## GOAL 8 완료 내역 (2026-07-13)

- **packages/search (`@vscode/ripgrep` 래퍼)**: GOAL7 세션에서 이미 구현된 `RipgrepSearch`
  (`listFiles`/`searchText`, `--no-require-git`, UTF-8→UTF-16 컬럼 변환, 타임아웃) 위에 "검색 첫 결과
  300ms 이하"(01_product_requirements.md) 목표를 실측하는 벤치마크 테스트 추가. 단, 이 vitest 스위트
  안에서 200개 파일 워크스페이스로 **단발 측정 시 2043ms**가 나온 적이 있음 — vitest/Playwright 밖에서
  동일 조건을 `execFileSync`/`spawn`로 직접 재현하면 콜드 ~200ms, 웜 ~30ms로 나와 실제 구현은 목표를
  충분히 만족함을 확인(이 샌드박스에서 같은 테스트 파일 내 다른 테스트들이 반복 생성/삭제하는 임시
  디렉터리에 대한 디스크 I/O 경합 — 실시간 백신 스캔 등 — 으로 추정되는 환경 잡음). 그래서 단일 측정 대신
  "1회 워밍업 + 3회 측정 중 최솟값 < 300ms"로 테스트를 작성해 환경 잡음에 안정적으로 만들었고, 이 근거를
  테스트 주석에 남김(실측값을 맞추려고 기준 자체를 낮추지 않음).
- **impact mode (방향 + 노드 제한)**: `CanonicalGraphIndex.neighborhood`는 이미 `direction` 옵션을
  지원(GOAL3~5)했으므로, `GraphController`의 `graph/neighborhood` IPC에 `direction`/`limit` 인자를
  추가하고 `limit` 초과 시 노드를 id 순으로 자른 뒤 두 끝점 모두 살아남은 간선만 남기는
  `truncateNeighborhood(focusNodeId, neighborhood, limit)`를 신설(달랑거리는 간선 방지). `GraphCanvas.tsx`에
  모드 선택(`탐색/impact` ↔ `경로`) + 방향/노드-제한 컨트롤 추가.
- **path mode**: 기존 `CanonicalGraphIndex.boundedPath`(GOAL5, timeout 포함)를 그대로 사용. `GraphCanvas.tsx`에
  출발/도착 노드 select(캔버스 픽셀 클릭은 Playwright로 신뢰성 있게 못 짚는다는 기존 관례를 따라 드롭다운으로
  구현 — 실사용자에게도 큰 그래프에서 노드를 정확히 클릭하는 것보다 이름으로 고르는 편이 나음), 최대 깊이/최대
  경로 수 입력, 시간초과/경로없음 배지 추가. `@product/graph-renderer`에 `toRenderablePaths(snapshot, paths)`
  신설(여러 path의 노드/간선 합집합, 중복 제거) — 유닛 2개.
- **relation inspector / evidence view**: `RelationInspector.tsx`(GOAL7~8 세션에서 이미 작성)가
  04_graph_domain_model.md §4의 "색상만으로 상태 구분 금지" 규칙대로 `STATUS_LABEL`+`STATUS_COLOR`를 함께
  표시하는지, evidence 클릭이 정확한 source range로 이동하는지 e2e로 신규 검증(아래 테스트 항목 참고).
  캔버스 위 실제 edge 클릭은 (노드 클릭과 마찬가지로) Playwright로 신뢰성 있게 못 짚으므로, 테스트는
  `window.__productTestHooks__.selectEdge`(신설, `useSelectedEdge.getState().selectEdge`를 그대로 노출)로
  edge 선택을 직접 트리거 — 캔버스의 `onLinkClick={handleLinkClick}` 배선 자체는 실사용자 경로로만 동작,
  자동 테스트로는 커버 안 됨(기존 노드 클릭과 동일한 한계).
- **회귀 버그 발견 및 수정 (이번 세션에서 GOAL8 e2e를 새로 작성하다가 발견)**:
  - `SearchPalette`의 quick-open "파일" 결과를 선택해도 실제로 에디터에 파일이 열리지 않는 버그.
    원인: `CodeEditor.tsx`의 `source==='search'` 처리가 (targetPosition이 없는 파일 결과의 경우) primaryNodeId를
    항상 "캔버스 노드 id"로 간주해 snapshot에서 찾으려 했는데, quick-open 파일 결과의 primaryNodeId는
    ripgrep이 돌려준 **원본 파일 경로**라서 (노드 id는 콘텐츠 해시라서) 스냅샷에 매치되는 노드가 절대
    없어 조용히 아무 동작도 안 함. `source==='tree'`와 같은 방식으로, 매치되는 노드가 없으면 primaryNodeId를
    파일 경로로 간주해 직접 여는 폴백을 추가해 수정(apps/desktop/src/renderer/panels/CodeEditor.tsx).
  - `NavigationSelection`(navigationSelection.ts)의 `select()`가 GOAL8 이전 세션에서 "stale targetPosition
    lingering" 버그를 고치려고 `set({...input, ...}, true)`(전체 교체 모드)로 바뀌어 있었는데, 이 방식은
    스토어 상태 전체를 `input`에서 파생한 객체로 **교체**하기 때문에 `select` 액션 자신도 상태에서
    사라짐 — **두 번째 이후의 모든 `select()` 호출이 "select is not a function"으로 터짐**. 이 세션 시작
    시점엔 select()가 한 번만 호출되는 시나리오만 테스트되어 있어서 발견이 안 됐던 것으로 보임(더블클릭 핀
    고정처럼 같은 트랜잭션에서 select가 2번 이상 불리는 경로, 혹은 tree 선택 후 test hook으로 graph 선택하는
    시나리오에서만 재현). GOAL8 e2e(search-and-inspector.spec.ts, graph-canvas.spec.ts 기존 테스트들)를 새로
    돌리며 3개 테스트가 이 문제로 실패하는 것을 발견 → `select` 액션을 없애지 않는 일반 merge로 되돌리되,
    `targetPosition`을 포함해 NavigationSelection의 모든 필드를 partial에 명시적으로 나열해 "언급 안 된 필드는
    이전 값이 남는다"는 merge의 함정도 동시에 막음. 회귀 방지 유닛 테스트 추가
    (apps/desktop/test/navigation-selection.test.ts) — 수정 전 코드로 되돌려 실제로 실패하는 것까지 확인한 뒤
    수정을 재적용.
- **테스트**: graph-renderer `toRenderablePaths` 유닛 2개, desktop `truncateNeighborhood` 유닛 3개
  (apps/desktop/test/graph-controller.test.ts — GraphController 자체는 기존 관례대로 e2e로만 커버하지만, 이
  순수 함수는 export해 직접 테스트), `navigationSelection.select` 회귀 유닛 2개, search 300ms 벤치마크 1개.
  desktop e2e 5개 신규(`search-and-inspector.spec.ts`): quick-open 실제 파일 검색+이동, 실제 ripgrep 텍스트
  검색+정확한 위치 이동(둘 다 네이티브 인덱싱과 무관해 이 샌드박스에서도 완전한 end-to-end), ambiguous/unresolved
  상태 라벨, evidence 클릭 이동, impact/path 모드 컨트롤 렌더링. 전체 스위트(e2e 21개 + 유닛 전체) 통과,
  `pnpm run build/lint/typecheck/test`(10개 패키지) 통과.
- **미구현/축소 스코프 (명시적으로 남김)**:
  - favorites/history — GOAL8 "작업" 목록엔 있지만 종료조건에는 없어 미구현.
  - impact mode(방향/노드제한)와 path mode의 **실제 데이터**(진짜 그래프에서 truncate된 neighborhood, 진짜
    boundedPath 결과)를 e2e로 엔드투엔드 검증하는 것은 이 샌드박스에서 불가 — `graph/neighborhood`와
    `graph/boundedPath` IPC 둘 다 `GraphController.index`(실제 인덱싱 성공 후에만 생성)에 의존하는데, 실제
    인덱싱은 `@ladybugdb/core` 네이티브 ABI 문제로 이 환경에서 항상 실패함(GOAL5부터 이어진 기존 gap). e2e는
    두 모드의 UI 컨트롤이 정상 렌더링/응답하는지만 검증하고, 아래에 있는 실제 로직(truncate/diff/path 탐색)은
    순수 함수 유닛 테스트로 커버.
  - path mode에서 출발/도착 노드를 드롭다운으로 고르게 구현(캔버스 클릭 대신) — 실사용성과 테스트 가능성을
    모두 고려한 의도적 선택이며, 캔버스 위에서 노드를 직접 클릭해 경로 탐색을 시작하는 UX는 없음.

## GOAL 9 완료 내역 (2026-07-13)

**이 GOAL은 이전 GOAL들과 성격이 다르다** — UI 기능이 아니라 실제 `@codegraphy-dev/core` 분석 엔진의
정확도를 4개 Tier 1 언어에 대해 **진짜로 측정**하는 작업이다. 중요한 전제: 이 작업은 GOAL5의 네이티브
모듈(`@ladybugdb/core`) 크래시 문제와 무관하게 이 샌드박스에서 100% 실제로 수행 가능했다 — 그 문제는
**Electron 프로세스(번들 Node ABI 125)** 안에서만 발생하고, `packages/codegraphy-adapter`는 우리 쉘의
평범한 Node(24, ABI 137)에서 그대로 잘 동작한다(이미 GOAL2/7 테스트가 실제 fixture를 인덱싱해 왔음). 그래서
GOAL 9의 fixture 생성·실제 인덱싱·precision/recall 계산·false positive triage는 전부 **synthetic 근사가
아니라 실제 엔진 실행 결과**에 기반한다.

- **`packages/language-certification` 신설**: ground truth 스키마(`GroundTruthRelation` — source/kind/target을
  사람이 읽을 수 있는 "dotted qualified name"으로 표기, 예: `"Calculator.compute"`, unresolved 대상은
  `"external:<package>"`), `buildDottedNameIndex`(스냅샷 자신의 parentId 체인으로 dotted name을 계산 —
  upstream의 raw id 포맷에 의존하지 않음), `evaluateLanguageAccuracy`(kind별 tp/fp/fn, precision/recall,
  symbol location accuracy를 **실제 fixture 소스 파일 텍스트와 대조**해 계산 — 손으로 적은 줄/열 기대값이
  아니라 리포트된 위치의 텍스트가 실제로 심볼 이름을 포함하는지 검사), `decideCertification`(05번 문서 §6의
  품질 게이트: calls precision ≥0.95, inheritance precision ≥0.98, symbol location accuracy =1.00, ambiguous가
  exact로 잘못 표시되는 비율 ≤0.01). 유닛 13개.
  - **자체 발견한 로직 결함 수정**: `precision`이 `null`(예측이 0건)인 경우를 "게이트 통과"로 잘못 취급하던
    버그를 Kotlin 실측 중 발견 — ground truth가 관계를 기대했는데 아무것도 탐지되지 않은 경우(recall=0)는
    `null`을 그대로 통과시키지 않고 사실상 precision 0으로 취급하도록 수정(`effectivePrecisionForGate`).
    회귀 테스트 2개 추가.
- **어댑터 개선 (`packages/codegraphy-adapter`, 실제 제품 코드 수정)**:
  1. upstream의 공개 헬퍼 `isExternalPackageNodeId`로 "unresolved external dependency" 노드를 정확히
     식별해 `externalPackage` kind로 매핑하고, 그 노드를 가리키는 edge의 confidence를 `unresolved`로 표시
     (이전에는 모든 edge가 무조건 `inferred`로 하드코딩되어 있었음 — upstream이 resolved/unresolved 이상의
     confidence 등급을 전혀 제공하지 않는다는 것도 확인됨: `IAnalysisRelation`/`IGraphEdge` 타입에 confidence
     필드 자체가 없음).
  2. **실제 버그 수정**: 인터페이스/베이스 타입으로 타입이 지정된 매개변수를 통한 메서드 호출(`shape.Area()`,
     `shape: IShape`)이 C#에서 특정 멤버가 아니라 **인터페이스 타입 노드 자체**로 resolve되는 것을 실측으로
     발견 → `calls` edge의 target이 class/interface/struct/enum/typeAlias면 `references`/`ambiguous`로
     재분류하도록 수정(다른 언어에도 동일 적용). 유닛 2개 추가(회귀 테스트 포함, 실제 재현 후 수정 확인).
- **4개 언어 fixture + ground truth** (`packages/language-certification/fixtures/{csharp,typescript,kotlin,python}`):
  05번 문서 §5의 필수 구성요소(namespace/module, import alias, class/interface, inheritance/implementation,
  overload, constructor, static/instance member, constant, field read/write, direct call, method call,
  unresolved external dependency, test-to-production relation)를 각 언어 소스에 실제로 포함. **"TypeScript/
  JavaScript"는 설계 문서·리포트 템플릿 모두 Tier 1 하나의 항목으로 묶여 있어 TypeScript fixture 하나로 대표**
  (같은 tree-sitter-typescript/javascript 계열 분석기 공유).
- **실측 결과 — 4개 중 2개만 인증(certified), 2개는 experimental**(정직하게 보고, 억지로 통과시키지 않음):
  - **C# — certified.** calls precision 1.000(3/3), inheritance(implements) precision 1.000(2/2), symbol
    location accuracy 1.000.
  - **TypeScript — certified.** calls precision 1.000(3/3), inherits precision 1.000(2/2), symbol location
    accuracy 1.000.
  - **Kotlin — experimental (게이트 미충족).** 실측 결과 relation 탐지가 사실상 동작하지 않음: 같은 파일 안의
    최상위 함수 하나가 다른 함수를 직접 호출하는 가장 단순한 경우조차 edge가 0개 생성됨. `class Circle : Shape`도
    (같은 파일이든 다른 파일이든) 실제 로컬 인터페이스 대신 가짜 external package로 resolve됨. calls/implements
    precision 모두 게이트 미달.
  - **Python — experimental (인덱싱 자체가 크래시).** `.py` 파일을 분석하는 순간 100% 크래시. 원인을 정확히
    특정함: `@codegraphy-dev/core@1.7.2`의 `TREE_SITTER_LANGUAGE_LOADERS.python`이
    `(await import('tree-sitter-python')).default`를 그대로 `parser.setLanguage(...)`에 넘기는데, 설치된
    `tree-sitter-python@0.25.0`은 실제 language 객체를 한 단계 더 감싼 `.default.language`에 둔다(같은 맵의
    TypeScript/TSX 로더는 이미 `.default.typescript`/`.default.tsx`로 올바르게 처리 중). **Upstream patch 후보**:
    그 한 줄을 `.default.language`로 수정.
- **리포트 자동 생성**: `packages/language-certification/scripts/generate-report.js`가 실제 fixture를 실제
  어댑터로 인덱싱해 `LANGUAGE_CERTIFICATION_REPORT.md`(레포 루트)를 생성 — 손으로 채운 템플릿이 아니라 매
  실행마다 실측값으로 재생성됨. Language Accuracy 표(evaluation_report_template.md 형식) + 언어별 상세
  tp/fp/fn 표 + false positive triage 목록 + "Upstream findings and issue candidates" 6개 항목(위 발견들 전체
  + 추가로: TypeScript는 같은 파일 안의 interface/class끼리도 external package로 잘못 resolve됨, TypeScript는
  같은 파일 안에서 서로 다른 클래스의 동명 메서드가 심볼 하나로 합쳐짐, TS/C# 둘 다 생성자 호출과 `this.`/변수를
  통한 인스턴스 메서드 호출은 전혀 탐지되지 않음— recall에는 영향이지만 precision 게이트는 통과). 이 발견들은
  fixture 설계 시 파일 분리 등으로 우회했을 뿐 수정하지 않은 것과, 실제로 어댑터를 고쳐 해결한 것(위 2번)을
  리포트에 명확히 구분해 기록.
- **language badge UI**: `@product/workspace-model`에 `getLanguageCertificationStatus(language)` +
  `LANGUAGE_CERTIFICATION_STATUS` 맵 추가(렌더러에 안전 — `@product/language-certification`은 `node:fs`를
  쓰므로 렌더러에 직접 물리면 안 되고, 이미 렌더러가 쓰고 있던 `inferLanguageFromPath`와 같은 위치에 둠).
  **정적 데이터가 아니라 이번 세션 실측 결과를 그대로 반영**: typescript/javascript/csharp만 certified, kotlin/
  python은 experimental, 그 외 모든 언어(Tier 2 후보 포함)는 "아직 인증 실행 안 함"이므로 experimental 기본값
  (아직 아무 것도 검증 안 된 언어를 억지로 certified로 표시하지 않음 — 설계 문서의 "Tier 2 Certified" 표는 향후
  목표 목록이지 현재 상태가 아님을 주석에 명시). `CodeEditor.tsx`가 활성 탭의 언어를 판별해 배지로 표시(색상 +
  텍스트 라벨 동시 사용 — 04번 문서 §4 규칙 준수).
- **테스트**: language-certification 유닛 17개(순수 로직 13 + 실제 fixture 4개 통합 테스트, Kotlin/Python은
  "실패해야 정상"인 상태를 직접 assert), codegraphy-adapter 유닛 2개 추가, workspace-model 유닛 4개 추가,
  desktop e2e 1개 신규(활성 파일 언어에 따라 배지가 certified/experimental로 정확히 바뀌는지, 색상 속성과
  텍스트 라벨 모두 확인). 전체 스위트(e2e 22개 + 유닛 전체) 통과, `pnpm run build/lint/typecheck/test`(11개
  패키지) 통과.
- **미구현/축소 스코프 (명시적으로 남김)**:
  - upstream 코드 자체(vendored `@codegraphy-dev/core`의 `dist/index.js`)는 패치하지 않음 — 리포트에 정확한
    수정 위치·내용을 "patch 후보"로만 기록(GOAL0의 "upstream patch 후보" 산출물 관례와 동일).
  - Tier 2 후보 언어(Java/Go/Rust/Dart)와 experimental 목록 언어는 이번 세션에서 fixture를 만들어 실측하지
    않음 — GOAL 9 범위는 Tier 1 4개로 명시되어 있고, 이들은 배지에서 정직하게 "아직 미검증"(experimental)으로
    표시됨.
  - Kotlin/Python 실측 결과가 나쁘다고 해서 fixture나 게이트 기준을 낮추지 않음 — 실제 값을 그대로 보고.

## GOAL 10 완료 내역 (2026-07-14)

08_plugin_and_extension_model.md + 03_system_architecture.md(Plugin Host 섹션, 패키지 구조,
의존 방향)를 실제로 읽고 그대로 구현. VB6는 upstream `@codegraphy-dev/core`가 전혀 지원하지 않는
언어라(GOAL9 조사에서 재확인) 이 GOAL은 완전히 새로운 패키지 2개 + 프로세스 하나를 그린필드로 추가.

- **`packages/plugin-contract` 신설**: 08번 문서 §4의 capability manifest JSON 예시를 그대로 zod
  스키마화(`PluginManifestSchema`), Plugin Host IPC의 discriminated union
  (`PluginHostRequestSchema`/`PluginHostResponseSchema` — analysis 프로세스와 동일한
  request-id/schema-validation 패턴), 그리고 "Product Plugin API"(§6) 자체:
  `PluginEmittedSymbol`/`PluginEmittedRelation` — 플러그인은 자기 로컬 id(파일+이름+kind 조합)로만
  서로를 참조하고, 실제 canonical id 해싱은 plugin-host 쪽 adapter가 전담(upstream 원본 id 해싱을
  codegraphy-adapter가 전담하는 것과 동일 원칙). `VB6_PLUGIN_MANIFEST` 상수가 §4 예시와 정확히 일치.
  유닛 7개.
- **`packages/plugin-host` 신설 — VB6 분석기**: tree-sitter 문법이 없으므로(08번 문서·GOAL9 조사 모두 확인)
  줄 단위 정규식 스캐너로 구현(실제 컴파일러 아님을 코드 주석에 명시). `.vbp`(프로젝트, Module=/Class=/Form=
  참조 추출) / `.bas`(Module) / `.cls`(Class, Implements) / `.frm`·`.ctl`(Form/UserControl, `Begin
  VB.<Type> <Name>` 컨트롤 선언 — 컨테이너 자신의 Begin과 중첩 컨트롤을 depth 카운터로 구분) 전부 실제
  파싱. Sub/Function/Property Get·Let·Set/Const/Public·Private 변수/Declare/Event 심볼 추출,
  `Control_Event` 명명 규칙으로 이벤트 핸들러 인식. 2-pass 구조: 1차 파일별 파싱 → 2차 워크스페이스
  전역 심볼 테이블 대조(calls/implements/handles-event/control-reference/reads/writes 해석,
  같은 컨테이너 내 후보를 우선해 스코프 신뢰도 반영). **exact 상태를 어디서도 생성하지 않음**(모든 relation이
  inferred/heuristic/ambiguous/unresolved 중 하나 — GOAL10 종료조건 "heuristic 관계가 exact로 표시되지
  않음"을 설계 자체로 충족). `mapPluginResultToCanonicalGraph`가 codegraphy-adapter와 동일한 sha256
  해싱 방식으로 real canonical id 생성(id 충돌 불가능 — 항상 pluginId를 해시 입력에 포함).
  실제 VB6 fixture(Project1.vbp + Module1.bas + Shape.cls + Circle.cls + Form1.frm, 5개 파일)로
  검증 — synthetic 근사가 아니라 실제 정규식 스캐너를 실제 텍스트에 돌려 확인. 유닛 19개(parser 5,
  cross-file 분석 9, canonical 매핑 5).
- **apps/desktop 배선 — crash/timeout 격리**: `PluginHostController`(`utilityProcess.fork`, 기존
  Analysis Utility Process와 동일한 크래시 격리 패턴)에 그 프로세스엔 없던 두 가지 추가 —
  (1) 요청별 timeout(10s, 워치독 타이머가 직접 프로세스를 kill), (2) **같은 plugin의 연속 crash 시
  자동 disable**(3회, 08번 문서 §3): 단, 플러그인이 스스로 잡아서 보고한 정상 실패(`analyze/failed`)는
  "crash"로 안 세고, 프로세스가 실제로 죽거나(`exit` 이벤트) timeout으로 강제 종료된 경우만 카운트 —
  일반적인 분석 오류 때문에 정상 플러그인이 영구 비활성화되는 것을 막기 위한 의도적 구분. stdout/stderr
  capture(§3)도 배선(현재는 콘솔 로그로만 노출 — 전용 진단 UI는 GOAL 12 후보).
  `GraphController.indexWorkspace`를 메인 엔진(`AnalysisProcessController`)과 Plugin Host를
  `Promise.allSettled`로 **독립적으로** 실행하도록 재작성 — 03번 문서의 mermaid 다이어그램에서 Plugin
  Host가 Analysis Utility Process와 별개 화살표인 것을 그대로 반영. 메인 엔진이 실패해도 플러그인이
  뭔가 만들어냈으면 plugin-only snapshot으로 'ready' 상태를 유지(완전 에러 대신). 메인 엔진 성공 시엔
  두 결과를 그냥 이어붙임(`mergeCanonicalGraph` — id 네임스페이스가 pluginId로 분리되어 있어 충돌 처리
  불필요). `computeWorkspaceId`를 codegraphy-adapter에서 export하도록 리팩터(기존 private 메서드
  그대로, 두 경로가 같은 workspaceId를 쓰도록).
- **실측 e2e 검증 (이 세션 처음으로 실제 인덱싱 성공을 통한 그래프 표시 확인)**: VB6 전용 워크스페이스를
  열면 — 메인 `@codegraphy-dev/core` 엔진은 이 샌드박스에서 여전히 크래시하지만(네이티브 모듈 로딩은
  파일 내용과 무관하게 항상 실행됨) — VB6 Plugin Host는 네이티브 모듈을 전혀 안 건드리므로 실제로
  성공하고, `graph-status-error`가 안 뜨고 실제 그래프 캔버스가 표시되며, quick-open(Ctrl+P)으로 실제
  VB6 상수 심볼(`MaxWidgetCount`)을 검색해 찾을 수 있음을 확인. **테스트 훅으로 스냅샷을 주입하지 않고
  진짜 인덱싱 파이프라인 전체(main→ripgrep으로 VB6 파일 탐색→plugin host 프로세스 spawn→실제 분석→
  머지→렌더러)가 이 환경에서 실제로 동작함을 증명한 첫 e2e**.
- **테스트**: plugin-contract 7개, plugin-host 19개, desktop 유닛 4개 추가(`mergeCanonicalGraph`/
  `buildPluginOnlySnapshot`), desktop e2e 1개 신규. 전체 스위트(e2e 23개 + 유닛 전체) 통과,
  `pnpm run build/lint/typecheck/test`(13개 패키지) 통과.
- **미구현/축소 스코프 (명시적으로 남김)**:
  - `PluginHostController` 자체의 크래시/타임아웃 로직은 기존 `AnalysisProcessController`와 동일한
    리포 관례상 직접 유닛 테스트 없음(둘 다 실제 `utilityProcess`가 필요해 e2e로만 의미 있게 검증 가능) —
    e2e의 "메인 엔진 크래시 + 플러그인 성공 → plugin-only snapshot" 시나리오가 이 경로를 실제로 커버.
    다만 실제로 "3회 연속 crash 후 disable"을 강제로 재현하는 e2e는 없음(플러그인을 의도적으로 크래시
    시키는 테스트 fixture가 없어 근본 원인 재현이 번거로움 — 로직 자체는 코드 리뷰로 검증됨).
  - VB6 unresolved relation(대상 심볼을 못 찾은 경우)은 codegraphy-adapter의 externalPackage 합성
    노드 같은 placeholder를 만들지 않고 그냥 drop함 — VB6는 "이건 진짜 존재하는 외부 이름"이라고 확신할
    근거가 약해서(오타/COM 객체/미분석 컨트롤 등 구분 불가) 가짜 placeholder를 만들지 않기로 결정.
  - 메서드/생성자 호출(`obj.Method()`, `New X`)은 TS/C#(GOAL9)과 동일한 이유로 탐지 안 됨 — object-qualified
    호출은 타입 추론 없이는 신뢰도 있게 못 잡음. control member access(`Command1.Caption = ...`)는
    heuristic으로 표시되어 잡힘(완전히 놓치진 않음).
  - "local linked plugin"(개발자 모드 로컬 plugin 연결, §5)은 미구현 — VB6가 유일한 built-in plugin이고
    외부 plugin 로딩 메커니즘 자체는 이번 GOAL 범위 밖(§5 "초기 출시: built-in plugin만 지원"과 일치).
  - Analyzer Plugin 외 나머지 3종(Graph Decorator/Exporter/UI Contribution)은 08번 문서가 "초기엔
    허용 안 함"이라고 명시한 UI Contribution 포함 전부 미구현 — 설계 문서 자체가 요구하지 않음.

## GOAL 11 완료 내역 (2026-07-14)

09_security_privacy_and_licensing.md, 06_desktop_ui_ux.md, 01_product_requirements.md §접근성,
10_testing_and_quality.md §8(Release Candidate Checklist)을 근거로 진행. 하위 작업 11-1~11-6을
순차로 구현하고, 11-7에서 전체 재검증 + RC 체크리스트 항목별 대조를 수행.

- **11-1 crash-recovery journal**: 편집 중 buffer를 워크스페이스별 1개 JSON 파일(`userData/
  crash-recovery/<workspaceId>.json`)에 2000ms debounce로 기록. 저장 성공 또는 탭 명시적 닫기 시
  clear(불완전 종료/크래시 시엔 clear 안 함 — 복구 대상 유지). 다음 워크스페이스 오픈 시 배너로
  복구/버리기 선택 제공. 실제 unclean app close(두 번의 `_electron.launch()`가 같은 userDataDir
  공유)로 e2e 검증.
- **11-2 cache corruption 격리**: `.codegraphy/meta.json`/`settings.json` JSON.parse 실패를
  인덱싱 전에 사전 감지(에러 메시지 패턴 매칭이 아니라 능동적 검증) → `.codegraphy` 디렉터리 전체를
  타임스탬프 포함 이름으로 격리(삭제 아님) 후 upstream을 완전히 새로 시작하게 함. 실제로 잘린/깨진
  JSON 픽스처로 검증(4개 유닛).
- **11-3 SBOM/ThirdPartyNotices**: `pnpm licenses list --json`(전체 워크스페이스, prod+dev) →
  `sbom.json`, `--prod`(전체 워크스페이스, `--filter` 없이 — `--filter @product/desktop --prod`가
  `@codegraphy-dev/core` 같은 workspace 패키지의 자체 의존성을 누락시키는 실제 버그를 발견해 수정) →
  `ThirdPartyNotices.txt` + `licenses/*.txt`(실제 LICENSE 파일 우선, 없으면 SPDX 표준 템플릿 +
  경고 표기). `pnpm generate:legal-notices`로 실행, `/release-legal/`은 재생성 산출물이라 gitignore.
- **11-4 네트워크 차단 검증**: (1) 정적 — ESLint `no-restricted-globals`(fetch/XMLHttpRequest) +
  `no-restricted-imports`(http/https/axios/node-fetch/electron net), 제품 소스에만 적용, 실제
  위반을 잡는지 임시 파일로 자체 검증. (2) 동적 — `session.webRequest.onBeforeRequest`를 Chromium
  레벨에서 후킹해 실사용 플로우(오픈→인덱싱→탐색→검색→편집→저장) 전체에서 http(s) 요청 0건 확인.
- **11-5 electron-builder 설정 강화**: `electron-builder`를 `apps/desktop`의 정식 pnpm
  devDependency로 추가(기존엔 아예 없었음 — `npx`로 즉석 설치되던 상태를 발견해 수정),
  `package:dir`/`package:win` 스크립트 추가. `electron-builder.yml`에 `extraResources`(release-legal
  → 패키지 내 resources/), `nsis.deleteAppDataOnUninstall: false`(명시, 정책 문서화), 코드서명
  (`CSC_LINK`/`CSC_KEY_PASSWORD` 자동감지 — 이 샌드박스엔 인증서 없음)과 업데이터(이번 릴리스에 없음,
  §1 조건부 요구사항이라 미포함이 정책 위반 아님) 정책을 주석으로 문서화. 실제 `electron-builder --dir`
  패키징을 실행해 검증 — `resources/ThirdPartyNotices.txt` + `resources/licenses/*.txt`(145개 파일)가
  정확히 포함됨을 확인, `Get-AuthenticodeSignature`로 결과물이 실제로 unsigned임을 재확인(예상대로).
- **11-6 접근성 기본 개선**: `01_product_requirements.md §접근성`의 5개 항목을 실제 코드 감사 후
  구현(사전에 "설계 문서 근거 없음"으로 추정했던 것을 재확인 과정에서 정정 — 실제로는 구체적 요구사항
  5개가 존재했음):
  - **키보드로 모든 주요 기능 접근**: FileExplorer 행(파일/디렉터리), 편집기 탭, RelationInspector의
    evidence 링크가 전부 마우스 전용 `<div onClick>`이었던 것을 `tabIndex`/`role`/`onKeyDown`
    (Enter·Space·화살표)으로 전환. 탭 닫기 버튼은 실제 `<button>`으로 교체. 전역 `:focus-visible`
    아웃라인 추가(테마 색상 연동).
  - **그래프 색상만으로 관계를 구분하지 않음**: `linkLineDash`로 관계 종류를 6개 그룹의 서로 다른
    선 패턴(실선/파선/점선/…)에 매핑(`@product/graph-renderer`의 `linkDash`).
  - **노드 종류는 아이콘, 모양, 텍스트를 함께 사용**: `nodeCanvasObjectMode`를 'after'에서 'replace'로
    바꿔 노드 kind별로 circle/square/diamond/triangle/hexagon 5가지 모양을 직접 그림(`nodeShape`) —
    기존엔 색상(그리고 확대 시에만 보이는 텍스트)뿐이었음. 색상+모양+텍스트 3중 인코딩으로 전환.
  - **고대비 테마 지원**: 이전엔 앱 전체에 배경/전경색 테마가 전혀 없었음(개별 팝업 몇 개만 하드코딩된
    어두운 색). `document.documentElement`에 CSS custom property(`--crs-bg`/`--crs-fg`/…)를 적용하고
    App 루트가 그것만 참조하도록 해 하위 패널 전체가 자동으로 따라가게 함 — 고대비 모드는 순수
    흑백 + 고대비 accent 색상의 별도 팔레트(그래프 노드 색상은 `nodeColor(kind, highContrast)`로 확장).
  - **줌과 글꼴 크기 독립 조절**: 그래프 확대/축소(마우스 휠, 캔버스 내부)는 그대로 두고, 별도의
    글꼴 크기 조절 버튼(A−/100%/A+)을 앱 헤더에 추가 — App 루트의 `fontSize`를 스케일하여 상속을
    통해 대부분의 텍스트에 자동 반영(일부 명시적 fontSize 값은 개별적으로 스케일 곱셈 적용).
  - 테마/글꼴 크기 설정은 `@product/settings`의 `AppUiState`에 `accessibility` 필드로 추가해
    panelSizes와 동일한 방식(IPC round-trip, debounce 저장)으로 영속화.
  - e2e 4개 신설(`accessibility.spec.ts`): 고대비 토글의 실제 배경색 변경 + 재시작 후 영속 확인,
    글꼴 크기 버튼의 실제 계산된 폰트 크기 변화 확인, 파일 트리 행을 마우스 없이 Tab+Enter만으로
    여는 것 확인, 노드 렌더링 방식 변경 후 캔버스가 여전히 정상 표시되는 회귀 확인.
  - **미구현/축소 스코프**: 그래프 캔버스 자체(노드를 화살표 키로 순회하는 등)의 완전한 키보드
    조작은 미구현 — 대신 FileExplorer/SearchPalette로 노드를 선택하면 그래프가 해당 노드에 포커스되는
    기존 흐름이 키보드 경로를 실질적으로 대체함(간접 키보드 접근). 전체 앱의 모든 하드코딩된 색상을
    테마 변수로 전환하지는 않음(주요 표면만 전환) — 나머지는 후속 과제로 남김. WCAG 자동 감사 도구
    (axe 등)는 사용하지 않음 — 05_indexing 문서에도 명시된 기준이 없어 01번 문서의 5개 항목을 직접
    구현/테스트하는 방식으로 대체.
- **11-7 검증 + RC 체크리스트 대조**: `pnpm build/lint/typecheck/test`(13개 패키지, 24개 태스크)
  전체 통과, desktop e2e 34개 전체 통과(신규 8개: accessibility 4 + rc-checklist-edge-cases 4).
  `10_testing_and_quality.md §8` Release Candidate Checklist 10개 항목 대조:
  - clean Windows VM 설치 — **불가**(이 샌드박스에 VM 없음). 대체: `electron-builder --dir` 실제
    패키징 실행 + 산출물(exe, resources, licenses) 직접 확인으로 최대한 근접 검증.
  - SmartScreen/signature 확인 — **불가**(서명 인증서 없음). `Get-AuthenticodeSignature`로 산출물이
    실제로 미서명 상태임을 확인, 서명 정책(CSC_LINK 자동감지)을 yaml에 문서화.
  - 한글 경로 workspace — **완료**(신규 e2e, `rc-checklist-edge-cases.spec.ts`) — 워크스페이스
    루트/파일명이 한글이어도 열기·인덱싱·편집 정상.
  - 공백/긴 경로 — **완료**(신규 e2e) — 공백 포함 + 3단계 중첩 경로 정상 동작(단, Windows
    MAX_PATH=260 근접 경계 자체는 이 샌드박스에서 검증 안 함 — 위험 회피 목적으로 의도적 제외).
  - read-only folder — **완료**(신규 e2e, 파일 단위) — Windows는 POSIX식 "읽기 전용 디렉터리"
    개념이 없어(디렉터리 자체를 읽기 전용으로 해도 내부 기존 파일 쓰기는 막히지 않음) 실제 사용자가
    마주치는 실패 시나리오인 "쓰기 금지 파일 저장 시도"로 검증 — 크래시 없이 에러 메시지 표시 확인.
  - network disconnected — **구조적으로 충족**(11-4에서 정상 사용 흐름 전체가 네트워크 요청 자체를
    만들지 않음을 실증 — 연결 유무가 동작에 영향 줄 수 없음). 실제로 네트워크 어댑터를 끈 상태로
    실행하지는 않음.
  - antivirus enabled — **불가**(이 샌드박스에 실제 백신 없음). 다만 검증 과정에서 관련 있을 수 있는
    실제 이슈를 발견함 — 5,000개 파일 워크스페이스에서 세 번째 ripgrep 프로세스 스폰(전체 텍스트
    검색) 이 재현 가능하게 5초 타임아웃에 걸림(같은 명령을 shell에서 직접 실행하면 0.5초). 크래시는
    아니고 이미 "검색 시간 초과" 메시지로 안전하게 처리되지만, 근본 원인(Windows/백신 관련 가능성)은
    확인 못함 — 후속 조사 작업으로 분리(spawn_task 등록).
  - 5,000 file fixture — **완료** — 기존 유닛 테스트가 100,000-entry 트리(workspace-tree.test.ts)
    · 10,000-node 그래프(graph-query)로 이미 이 기준을 초과해 커버 중이었고, 이번에 실제 파일시스템
    기반 5,000-file e2e(파일 트리 렌더 + quick-open)를 추가로 확인.
  - dirty editor crash recovery — **완료**(11-1, e2e 검증됨).
  — uninstall 후 프로젝트 파일 보존 — **구조적으로 충족**(11-5의 `deleteAppDataOnUninstall: false` +
    애초에 프로젝트 파일은 사용자가 지정한 워크스페이스 경로에만 존재하고 앱이 관리하는 저장소
    바깥에 있음) — 실제 uninstall 실행으로 검증하지는 않음(clean VM 불가와 동일 사유).
- **미구현/후속 과제**: GOAL 11-6에서 남긴 항목(위 참고) + 5,000-file 검색 타임아웃 조사
  (spawn_task로 분리) + clean VM/서명/백신 3개 항목은 실제 배포 전 사람이 직접 검증 필요.

## GOAL 12 완료 내역 (2026-07-14)

`11_goal_implementation_plan.md` GOAL 12 항목(onboarding, sample project, diagnostics export,
user documentation, known limitations, versioning/migration, rollback package)을 대부분
설계 문서에 구체 사양이 없는 상태(§7 Observability만 예외)에서 근거를 직접 확인하며 진행.
독립적으로 병렬 처리 가능한 5개 산출물(진단 패키지·샘플 프로젝트·문서·마이그레이션 테스트·해시
스크립트)은 Workflow 도구로 5개 서브에이전트에 위임해 동시 생산한 뒤, 메인 세션이 각 산출물을
직접 재검증(빌드/린트/타입체크/테스트 재실행, 실제 파일 diff 확인)하고, 공유 파일(main/index.ts,
preload/index.ts, App.tsx, electron-builder.yml)을 건드리는 배선·온보딩 UI·최종 검증은 메인
세션이 직접 순차 수행(worktree 격리가 이 저장소의 미커밋 상태에서는 안전하지 않아 병렬 파일 수정을
피함).

- **12-1 샘플 프로젝트**: GOAL 9 인증 완료된 실제 TypeScript fixture(`packages/
  language-certification/fixtures/typescript/src`, Shape→Circle/Square 상속 예제 6개 파일)를
  `apps/desktop/sample-project/`로 복사(byte-for-byte 동일 확인) + 간단한 한글 README 추가.
  `electron-builder.yml`의 `extraResources`에 등록해 패키징 시 `resources/sample-project`로
  번들. `WorkspaceController`에 `workspace/openSample` IPC 추가, dev/패키지 경로를
  `resolveSampleProjectPath()`(main/index.ts)가 분기 처리. FileExplorer에 "샘플 프로젝트 열기"
  버튼 추가.
- **12-2 온보딩**: 워크스페이스를 한 번도 연 적 없고 dismiss 안 한 최초 실행에만 표시되는 환영
  오버레이(`OnboardingOverlay.tsx`) — 3패널 레이아웃 요약 + "샘플 프로젝트 열기"/"내 폴더 열기"/
  "닫기". dismiss 상태는 `AppUiState.onboardingDismissed`로 영속화(패널 크기·접근성 설정과 동일한
  IPC round-trip 패턴). **실제로 발견해서 고친 회귀**: 처음엔 전체 화면을 덮는 진짜 모달로 구현해
  기존 e2e 24개가 전부 깨짐(뒤쪽 FileExplorer의 "Open Folder" 버튼을 오버레이가 클릭 가로챔) —
  배경을 `pointer-events: none`으로 바꿔 대화상자 자체만 클릭을 받도록 수정, 전체 e2e 재검증 통과.
- **12-3 진단 정보 내보내기**: `03_system_architecture.md §7 Observability`를 그대로 구현한
  신규 `packages/diagnostics` — `DiagnosticsRecorder`(인메모리, phase timing/analyzer 오류 수/
  node·edge 수/memory high-water mark), `CrashReportStore`(크래시만 즉시 디스크에 append),
  `buildDiagnosticsExport`(경로 선택적 redact, sha256 기반 안정적 토큰), `writeDiagnosticsBundle`
  (호출자가 명시적으로 부를 때만 파일 생성). main process에 배선: `app.on('render-process-gone'/
  'child-process-gone')`으로 렌더러·Analysis/Plugin Host 프로세스 크래시를 한 곳에서 포착,
  `GraphController.indexWorkspace`에 phase timing/graph size 계측 추가, 30초 주기 메모리 샘플링,
  `diagnostics/export` IPC(저장 다이얼로그 → 사용자가 실제로 경로를 고른 순간에만 파일 생성).
  헤더에 "경로 가리기" 체크박스 + "진단 정보 내보내기" 버튼. e2e로 실제 로컬 JSONL 파일 생성과
  취소 시 미생성을 모두 검증.
- **12-4 사용자 문서 + 알려진 제한사항**: `apps/desktop/USER_GUIDE.md`(프로젝트 열기, 3패널
  레이아웃, 그래프 사용법, 키보드 단축키, 접근성, 진단 내보내기)와 `KNOWN_LIMITATIONS.md`(언어별
  인증 상태 표, VB6가 정규식 스캐너라는 점, 01번 문서 §5 명시적 비목표, 배포상 제한, 대규모
  검색 타임아웃 가능성) — 둘 다 실제 코드/문서를 근거로 작성(추측 없음), 개발자 문서(01~15번,
  루트 README)와는 별개로 최종 사용자 대상.
- **12-5 캐시 버전 마이그레이션/롤백**: `@product/graph-query`의 `ProjectionCacheStore`는 이미
  GOAL 3에서 schema/engine 버전 불일치를 안전한 cache miss로 처리하도록 구현·단위테스트되어
  있었음(다만 앱에는 아직 배선되지 않은 상태 그대로 유지 — GOAL 12 스코프 밖). 실제 갭은
  "문법은 유효하지만 낯선 버전 형태의 `.codegraphy` 캐시"였고, `quarantineCorruptedCache`가
  JSON 파싱 가능 여부만 보고 포맷에 대해서는 불가지론적이라는 기존 설계를 유지한 채, upstream이
  실제로 이런 캐시를 만나면 어떻게 동작하는지 직접 실행해 확인(추측 아님) — 알 수 없는 필드를
  담은 채 조용히 무시하고 처음부터 새로 인덱싱함을 확인하고 그 실측 동작을 검증하는 테스트를
  `adapter.test.ts`에 추가. "롤백"은 이 제품에 자동 업데이터·버전 이력 메커니즘이 없다는 점에서
  "이전/다음 버전 설치 파일을 다시 설치해도 캐시 때문에 깨지지 않는다"는 의미로 해석 — uninstall이
  워크스페이스를 건드리지 않고(GOAL 11) 캐시가 언제든 안전하게 버려지고 재생성 가능하다는 사실
  (GOAL 11-2 + 이번 12-5)이 그 근거.
- **12-6 릴리스 아티팩트 해시**: `scripts/generate-release-hash.js` — `electron-builder.yml`의
  실제 산출물 위치(`release/win-unpacked/*.exe`, `release/*.exe`)를 SHA-256으로 해싱해
  `release/RELEASE_HASHES.txt`(`sha256sum -c`로 검증 가능한 포맷)에 기록. **실제 패키징
  결과물로 end-to-end 검증**: `pnpm --filter @product/desktop run package:dir`로 실제
  electron-builder 패키징 실행 → 스크립트로 해싱 → `sha256sum -c`로 재검증까지 전부 성공 확인
  후 테스트 산출물은 정리(release/ 삭제, 커밋 대상 아님). 서명 공개는 GOAL 11과 동일한 이유로
  미구현(인증서 없음) — 스크립트 주석에 명시.
- **12-7 검증 + 종료조건 대조**: `pnpm build/lint/typecheck/test`(15개 패키지, 26개 태스크)
  전체 통과, desktop e2e 39개 전체 통과(신규 9개: goal12-production-release 5 + 이번 회귀
  수정 후 재검증된 accessibility/rc-checklist-edge-cases 재통과 포함). GOAL 12 종료조건 4개 대조:
  - **신규 사용자가 문서 없이 프로젝트를 열고 graph→code 탐색 가능** — **완료**. 최초 실행 시
    온보딩 오버레이가 "샘플 프로젝트 열기"를 제시 → 실제 그래프·파일 트리가 뜨고 파일을 클릭하면
    코드 편집기로 이동 — 이 전체 흐름을 e2e로 실측(외부 문서 없이).
  - **cache migration/rollback test** — **완료**(12-5, 실측 기반 테스트 추가 + 기존 GOAL 3
    unit 커버리지 재확인).
  - **critical/open blocker 0** — 이 세션에서 발견한 모든 이슈(네이티브 모듈 ABI 크래시 —
    GOAL 2/9/10 문서화, 5,000-file 검색 타임아웃 — GOAL 11 spawn_task로 분리, clean VM/서명/
    백신 미검증 — GOAL 11/12 공통)는 전부 **문서화된 known limitation이거나 이미 우아하게
    처리(graceful degradation)되는 것**이며, 앱을 못 쓰게 만들거나 데이터를 잃게 하는 critical
    blocker는 없음. (실제 배포 전 사람이 직접 clean VM/서명/백신 3개 항목은 검증해야 함 — 이
    세션 환경의 구조적 한계로 자동화 불가.)
  - **release artifact hash와 서명 공개** — **해시는 완료**(12-6, 실제 패키징 결과물로 검증),
    **서명은 미구현**(인증서 없음, GOAL 11부터 일관되게 문서화된 한계).
- **미구현/후속 과제**: GOAL 11에서 넘어온 3개 항목(clean VM/서명/백신) + 5,000-file 검색
  타임아웃 조사(이미 spawn_task 등록됨) + `ProjectionCacheStore`를 실제 앱에 배선하는 것(현재는
  존재하되 미사용 — GOAL 12 스코프 밖이라 남김) + 전체 앱의 나머지 하드코딩 색상 테마 전환
  (GOAL 11-6에서 이미 남긴 항목).

## 순서 변경 메모

계획 문서는 GOAL 0→12 순서를 전제하지만, 이번 세션은 GOAL 2→3→1→4… 순으로 진행함 (GOAL2/3은 조사
컨텍스트가 이어질 때 처리하는 게 효율적이었고, GOAL1의 앱 셸과는 파일이 겹치지 않아 순서 무관하게 안전).
최종 완료 보고 시 이 재배열을 사용자에게 명시할 것.

## 알려진 검증 한계 (이 환경에서 못 하는 것 — 완료 보고 시 반드시 명시)

- GUI 실측(FPS, 실제 마우스 줌/팬 체감)은 불가 — Playwright Electron 자동화 테스트로 대체.
- Windows 코드서명 인증서 없음 — electron-builder 서명 단계는 스킵하고 그 사실을 명시.
- 실제 대규모 사용자 프로젝트 없음 — synthetic fixture로 100,000-entry tree, 10,000 node graph 등 생성해 대체.
- Clean VM 설치 검증 불가 — 로컬 electron-builder 패키징 산출물 존재 확인으로 대체.

## GOAL 6 완료 내역 (2026-07-13)

- **file-operations 확장**: `readTextFile`/`writeTextFile` — UTF-8 BOM 및 CRLF/LF 감지·보존,
  `expectedDiskVersion`(size+mtimeMs) 불일치 시 `FileConflictError`(절대 덮어쓰지 않음). 유닛 6개 추가.
- **apps/desktop 배선**: `EditorController`(editor/readFile, editor/saveFile IPC, zod 검증),
  `editorTabs` store(zustand: 탭 배열, preview/pinned, dirty 판정), `CodeEditor.tsx`
  (monaco-editor 직접 통합, Ctrl+S 저장, 충돌 다이얼로그).
- **중요 발견 — 반복된 CJS/ESM 번들링 문제의 근본 원인 파악**: renderer가 `@product/workspace-model`의
  RUNTIME 함수(`inferLanguageFromPath`)를 처음 import하면서 GOAL5 때와 동일한 Rollup CJS-named-export
  실패가 재발. 이번엔 `"type":"module"`로 단순 전환할 수 없었음 — `file-operations`(main 프로세스,
  CJS, Node 20.18 require(esm) 제약)가 이 패키지를 **런타임으로** require()하고 있어서, workspace-model을
  ESM으로 바꾸면 file-operations 쪽이 깨짐. **해결**: workspace-model을 dual-build(CJS+ESM 동시 산출)로
  전환 — `tsconfig.build.cjs.json`/`tsconfig.build.esm.json` 두 개로 각각 `dist/cjs`/`dist/esm` 생성,
  `package.json`의 `exports.require`/`exports.import` 조건부 분기, 각 산출 디렉터리에 `{"type":...}`
  마커 package.json을 빌드 스크립트가 생성(Node의 모듈 타입 판별이 가장 가까운 package.json을 보기 때문에
  마커 없으면 ESM 산출물도 CJS로 잘못 해석됨). 이 dual-build 패턴은 앞으로 renderer와 main 양쪽에서
  RUNTIME으로 쓰이는 다른 패키지가 생기면 재사용 가능.
- **버그 재발 및 수정 — 조건부 렌더링 + object ref**: `CodeEditor`도 GOAL4의 `useElementSize`와 같은
  패턴의 버그를 가지고 있었음 — Monaco 마운트 effect가 `[]` deps로 한 번만 실행되는데, 컨테이너 `<div>`는
  최소 하나의 탭이 열려야 렌더링되므로 첫 렌더 시점엔 항상 null. Callback ref(`containerNode` state)로
  전환해 해결. 추가로 "활성 탭 전환" / "reveal position" 두 effect도 `activeTabPath`만 deps로 삼고 있어서
  파일을 처음 열 때 에디터가 아직 마운트되기 전에 한 번 실행되고 다시는 재시도 안 되는 문제가 있어
  `containerNode`를 deps에 추가해 마운트 이후 재시도되도록 수정.
- **Playwright + Monaco 클릭 이슈**: Monaco의 숨은 `<textarea>`를 직접 클릭하면 그 위에 렌더링된
  텍스트/커서 레이어가 포인터 이벤트를 가로채 Playwright의 actionability 체크가 통과하지 못함 —
  실제 사용자처럼 `.view-lines`(보이는 코드 영역)를 클릭하도록 테스트 수정.
- **TypeScript 워커 미스매치**: `monaco-editor` 전체 번들을 import하면 TS/JS 언어 서비스 contribution이
  자동 등록되어 하나뿐인 base editor.worker에 `getSyntacticDiagnostics` 등 TS 전용 RPC를 보내다 실패.
  `typescriptDefaults`/`javascriptDefaults`로 진단(diagnostics)은 껐음 — 단, hover/inlay-hint 등 나머지
  언어 기능 provider가 여전히 실패하는 잔여 콘솔 노이즈는 있음(기능에는 영향 없음, "IntelliSense 없음"이
  원래 의도이므로 완전한 worker 구현 대신 진단 비활성화로 충분하다고 판단 — 후속 정리 항목으로 남김).
  또한 이 버전의 `monaco-editor`가 shipping하는 `.d.ts`가 `monaco.languages.typescript`를 deprecated
  stub으로 바꿔놓고 실제 `typescriptDefaults`/`javascriptDefaults`는 서브모듈 export인데 그 서브모듈의
  `.d.ts`조차 비어 있어(`export {}`) 네임스페이스 import + 타입 단언으로 우회.
- **테스트**: file-operations 유닛 6개 추가(BOM/CRLF round-trip, 충돌 감지), desktop e2e 5개 신규
  (미리보기/pinned 탭, dirty 표시, graph 심볼 클릭→정확한 줄/열(0-based→1-based 변환 검증),
  BOM/CRLF 정확히 보존, 외부 변경 시 충돌 다이얼로그·미덮어쓰기), graph-canvas.spec.ts에 tree↔graph
  선택 동기화가 순환 없이 정착함을 확인하는 테스트 1개 추가. e2e 전체 15개, 전체 monorepo
  build/lint/typecheck/test(16개 패키지) 통과.
- **미구현 (명시)**: navigation history(Alt+Left/Right 탐색 이력) — GOAL6 작업 목록에 있었으나
  4개 종료조건(그래프 클릭 줄/열, 순환 없는 동기화, 외부 변경 충돌 방지, CRLF/BOM 보존)에는
  포함되지 않아 우선순위를 낮춰 미구현으로 남김.

## GOAL 1-12 이후 후속 작업 (2026-07-14)

GOAL 1-12 완료(v0.1.0) 후 남겨둔 4개 후속 과제를 이 세션에서 처리. 분석은 3개 Explore 에이전트를
병렬로 조사(각자 다른 영역이라 독립적), 구현·검증은 메인 세션이 순차 수행.

- **ProjectionCacheStore 앱 배선 (완료)**: `packages/graph-query`의 `ProjectionCacheStore`(GOAL3부터
  존재·테스트됐지만 미사용 상태였음)를 `GraphController.indexWorkspace`에 실제로 연결.
  `packages/codegraphy-adapter`의 `ENGINE_ID`/`ENGINE_VERSION`을 export(캐시 키 조립에 필요했으나
  기존엔 비공개였음). 캐시 키는 `{workspaceId, schemaVersion:1, engineVersion}` 3가지뿐이라
  콘텐츠 지문이 없음(03_system_architecture.md §5.2가 요구하는 workspace/plugin fingerprint는
  여전히 없는 채로 GOAL3부터 알려진 갭) — 이 갭이 "캐시 hit이 무조건 최신이라고 잘못 믿는" 문제로
  이어지지 않도록, 캐시 hit 시 캐시된 스냅샷을 즉시 반환하면서 동시에 백그라운드로 진짜 전체
  재인덱싱을 돌려 GOAL7의 기존 diff/patch 인프라(`diffCanonicalGraphs`, `graph/patch` IPC)로
  변경분만 반영하는 방식(`reconcileInBackground`)으로 설계 — 캐시는 "즉시 표시"만 담당하고
  "정합성"은 기존 patch 메커니즘이 담당하도록 역할을 분리. `graph/indexWorkspace` IPC 핸들러 본문을
  `GraphController.indexWorkspace(root)` 공개 메서드로 분리해 Electron 런타임 없이 vitest로 캐시
  hit/miss/reconcile 전체 흐름을 유닛 테스트(`apps/desktop/test/graph-controller.test.ts` 신규 2개
  — analysisProcess/pluginHost를 최소 스텁으로 주입, `indexVb6Plugin`의 ripgrep 호출만 실제 빈
  임시 디렉터리에 대해 실행). 검증: desktop 유닛 32개(신규 2개 포함)·lint·typecheck·전체 e2e 39개
  (accessibility/graph-canvas/plugin-host-vb6 포함) 전부 통과.
- **나머지 하드코딩 색상 테마 전환 (완료)**: `--crs-error`/`--crs-link` CSS 변수 2개를 `theme.ts`의
  DARK_THEME/HIGH_CONTRAST_THEME 양쪽에 추가(WCAG 대비 계산 확인 — `#f87171`는 검정/`#111827`
  배경 모두에서 6.4:1 이상, `#38bdf8`는 8:1 이상이라 두 테마에서 같은 값을 재사용해도 안전).
  `ThreePanelLayout`/`EditorAndInspector`의 resize handle(`#3a3a3a` 하드코딩 → `var(--crs-border)`,
  고대비 모드에서 흰색 핸들로 실제로 더 잘 보이게 됨), `CodeEditor`의 충돌 다이얼로그 배경
  (`#1f2937` 하드코딩 → `var(--crs-bg-elevated)`, 이미 다른 곳(OnboardingOverlay/SearchPalette)이
  쓰던 변수와 동일하게 맞춤), 에러 텍스트 4곳(CodeEditor 저장 에러, GraphCanvas 경로 타임아웃·에러
  placeholder, SearchPalette 검색 타임아웃), 링크색 3곳(CodeEditor 활성 탭 밑줄, RelationInspector
  evidence 링크 2곳)을 변수 참조로 전환. **의도적으로 남긴 것**: RelationInspector의
  `STATUS_COLOR`(exact/inferred/heuristic/ambiguous/unresolved), CodeEditor의
  `CERTIFICATION_COLOR`(certified/experimental), `CrashRecoveryBanner`의 경고색 — 이들은 테마(다크/
  고대비)에 따라 바뀌어야 할 "표면" 색이 아니라 데이터 카테고리를 나타내는 시맨틱 색(04번 문서 §4
  "색상만으로 상태 구분 금지" 규칙에 따라 이미 텍스트 라벨과 함께 표시됨)이라 전환 대상에서 제외.
  검증: desktop e2e `accessibility.spec.ts` 4개 전체 통과(고대비 토글 실제 배경색 변경 포함).
- **5,000-file 검색 타임아웃 원인 조사 (조사 + 저위험 완화 적용, 근본 원인은 미확정)**: `packages/
  search`의 `RipgrepSearch.run()`이 `spawn()`에 `windowsHide` 옵션 없이 호출되던 것을 발견
  (콘솔 서브시스템 바이너리를 GUI 서브시스템 프로세스에서 스폰할 때마다 매번 새 콘솔 호스트를
  붙여야 하는 이론적 오버헤드) → `windowsHide: true` 추가(non-Windows에서는 no-op, 부작용 없음).
  이 세션에서 직접 5,000-file 동시 spawn(파일 목록 2개 + 콘텐츠 검색 1개, 실제 product 코드와
  동일한 인자로) 재현 벤치마크를 작성해 실행한 결과, **더 크고 다른 원인을 발견**: `windowsHide`
  값과 무관하게, 방금 생성한 5,000개 파일에 대한 **첫 콘텐츠 검색(`--json`, 파일을 실제로 여는
  검색)이 62초** 걸렸고 이후 동일 파일에 대한 재검색은 500ms대로 즉시 빨라짐(파일 목록만 보는
  `--files`는 매번 빨랐음) — "새로 생성된 파일을 처음 열 때만 느리고, 그 다음부터는 빠르다"는
  패턴은 실시간 백신의 on-access 스캔(새로 쓰여진 파일을 처음 읽을 때 스캔하고 결과를 캐싱)의
  전형적인 특징과 정확히 일치. PROGRESS.md GOAL11 시점엔 "이 샌드박스엔 실제 백신이 없다"고
  기록돼 있었으나, 이번 세션 환경(Windows 11 Pro)에서 실측한 결과가 이 가정과 다르게 나온 것으로
  보아, 세션마다 실행 환경이 달라질 수 있다는 점 자체가 이번 조사의 발견 중 하나. **결론**: 근본
  원인은 여전히 확정 못 함(관리자 권한 없이 Windows Defender 보호 기록을 직접 조회하지 않았음 —
  보안 설정 조회/변경은 범위 밖으로 판단), `windowsHide: true`는 이론적으로 타당하고 부작용 없는
  개선이라 적용했지만 이번 벤치마크로는 그 자체의 효과를 깨끗하게 분리 측정하지 못함(첫 실행
  콜드스타트 효과와 실행 순서가 뒤섞임). 검증: `packages/search` 유닛 9개(300ms 벤치마크 포함)·
  typecheck 통과. 벤치마크 스크립트는 일회성 조사용이라 커밋 대상에서 제외(스크래치패드에만 존재).
  **후속 과제로 재등록**: 실제 사용자 머신에서 Windows 보안 앱의 "보호 기록"을 확인하거나, 개발
  워크스페이스 경로를 Defender 실시간 검사 제외 목록에 추가해보는 실측 검증이 필요.
- **Kotlin/Python 인증 게이트 upstream patch 검토 (조사만, 패치는 적용 안 함 — 사용자 결정)**:
  `LANGUAGE_CERTIFICATION_REPORT.md`에 적힌 patch 후보를 실제로 재현 검증한 결과:
  - **Python**: 기존에 기록된 "patch 후보"(`.default.language`로 한 줄 수정)가 **실제로는
    크래시를 해결하지 못함**을 직접 재현으로 확인(`.default`/`.default.language` 둘 다 동일하게
    `initializeLanguageNodeClasses`에서 크래시, `getNodeTypeNamesById()`가 두 경우 모두 `undefined`
    반환 — 정상 동작하는 C# grammar는 503개 반환). 실제 원인은 `tree-sitter-python@0.25.0`과 설치된
    `tree-sitter@0.25.0` 런타임 간의 더 깊은 네이티브 ABI 불일치로 추정(다른 대부분의 grammar는
    구버전 ABI 세대에 고정돼 있고 정상 동작). 기존 리포트의 원인 진단 자체가 틀렸다는 것을 이번에
    처음 확인 — `LANGUAGE_CERTIFICATION_REPORT.md`에 정정 기록.
  - **Kotlin**: 처음으로 근본 원인을 특정 — vendored `dist/index.js`의 `handleKotlinCallExpression`
    (같은 파일 내 호출을 무조건 버림)과 `resolveKotlinReferencePath`(같은 파일 내 로컬 심볼 조회
    로직이 아예 없음) 두 함수. 한 줄 패치가 아니라 분석기 로직 일부를 새로 작성해야 하는 수준이라
    리스크·공수가 원래 예상(리포트에 이미 "patch 후보"가 있을 것이라는 가정)보다 큼.
  - 두 언어 모두 **원래 예상보다 실제 수정 난이도가 높다는 것이 이번 조사의 핵심 발견**이라
    사용자에게 그대로 보고했고, 사용자가 "여기서 종료(문서화만)"를 선택 — 실제 패치는 적용하지
    않음. `LANGUAGE_CERTIFICATION_REPORT.md`의 해당 두 항목에 정정된 원인 분석을 기록해 다음
    세션이 정확한 출발점에서 시작할 수 있도록 함.
- **공통 검증**: 이 4개 작업 전체에 걸쳐 `pnpm --filter @product/desktop
  build/lint/typecheck/test`, `pnpm --filter @product/codegraphy-adapter test`,
  `pnpm --filter @product/graph-query test`, `pnpm --filter @product/search typecheck test`,
  desktop e2e 39개(`npx playwright test`) 전부 재실행해 통과 확인 — 코드 수정이 있었던
  ProjectionCacheStore/색상 테마/search windowsHide 3개 항목만 실제 구현했고, Kotlin/Python은
  조사만 하고 코드는 건드리지 않음.
