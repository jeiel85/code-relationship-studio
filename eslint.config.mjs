// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/node_modules/**', '**/release/**', '**/test-results/**', '**/playwright-report/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['apps/desktop/src/renderer/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // GOAL 11 (09_security_privacy_and_licensing.md §1-2 "네트워크 전송 없음" / "로컬 전용
    // 정책"; 13_acceptance_criteria.md G "기본 실행에서 네트워크 요청이 없다",
    // "텔레메트리, 광고, 로그인 기능이 없다"): a static, always-on gate so a future accidental
    // `fetch`/telemetry-SDK call doesn't slip in unnoticed — confirmed via grep (see
    // PROGRESS.md GOAL 11 notes) that no such call exists anywhere in source today; this rule
    // keeps that true going forward instead of relying on a one-time manual check. Scoped to
    // product source only (not test/e2e, where a test might legitimately mock `fetch`, and not
    // `scripts/`, which runs at build/release time on the developer's own machine, never
    // inside the shipped app).
    files: ['apps/*/src/**/*.{ts,tsx}', 'packages/*/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: '기본 실행에서 네트워크 요청 없음 정책(09_security_privacy_and_licensing.md §1). 앱 코드에서 네트워크 호출을 추가하지 않는다.' },
        { name: 'XMLHttpRequest', message: '기본 실행에서 네트워크 요청 없음 정책(09_security_privacy_and_licensing.md §1).' },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'node:http', message: '네트워크 요청 없음 정책 — 09_security_privacy_and_licensing.md §1' },
            { name: 'http', message: '네트워크 요청 없음 정책 — 09_security_privacy_and_licensing.md §1' },
            { name: 'node:https', message: '네트워크 요청 없음 정책 — 09_security_privacy_and_licensing.md §1' },
            { name: 'https', message: '네트워크 요청 없음 정책 — 09_security_privacy_and_licensing.md §1' },
            { name: 'axios', message: '네트워크 요청 없음 정책 — 09_security_privacy_and_licensing.md §1' },
            { name: 'node-fetch', message: '네트워크 요청 없음 정책 — 09_security_privacy_and_licensing.md §1' },
            {
              name: 'electron',
              importNames: ['net'],
              message: "Electron의 net 모듈은 네트워크 요청용 — 네트워크 요청 없음 정책(09_security_privacy_and_licensing.md §1)에 위배됨. 업데이트 체크처럼 §1 예외(버전 확인만, 설정에서 비활성화 가능)에 해당하는 기능이면 이 규칙을 지역적으로만 disable하고 그 이유를 남긴다.",
            },
          ],
        },
      ],
    },
  }
);
