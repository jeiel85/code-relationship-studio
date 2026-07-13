# Editor and File Operations

## 1. 에디터 역할

Monaco Editor를 사용하지만 VS Code 전체 워크벤치를 복제하지 않는다.

초기 필수:

- syntax highlighting
- line numbers
- minimap optional
- find/replace
- undo/redo
- multi-tab
- preview tab
- dirty state
- save/save all
- source range reveal
- read-only historical view
- basic diagnostics display

후속:

- LSP hover
- go to definition
- completion
- semantic tokens
- rename symbol

## 2. Monaco Model URI

```text
code-rel://<workspace-id>/<repo-relative-path>
```

실제 절대경로를 renderer에 필요 이상 노출하지 않는다. Main process가 workspace id와 상대경로를 검증해
실제 경로로 변환한다.

## 3. 안전한 읽기

- 허용된 workspace root 내부만 읽기
- symlink traversal 검사
- 최대 기본 파일 크기 5MB
- binary detection
- encoding 감지 실패 시 read-only hex 안내
- newline style 유지
- BOM 유지
- 원본 encoding을 확실히 보존할 수 없으면 저장 전 경고

## 4. 저장 계약

```ts
interface WriteFileRequest {
  workspaceId: string;
  relativePath: string;
  expectedDiskVersion: {
    size: number;
    mtimeNs: string;
    hash?: string;
  };
  content: string;
  encoding: 'utf8' | 'utf8-bom';
  newline: 'lf' | 'crlf';
}
```

저장 결과:

```ts
type WriteFileResult =
  | { status: 'saved'; newVersion: FileVersion }
  | { status: 'conflict'; diskVersion: FileVersion; diskContent?: string }
  | { status: 'permissionDenied' }
  | { status: 'outsideWorkspace' }
  | { status: 'failed'; errorCode: string };
```

## 5. 외부 변경 충돌

dirty buffer에서 disk version이 바뀌면 자동 reload 또는 overwrite하지 않는다.

사용자 선택:

- Compare
- Reload from disk
- Keep editor version and overwrite
- Save as new file

Compare는 3-way merge가 아니라 초기에는 editor vs disk 2-way diff를 제공한다.

## 6. 파일 조작

- 새 파일/폴더
- rename
- trash 이동 우선
- permanent delete는 별도 확인
- undo 가능한 작업 journal
- case-only rename은 Windows에서 임시 이름을 거쳐 처리
- Git 상태가 dirty인 파일 삭제 시 경고
- 그래프 context menu와 파일 트리가 동일 command bus 사용

## 7. LSP 아키텍처

```text
Renderer Monaco
   ↕ protocol messages
Main LSP Gateway
   ↕ stdio
Language Server Process
```

언어 서버는 자동 다운로드하지 않는다.

- 시스템에 설치된 server 탐지
- 사용자가 실행 경로 지정
- project별 enable
- trust warning
- crash restart 제한
- LSP 결과와 CodeGraphy 관계를 구분하여 표시

LSP는 editor intelligence를 강화하지만 canonical graph의 유일한 source가 아니다.

## 8. Unsaved Buffer Analysis

초기 버전은 disk 저장 후 그래프 갱신을 기본으로 한다. 후속 기능으로 unsaved buffer 분석을 지원한다.

지원 시 요구사항:

- overlay filesystem
- disk cache 오염 금지
- buffer snapshot id
- 저장 시 overlay 폐기
- 분석 결과에 `transient: true`
- 앱 재시작 후 복원하지 않음
