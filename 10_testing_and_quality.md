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
