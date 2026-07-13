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
