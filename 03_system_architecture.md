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
