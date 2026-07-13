# Source References

## 검토 기준

- 검토일: 2026-07-12
- Repository: https://github.com/joesobo/CodeGraphyV4
- Observed upstream HEAD: https://github.com/joesobo/CodeGraphyV4/commit/eb3e51df492ba334d6ac20ddeea8315575b19c85
- VS Code Marketplace: https://marketplace.visualstudio.com/items?itemName=codegraphy.codegraphy

## 확인한 사실

### Headless core

`packages/core/README.md`는 core를 workspace indexing, Graph Cache, plugin management, Graph Query,
CLI를 담당하는 headless package로 설명한다.

- https://github.com/joesobo/CodeGraphyV4/blob/main/packages/core/README.md

### Core package

검토 당시 `@codegraphy-dev/core` package version은 `1.7.2`이며 Node.js 20 이상, Tree-sitter,
`@ladybugdb/core` 등을 사용한다.

- https://github.com/joesobo/CodeGraphyV4/blob/main/packages/core/package.json

### Public exports

core entry point는 workspace index, changed-file refresh, Graph Cache, graph nodes/edges, symbol query 관련
다수 함수를 export한다.

- https://github.com/joesobo/CodeGraphyV4/blob/main/packages/core/src/index.ts

### Plugin API

plugin API는 analysis node/symbol/relation, graph data, lifecycle, graph view event 및 plugin contract 타입을
제공한다.

- https://github.com/joesobo/CodeGraphyV4/blob/main/packages/plugin-api/src/index.ts

### Interactions

공식 interaction 문서는 node click/double-click, scroll zoom, pan, box selection, filters, depth, 2D/3D,
export 등을 설명한다.

- https://github.com/joesobo/CodeGraphyV4/blob/main/docs/INTERACTIONS.md

### License

upstream root license는 MIT이며 2026 Joe Soboleski 저작권 고지를 포함한다.

- https://github.com/joesobo/CodeGraphyV4/blob/main/LICENSE

## 주의

CodeGraphy 문서는 프로젝트가 work in progress이며 public surface가 evolving 상태라고 명시한다.
따라서 이 설계서는 exact version pin과 adapter isolation을 필수로 한다.

이 문서는 법률 자문이 아니다. 실제 배포 전 전체 dependency license scan과 제품명 상표 검토가 필요하다.
