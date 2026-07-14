#!/usr/bin/env node
/**
 * 13_acceptance_criteria.md §H "배포": "release artifact hash를 생성한다."
 * 11_goal_implementation_plan.md GOAL 12 exit condition: "release artifact hash와 서명 공개"
 * -- this script implements the HASH-GENERATION half only. Signature publication requires a
 * real code-signing certificate, which this project does not have (see apps/desktop/
 * electron-builder.yml's own comments on CSC_LINK / CSC_KEY_PASSWORD not being configured in
 * this sandbox), so no signature is fabricated here.
 *
 * Hashes electron-builder's Windows output under apps/desktop/release/:
 *   - release/win-unpacked/*.exe        (the --dir output's main app executable)
 *   - release/*.exe                     (the NSIS installer, e.g.
 *                                        "Code Relationship Studio-0.1.0-x64.exe", per
 *                                        electron-builder.yml's win.artifactName template)
 * and writes apps/desktop/release/RELEASE_HASHES.txt in the conventional `sha256sum` CLI
 * format so the file can be verified with `sha256sum -c RELEASE_HASHES.txt`.
 *
 * Prerequisite: run the packaging step first --
 *   pnpm --filter @product/desktop run package:dir   (or package:win)
 * Run this script after that: `node scripts/generate-release-hash.js`.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const REPO_ROOT = path.join(__dirname, '..');
const RELEASE_DIR = path.join(REPO_ROOT, 'apps', 'desktop', 'release');
const WIN_UNPACKED_DIR = path.join(RELEASE_DIR, 'win-unpacked');
const OUT_FILE = path.join(RELEASE_DIR, 'RELEASE_HASHES.txt');

// release/ 하위, 최상위 레벨에서만 .exe를 찾는다 (하위 재귀 없음) -- 배포 아티팩트만 대상으로 하고
// resources/, locales/, *.dll, *.pak 등 win-unpacked/ 내부의 부속 파일은 제외한다.
function findTopLevelExeFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && path.extname(entry.name).toLowerCase() === '.exe')
    .map((entry) => path.join(dir, entry.name));
}

function sha256OfFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function main() {
  if (!fs.existsSync(RELEASE_DIR)) {
    console.error(
      '오류: apps/desktop/release/ 디렉터리가 존재하지 않습니다.\n' +
        '먼저 패키징 스크립트를 실행하세요:\n' +
        '  pnpm --filter @product/desktop run package:dir\n' +
        '또는\n' +
        '  pnpm --filter @product/desktop run package:win'
    );
    process.exit(1);
    return;
  }

  const artifactPaths = [
    ...findTopLevelExeFiles(WIN_UNPACKED_DIR),
    ...findTopLevelExeFiles(RELEASE_DIR),
  ];

  if (artifactPaths.length === 0) {
    console.error(
      '오류: apps/desktop/release/ 아래에서 해시할 .exe 아티팩트를 찾지 못했습니다 ' +
        '(release/win-unpacked/*.exe 또는 release/*.exe). 패키징이 정상적으로 완료되었는지 확인하세요:\n' +
        '  pnpm --filter @product/desktop run package:dir\n' +
        '또는\n' +
        '  pnpm --filter @product/desktop run package:win'
    );
    process.exit(1);
    return;
  }

  const lines = [];
  for (const artifactPath of artifactPaths) {
    const hash = await sha256OfFile(artifactPath);
    const relName = path.relative(RELEASE_DIR, artifactPath).split(path.sep).join('/');
    console.log(`${hash}  ${relName}`);
    lines.push(`${hash}  ${relName}\n`);
  }

  fs.writeFileSync(OUT_FILE, lines.join(''));

  console.log(`총 ${artifactPaths.length}개 아티팩트의 해시를 ${OUT_FILE}에 기록했습니다.`);
}

main();
