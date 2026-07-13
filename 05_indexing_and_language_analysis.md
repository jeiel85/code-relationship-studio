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
