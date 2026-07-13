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
