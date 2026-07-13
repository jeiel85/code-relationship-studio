# Code Relationship Studio - 보안 설계 감사 보고서 (Security Design Audit Report)

본 보고서는 **Code Relationship Studio**의 아키텍처 및 설계 문서를 바탕으로, 보안 위협 모델링(Threat Modeling) 및 잠재적인 설계 결함(Design Flaws)을 식별하고 이에 대한 완화 대책을 제안합니다.

---

## 1. 개요 및 보안 경계 (Security Boundaries)

본 프로젝트는 **"로컬 전용 코드 관계 탐색 및 에디터"**로 설계되었으며, 기본 보안 모델은 인터넷 연결 차단 및 로컬 샌드박스 활성화를 핵심으로 합니다. 그러나 데스크톱 애플리케이션의 특성상 로컬 리소스(파일 시스템, 프로세스 실행 등)에 접근해야 하므로 다음과 같은 물리적/논리적 보안 경계가 존재하며, 이 경계면에서 위협이 발생할 수 있습니다.

### 주요 보안 경계선
1. **Renderer Process ↔ Main Process**: IPC를 통한 통신 경계.
2. **Main Process ↔ File System**: 사용자의 파일 시스템 및 프로젝트 작업 공간(Workspace) 경계.
3. **Main Process ↔ External Utility/Child Process** (Analysis, Plugin Host, LSP, Ripgrep): 외부 바이너리 및 격리 프로세스 통신 경계.

---

## 2. 식별된 설계 결함 및 보안 위협 분석

### [위협 1] 플러그인 호스트(Plugin Host)의 샌드박싱 한계 및 권한 선언 우회
*   **관련 설계**: [08_plugin_and_extension_model.md](file:///d:/Project/code_relationship_studio/08_plugin_and_extension_model.md)
*   **취약점 및 결함**: 
    설계 문서에서는 플러그인의 권한을 JSON 선언 형태로 관리(`"network": false`, `"exec": false` 등)하고 투명성을 제공한다고 명시되어 있습니다. 그러나 Node.js 환경에서 단순한 child_process나 worker로 플러그인을 로드할 경우, **런타임 상에서 네트워크 접근이나 시스템 명령 실행을 강제적으로 차단할 방법이 없습니다.** 플러그인은 일반적인 npm 패키지처럼 동작하므로 악성 플러그인이 선언된 권한을 무시하고 소스 코드를 탈취하거나 백도어를 실행할 수 있습니다.
*   **영향도**: **상 (High)** - 악성 플러그인 유입 시 시스템 제어권 상실 또는 소스 코드 외부 유출 가능.
*   **완화 대책**:
    1.  **초기 단계 제한**: 초기 버전에서는 3rd-party 플러그인 로드를 완벽히 차단하고, 내장(Built-in) 플러그인만 실행하도록 하드코딩합니다.
    2.  **프로세스 수준의 샌드박싱**: 향후 플러그인 허용 시, 단순 Node.js 프로세스가 아닌 OS 레벨의 샌드박스 또는 JS 가상 머신(예: `isolated-vm`)을 사용하여 파일 시스템 및 네트워크 접근을 물리적으로 제한해야 합니다.
    3.  **명시적 동의**: 플러그인 로드 전 사용자에게 위험 경고를 명확히 고지하고 수동 서명을 요구합니다.

### [위협 2] 심볼릭 링크(Symlink) 탐색을 통한 작업 공간(Workspace) 경계 탈출
*   **관련 설계**: [07_editor_and_file_operations.md](file:///d:/Project/code_relationship_studio/07_editor_and_file_operations.md)
*   **취약점 및 결함**:
    사용자가 신뢰할 수 없는 오픈소스 프로젝트를 다운로드하여 열었을 때, 프로젝트 폴더 내부에 시스템의 민감한 경로(예: `C:\Users\username\.ssh\id_rsa` 또는 `/etc/passwd`)로 연결된 심볼릭 링크가 포함되어 있을 수 있습니다.
    파일 디스커버리(File Discovery) 및 인덱서가 이 링크를 타고 들어가 파일 내용을 읽고 파싱한다면, 민감 정보가 그래프 데이터베이스 또는 프로젝션 캐시에 저장되거나 UI에 노출될 수 있습니다.
*   **영향도**: **중-상 (Medium-High)** - 민감 정보 노출 및 비정상적 파일 읽기/쓰기 유발.
*   **완화 대책**:
    1.  **실제 경로(Canonical Path) 검증**: 모든 파일 탐색 및 읽기/쓰기 작업 수행 시, `fs.realpathSync`를 통해 심볼릭 링크가 최종 도달하는 절대 경로를 구한 뒤, 해당 경로가 현재 오픈된 `Workspace Root` 하위에 존재하는지 엄격히 검증해야 합니다.
    2.  **기본 비활성화**: 작업 공간 외부를 가리키는 심볼릭 링크는 인덱싱 및 에디터 로드 대상에서 제외하고 로그 및 경고를 출력합니다.

### [위협 3] IPC 채널 매개변수 조작 및 경로 탐색(Path Traversal) 공격
*   **관련 설계**: [03_system_architecture.md](file:///d:/Project/code_relationship_studio/03_system_architecture.md) & [schemas/ipc-contracts.md](file:///d:/Project/code_relationship_studio/schemas/ipc-contracts.md)
*   **취약점 및 결함**:
    Renderer가 `file/read` 혹은 `file/write` IPC 요청을 보낼 때, 상대 경로(`relativePath`) 값에 `../` 등 경로 탐색(Path Traversal) 문자가 포함되어 있다면, Main 프로세스가 이를 그대로 검증 없이 결합하여 처리할 때 작업 공간 외부의 파일을 조작할 수 있게 됩니다.
    또한, Monaco Model URI인 `code-rel://<workspace-id>/<repo-relative-path>` 스키마를 파싱하는 과정에서 경로 유효성 검사가 누락되면 취약점이 발생합니다.
*   **영향도**: **상 (High)** - 시스템 임의 파일 읽기/쓰기 권한 획득 가능.
*   **완화 대책**:
    1.  **Zod 스키마 유효성 검사**: IPC Preload 및 Main 수신부에서 Zod 스키마를 사용해 `relativePath`가 `../`를 포함하지 않고 정상적인 파일 이름 규칙을 따르는지 검증합니다.
    2.  **경로 결합 후 재검증**: `path.resolve(workspaceRoot, relativePath)`를 실행한 결과 경로가 `workspaceRoot`로 시작하는지 체크하고, 만약 벗어난다면 예외를 발생시켜 작업을 즉시 차단합니다.

### [위협 4] 외부 도구(Ripgrep, LSP) 실행 시 인수 주입(Argument Injection)
*   **관련 설계**: [03_system_architecture.md](file:///d:/Project/code_relationship_studio/03_system_architecture.md)
*   **취약점 및 결함**:
    검색을 위해 Ripgrep을 호출하거나 언어 서비스를 위해 LSP 백엔드를 구동할 때, 검색 쿼리나 파일 경로를 Shell 명령 문자열로 조합하여 실행하면 명령 주입(Command Injection)이나 인수 주입(Argument Injection, 예: `--exec` 플래그 주입) 공격이 가능합니다.
*   **영향도**: **상 (High)** - 임의 코드 실행(RCE)으로 이어질 수 있음.
*   **완화 대책**:
    1.  **Shell 실행 금지**: `child_process.exec` 대신 `child_process.spawn`을 사용하며, `shell: true` 옵션을 절대 활성화하지 않습니다. 모든 인수는 반드시 문자열 배열로 개별 전달해야 합니다.
    2.  **더블 대시(--) 사용**: Ripgrep이나 외부 도구 호출 시 검색 키워드 인자 앞에 `--`를 추가하여, 입력 문자열이 옵션/플래그로 해석되는 것을 원천 차단합니다.

### [위협 5] Renderer 프로세스의 XSS 및 RCE 체인 (Monaco Editor & UI)
*   **관련 설계**: [09_security_privacy_and_licensing.md](file:///d:/Project/code_relationship_studio/09_security_privacy_and_licensing.md)
*   **취약점 및 결함**:
    설계 상으로 Node Integration 비활성화 및 Context Isolation 활성증을 설정하여 1차 방어선이 구축되어 있습니다. 그러나 Monaco Editor에서 마크다운 렌더링, 툴팁 표시, 혹은 코드 가시화 그래프 UI에서 외부 파일 콘텐츠를 정제(Sanitize)하지 않고 화면에 직접 렌더링할 경우 크로스 사이트 스크립팅(XSS) 취약점이 발생할 수 있습니다.
    Renderer에서 XSS가 발생하면 공격자는 노출된 Preload API(예: `window.electronAPI`)를 악용하여 파일 저장 요청을 조작하거나 대량의 IPC 통신을 발생시킬 수 있습니다.
*   **영향도**: **중 (Medium)** - 샌드박스로 인해 RCE로 직접 연결되는 것은 방지되나 정보 유출 및 스푸핑 가능.
*   **완화 대책**:
    1.  **Strict HTML Sanitization**: Monaco Editor 또는 그래프 노드 툴팁에 사용자가 제어하는 HTML/마크다운이 들어갈 경우, 반드시 `DOMPurify` 같은 검증된 라이브러리를 거쳐 화이트리스트 태그만 렌더링되도록 합니다.
    2.  **최소 권한 Preload**: Preload 스크립트에서 Main 프로세스의 강력한 기능 전체를 노출하지 않고, 극히 한정된 형태의 함수형 API만 노출시킵니다. (예: `saveFile(content)` 대신 미리 정의된 스키마 형식만 매개변수로 전달받도록 설계)

### [위협 6] 업스트림 의존성 및 서드파티 라이브러리 공급망(Supply Chain) 위험
*   **관련 설계**: [02_upstream_fork_strategy.md](file:///d:/Project/code_relationship_studio/02_upstream_fork_strategy.md)
*   **취약점 및 결함**:
    이 프로젝트는 `@codegraphy-dev/core` 분석 엔진에 크게 의존합니다. 분석 엔진 내부적으로 C++ 네이티브 모듈(예: tree-sitter)이나 수많은 서드파티 패키지가 사용됩니다. 이 중 취약한 버전이 존재하거나 해킹된 버전이 포함되면 빌드 시점 혹은 런타임에 전파될 수 있습니다.
*   **영향도**: **중-상 (Medium-High)** - 애플리케이션 전체의 무결성 훼손.
*   **완화 대책**:
    1.  **의존성 잠금 및 스캔**: `pnpm-lock.yaml`을 고정하고 CI/CD 파이프라인에 `npm audit`, `Snyk`, 혹은 `GitHub Dependabot`을 추가하여 배포 시점에 자동으로 취약점 분석을 수행합니다.
    2.  **네이티브 바이너리 검증**: 패키징 시 서명되지 않았거나 해시가 불일치하는 네이티브 모듈의 로드를 차단합니다.

---

## 3. 체크리스트 및 권고 사항 요약

| 보안 영역 | 설계 검토 결과 | 권장 액션 아이템 | 우선순위 |
| :--- | :--- | :--- | :---: |
| **임의 코드 실행 (RCE)** | 플러그인 호스트 실행 모델 불투명 | 초기 배포 시 외부 플러그인 실행 완전 차단 | **P0 (필수)** |
| **경로 이탈 (Path Traversal)** | 파일 시스템 API 경로 검증 설계 필요 | `fs.realpath` 기반의 Workspace 바운더리 체크 로직 구현 | **P0 (필수)** |
| **명령 주입 (Command Injection)** | Ripgrep, LSP 외부 실행 인자 검증 부족 | `spawn` 사용 강제 및 `--` 플래그 주입 차단 | **P1 (높음)** |
| **정보 노출 (Information Leak)** | 심볼릭 링크 추적 위협 | 외부 지향 심볼릭 링크 인덱싱 및 로드 제외 | **P1 (높음)** |
| **UI 보안 (XSS)** | Monaco Editor 및 그래프 데이터 렌더링 검증 필요 | 마크다운/툴팁 출력에 `DOMPurify` 도입 | **P2 (보통)** |

---

## 4. 결론

**Code Relationship Studio**는 기본적으로 네트워크 통신을 배제한 로컬 전용 앱이므로 웹 기반 보안 취약점의 위험도는 매우 낮습니다. 그러나 **"신뢰할 수 없는 로컬 소스 코드 프로젝트를 탐색한다"**는 핵심 시나리오상, 악의적인 코드 프로젝트 내에 숨겨진 경로 탈출 심볼릭 링크나 공격성 파일 콘텐츠가 앱 내 파이프라인을 자극할 위험이 존재합니다. 

따라서 본 보고서에서 제안한 **절대 경로 바운더리 검증(Boundary Validation)**과 **외부 프로세스 인수 검증(Argument Injection Prevention)**을 구현 초기에 완벽히 반영해야 안전하게 독립 제품군으로 릴리즈할 수 있을 것입니다.
