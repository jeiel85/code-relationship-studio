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
