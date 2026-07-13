# Security, Privacy, and Licensing

## 1. 기본 보안 모델

프로젝트 소스는 민감 정보로 취급한다.

- 네트워크 전송 없음
- 원격 font/icon/script 로드 금지
- renderer에서 Node integration 비활성
- context isolation 활성
- sandbox 활성
- CSP 적용
- navigation과 new-window 차단
- custom protocol allowlist
- shell open은 명시적 URL/경로 검증
- IPC payload schema validation
- workspace root path boundary validation

Electron 설정 예:

```ts
new BrowserWindow({
  webPreferences: {
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    preload: preloadPath,
    webSecurity: true,
  }
});
```

## 2. 로컬 전용 정책

기본 설치에서 다음을 포함하지 않는다.

- analytics SDK
- crash upload SDK
- 광고 SDK
- login SDK
- remote config
- cloud sync
- source code AI API

업데이트 확인 기능을 넣을 경우 source code와 무관한 앱 버전 요청만 수행하며 설정에서 비활성화할 수 있게 한다.

## 3. Electron Supply Chain

- exact dependency versions
- lockfile
- npm lifecycle script 검토
- native module checksum
- SBOM 생성
- dependency license report
- vulnerability scan
- release artifact signing
- Windows code signing 권장
- reproducible build 가능 범위 기록

## 4. CodeGraphy 라이선스

검토한 upstream은 MIT License이며 다음을 허용한다.

- 사용
- 수정
- 병합
- 배포
- sublicense
- 판매

조건:

- 저작권 고지 유지
- MIT permission notice 유지

제품 배포물에 다음을 포함한다.

```text
ThirdPartyNotices.txt
licenses/CodeGraphyV4-MIT.txt
licenses/<other-dependency>.txt
```

CodeGraphy의 원본 저작권 고지를 삭제하거나 제품 전체를 원저작물처럼 표시하지 않는다.

## 5. 브랜드

MIT 라이선스는 이름과 로고에 대한 상표권 허가를 자동으로 의미하지 않는다. 따라서:

- 제품 이름에 `CodeGraphy`를 사용하지 않음
- CodeGraphy 로고 재사용하지 않음
- About 화면에 `Uses components from CodeGraphy V4` 식으로 사실 관계만 표시
- 최종 브랜드는 별도 상표 검색 후 확정

## 6. 플러그인 위험

npm plugin은 로컬 소스 읽기와 프로세스 실행이 가능할 수 있다. 초기에는 built-in 또는 명시적으로 신뢰된
plugin만 허용한다. plugin sandbox가 완성되기 전에는 “안전한 제3자 plugin 생태계”를 출시 범위에 넣지 않는다.

## 7. 파일 삭제

- 기본 삭제는 OS trash
- permanent delete는 별도 동작
- workspace 밖의 파일은 조작 금지
- symlink target이 workspace 밖이면 기본적으로 write/delete 금지
- recursive delete는 대상 수와 경로 표시 후 확인
