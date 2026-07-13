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
