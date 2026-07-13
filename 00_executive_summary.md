# Executive Summary

## 1. 만들 제품

소스 프로젝트를 파일 트리와 관계 그래프로 탐색하고, 그래프에서 심볼을 선택하면 실제 소스 위치를
우측 에디터에 표시하는 독립 데스크톱 애플리케이션을 만든다.

기본 화면은 다음 세 영역이다.

- 좌측: 프로젝트 파일 트리와 심볼 아웃라인
- 중앙: 파일·클래스·함수·멤버·전역 변수·상수의 관계 그래프
- 우측: Monaco 기반 코드 에디터와 참조/호출자/피호출자 패널

## 2. CodeGraphy 활용 결론

CodeGraphy V4의 현재 코어는 VS Code에 의존하지 않는 headless 분석 엔진이다. 코어는 파일 탐색,
Tree-sitter 기반 언어 분석, 심볼과 관계 생성, LadybugDB 그래프 캐시, 플러그인 실행, 그래프 질의를
제공한다. 따라서 분석 기능을 처음부터 다시 만들 이유가 없다.

하지만 CodeGraphy의 VS Code 확장 UI를 독립 앱으로 직접 전환하는 것은 권장하지 않는다.

- VS Code Webview 및 Extension API 결합이 존재한다.
- 제품의 3패널 UX와 파일 편집 수명주기가 다르다.
- upstream 공개 표면이 계속 변경될 수 있다.
- 제품 그래프 모델을 upstream 모델과 동일하게 만들면 향후 교체가 어렵다.

## 3. 최종 저장소 전략

### 저장소 A — 평가용 포크

`jeiel85/codegraphy-evaluation`

- upstream을 가능한 한 변경 없이 추적한다.
- 제품 기능을 개발하지 않는다.
- Windows 빌드, 네이티브 의존성, 언어 정확도, 성능만 검증한다.
- `main`은 upstream `main`을 미러링한다.
- 실험은 `evaluation/*` 브랜치에서 한다.

### 저장소 B — 독립 제품

`jeiel85/code-relationship-studio`

- 독립 Electron 애플리케이션
- `@codegraphy-dev/core@1.7.2` 정확 버전 고정
- `codegraphy-adapter`만 upstream 타입과 함수를 안다.
- 제품 내부는 자체 `CanonicalGraph` 계약을 사용한다.
- CodeGraphy가 교체되더라도 UI와 제품 도메인은 유지한다.

## 4. 권장 기술 스택

| 영역 | 선택 |
|---|---|
| Desktop shell | Electron |
| UI | React + TypeScript + Vite |
| State | Zustand 또는 명시적 feature store |
| Editor | Monaco Editor |
| Graph first renderer | `react-force-graph-2d` 호환 계층 |
| Future large graph renderer | Sigma.js/WebGL 검토 |
| Analysis | `@codegraphy-dev/core` |
| Graph storage | upstream LadybugDB cache + 제품 projection cache |
| File watcher | Chokidar |
| Text search | bundled ripgrep |
| Validation | Zod |
| Unit/integration | Vitest |
| UI E2E | Playwright Electron |
| Packaging | electron-builder 또는 Electron Forge |
| Monorepo | pnpm workspaces + Turbo |

Electron을 선택하는 이유는 CodeGraphy Core가 Node.js 20 이상과 네이티브 Node 모듈을 사용하기 때문이다.
Tauri에서 Node 분석 프로세스를 별도로 운영하면 배포 구조가 이중화되어 초기 복잡도가 증가한다.

## 5. 제품 범위

이 제품은 VS Code 전체를 다시 만드는 IDE가 아니다.

**포함한다**

- 프로젝트 열기
- 파일 탐색
- 심볼 및 관계 인덱싱
- 관계 그래프 탐색
- 코드 미리보기와 제한된 편집
- 파일 저장, 변경 감지, 충돌 방지
- 그래프 검색, 필터, 깊이 탐색
- 영향 범위와 호출 경로 탐색
- 로컬 캐시와 프로젝트 설정
- 선택적 LSP 연동

**초기 범위에서 제외한다**

- 디버거
- 빌드 시스템 통합
- 터미널 에뮬레이터
- 확장 마켓플레이스
- 원격 협업
- 클라우드 동기화
- 임의 npm 플러그인의 무경고 자동 실행

## 6. 언어 지원 정책

CodeGraphy Core가 인식하는 언어와 제품이 품질을 보증하는 언어를 구분한다.

- Baseline recognized: upstream core가 제공하는 전체 언어
- Certified Tier 1: C#, TypeScript/JavaScript, Kotlin, Python
- Certified Tier 2: Dart, Java, Rust, Go
- Experimental: C/C++, Swift, Ruby, PHP, Lua, Scala, Objective-C, Pascal, Haskell
- Future custom plugin: VB6

Tier 1 언어는 실제 사용자 프로젝트와 고정 fixture를 이용해 호출·참조·상속 정확도를 검증한다.

## 7. 가장 중요한 성공 조건

1. 그래프의 각 관계가 실제 소스 위치와 분석 근거를 제시한다.
2. 분석이 불확실한 관계를 확정 관계처럼 표시하지 않는다.
3. 대규모 프로젝트에서도 전체 그래프를 무조건 렌더링하지 않는다.
4. 한 파일 변경 후 전체 프로젝트를 재분석하지 않는다.
5. CodeGraphy 업데이트가 제품 전체를 깨뜨리지 않는다.
6. 소스 코드가 사용자의 PC 밖으로 전송되지 않는다.
