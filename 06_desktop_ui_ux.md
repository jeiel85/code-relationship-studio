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
