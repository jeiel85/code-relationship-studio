# Repository Bootstrap

## 1. 평가용 포크

GitHub UI에서 `joesobo/CodeGraphyV4`를 포크한 뒤 저장소 이름을 `codegraphy-evaluation`로 지정한다.

```bash
git clone git@github.com:jeiel85/codegraphy-evaluation.git
cd codegraphy-evaluation
git remote add upstream https://github.com/joesobo/CodeGraphyV4.git
git fetch upstream
git branch --set-upstream-to=upstream/main main
```

동기화:

```bash
git fetch upstream
git switch main
git merge --ff-only upstream/main
git push origin main
```

평가 브랜치:

```bash
git switch -c evaluation/windows
corepack enable
pnpm install --frozen-lockfile
pnpm run build
pnpm run lint
pnpm run typecheck
pnpm run test
```

## 2. 제품 저장소

```bash
mkdir code-relationship-studio
cd code-relationship-studio
git init
corepack enable
pnpm init
```

추천 root:

```json
{
  "private": true,
  "packageManager": "pnpm@10.32.0",
  "workspaces": ["apps/*", "packages/*"],
  "scripts": {
    "build": "turbo run build",
    "test": "turbo run test",
    "lint": "turbo run lint",
    "typecheck": "turbo run typecheck"
  }
}
```

## 3. 초기 package 생성

```text
apps/desktop
packages/analysis-contract
packages/codegraphy-adapter
packages/graph-domain
packages/workspace-model
packages/file-operations
packages/editor-bridge
packages/graph-renderer
packages/settings
packages/diagnostics
packages/test-fixtures
```

## 4. CodeGraphy 의존성

`packages/codegraphy-adapter/package.json`에만 추가한다.

```json
{
  "name": "@product/codegraphy-adapter",
  "private": true,
  "dependencies": {
    "@codegraphy-dev/core": "1.7.2",
    "zod": "<exact-version>"
  }
}
```

실제 plugin-api 호환 버전은 upstream lockfile과 package metadata를 평가 브랜치에서 확인한 후 exact pin한다.

## 5. Native Module Spike

GOAL 0에서 별도 최소 앱으로 확인한다.

```text
electron-core-spike/
  main.ts
  analysis-child.ts
  fixture/
```

검증 항목:

- dev 실행
- packaged 실행
- `@ladybugdb/core` 로드
- tree-sitter language load
- index 수행
- app 종료 후 child 정리
- Windows Defender 환경

## 6. 초기 CI

```text
build
lint
typecheck
unit
adapter-contract
fixture-index
electron-packaged-smoke
license-report
```

Windows native lane을 Linux CI로 대체하지 않는다.
