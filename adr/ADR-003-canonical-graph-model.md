# ADR-003: Maintain a Product-Owned Canonical Graph Model

## Status

Accepted

## Decision

CodeGraphy graph payload를 제품 자체 canonical node/edge/evidence 모델로 변환한다.

## Consequences

- renderer와 query가 upstream에 독립적이다.
- 다른 분석 엔진 추가가 가능하다.
- ID, range, relation kind mapping을 엄격하게 테스트해야 한다.
