# Upstream Sync Checklist

- [ ] Fetch upstream and record commit SHA
- [ ] Review root/package core version changes
- [ ] Diff `packages/core/src/index.ts`
- [ ] Diff plugin API contracts
- [ ] Install with frozen lockfile
- [ ] Build/lint/typecheck/test upstream
- [ ] Run adapter contract suite
- [ ] Run Tier 1 ground truth fixtures
- [ ] Compare node/edge snapshots
- [ ] Run cold/warm performance benchmark
- [ ] Package Windows Electron build
- [ ] Run clean VM smoke test
- [ ] Review license/dependency changes
- [ ] Write compatibility decision
