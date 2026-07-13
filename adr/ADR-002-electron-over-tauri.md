# ADR-002: Electron for the Initial Desktop Runtime

## Status

Accepted

## Context

CodeGraphy Core는 Node.js 20 이상과 네이티브 Node 모듈을 사용한다.

## Decision

초기 데스크톱 런타임은 Electron으로 한다. 분석은 renderer가 아닌 utility/child process에서 실행한다.

## Consequences

- Node core 통합과 네이티브 패키징이 단순해진다.
- 메모리 사용량과 Electron 보안 하드닝 부담이 생긴다.
- renderer process는 sandbox와 context isolation을 유지한다.
