# ADR-001: Use CodeGraphy Core Behind an Adapter

## Status

Accepted

## Decision

`@codegraphy-dev/core`를 분석 엔진으로 사용하되 제품 코드에 직접 노출하지 않는다.
`packages/codegraphy-adapter`가 유일한 integration boundary다.

## Consequences

- 분석 기능 개발 시간을 크게 줄인다.
- upstream API 변경을 한 패키지에 격리한다.
- canonical model mapping 비용이 추가된다.
- contract test가 필수다.
