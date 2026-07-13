# ADR-004: Local-Only by Default

## Status

Accepted

## Decision

로그인, 광고, 분석 SDK, cloud sync, source upload를 포함하지 않는다.
기본 실행에서 네트워크 요청을 하지 않는다.

## Consequences

- 민감한 회사/개인 코드에 적합하다.
- 원격 협업과 클라우드 기능은 별도 제품 결정이 필요하다.
- 업데이트 기능도 사용자가 통제할 수 있어야 한다.
