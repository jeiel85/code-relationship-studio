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
