#!/usr/bin/env node
/**
 * 09_security_privacy_and_licensing.md §3-4: generates the SBOM and the exact file layout the
 * release must ship —
 *   ThirdPartyNotices.txt
 *   licenses/CodeGraphyV4-MIT.txt
 *   licenses/<other-dependency>.txt
 * — from the REAL, currently-installed dependency tree (via `pnpm licenses list --json`), not
 * a hand-maintained list that silently drifts from what's actually installed. Run after any
 * dependency change: `node scripts/generate-legal-notices.js`.
 *
 * Scope: `apps/desktop`'s PRODUCTION dependency tree (`--prod`, i.e. what electron-builder
 * actually ships) drives ThirdPartyNotices.txt + licenses/ — devDependencies (eslint, vitest,
 * playwright, typescript, ...) never ship, so they're excluded from the shipped legal
 * notices. The full workspace tree (prod + dev) is captured separately in sbom.json for
 * supply-chain auditing, since an SBOM's purpose is a complete inventory, not just what ships.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const REPO_ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(REPO_ROOT, 'release-legal');
const LICENSES_DIR = path.join(OUT_DIR, 'licenses');

function run(cmd) {
  return execSync(cmd, { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 100 * 1024 * 1024 });
}

function sanitizeFileNamePart(value) {
  return value.replace(/[\\/:*?"<>|@]/g, '_');
}

const LICENSE_FILE_CANDIDATES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'License', 'license', 'LICENCE', 'LICENCE.md', 'LICENCE.txt'];

function findRealLicenseText(packagePaths) {
  for (const pkgPath of packagePaths) {
    for (const candidate of LICENSE_FILE_CANDIDATES) {
      const full = path.join(pkgPath, candidate);
      if (fs.existsSync(full)) return fs.readFileSync(full, 'utf8');
    }
  }
  return null;
}

// Public-domain SPDX license texts, used ONLY when a package ships no LICENSE file of its own
// on disk (most do; this is the fallback, not the common case).
const SPDX_TEMPLATES = {
  MIT: (holder) =>
    `MIT License\n\nCopyright (c) ${holder}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\n` +
    `of this software and associated documentation files (the "Software"), to deal\nin the Software without restriction, including without limitation the rights\n` +
    `to use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\n` +
    `furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\n` +
    `copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\n` +
    `IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\n` +
    `AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\n` +
    `OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n`,
  ISC: (holder) =>
    `ISC License\n\nCopyright (c) ${holder}\n\nPermission to use, copy, modify, and/or distribute this software for any\n` +
    `purpose with or without fee is hereby granted, provided that the above\ncopyright notice and this permission notice appear in all copies.\n\n` +
    `THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH\nREGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY\n` +
    `AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,\nINDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM\n` +
    `LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR\nOTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR\n` +
    `PERFORMANCE OF THIS SOFTWARE.\n`,
  'BSD-3-Clause': (holder) =>
    `BSD 3-Clause License\n\nCopyright (c) ${holder}\nAll rights reserved.\n\n` +
    `Redistribution and use in source and binary forms, with or without\nmodification, are permitted provided that the following conditions are met:\n\n` +
    `1. Redistributions of source code must retain the above copyright notice, this\n   list of conditions and the following disclaimer.\n\n` +
    `2. Redistributions in binary form must reproduce the above copyright notice,\n   this list of conditions and the following disclaimer in the documentation\n` +
    `   and/or other materials provided with the distribution.\n\n3. Neither the name of the copyright holder nor the names of its\n` +
    `   contributors may be used to endorse or promote products derived from\n   this software without specific prior written permission.\n\n` +
    `THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"\nAND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE\n` +
    `IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE\nARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE\n` +
    `LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR\nCONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF\n` +
    `SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS\nINTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN\n` +
    `CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)\nARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE\n` +
    `POSSIBILITY OF SUCH DAMAGE.\n`,
};

function licenseText(entry) {
  const real = findRealLicenseText(entry.paths);
  if (real) return { text: real, source: 'package' };
  const template = SPDX_TEMPLATES[entry.license];
  if (template) return { text: template(entry.author || `${entry.name} contributors`), source: 'spdx-template' };
  return { text: `(No LICENSE file shipped by this package, and no standard template available for "${entry.license}". Declared license: ${entry.license}.)\n`, source: 'unavailable' };
}

function flattenLicenseGroups(json) {
  const entries = [];
  for (const [license, packages] of Object.entries(json)) {
    for (const pkg of packages) entries.push({ ...pkg, license });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

function main() {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(LICENSES_DIR, { recursive: true });

  // Full workspace tree (prod + dev) -> SBOM, for supply-chain auditing (09 §3).
  const fullTree = JSON.parse(run('pnpm licenses list --json'));
  fs.writeFileSync(
    path.join(OUT_DIR, 'sbom.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        generator: 'pnpm licenses list --json (scripts/generate-legal-notices.js)',
        scope: 'full workspace (production + development dependencies)',
        packages: flattenLicenseGroups(fullTree).map((p) => ({ name: p.name, versions: p.versions, license: p.license, homepage: p.homepage })),
      },
      null,
      2
    ) + '\n'
  );

  // Production-only tree -> what actually ships -> ThirdPartyNotices.txt + licenses/. Whole
  // workspace, NOT `--filter @product/desktop` -- empirically confirmed that `--filter` scoping
  // does not expand a workspace:* dependency's OWN dependencies (e.g. `--filter @product/desktop
  // --prod` omits @codegraphy-dev/core entirely, even though @product/codegraphy-adapter -- one
  // of desktop's own dependencies -- depends on it and it genuinely ships in the packaged app).
  const prodTree = JSON.parse(run('pnpm licenses list --prod --json'));
  const prodEntries = flattenLicenseGroups(prodTree);

  const codegraphyEntry = prodEntries.find((p) => p.name === '@codegraphy-dev/core');
  const noticeLines = [];
  noticeLines.push('THIRD-PARTY NOTICES');
  noticeLines.push('');
  noticeLines.push('Code Relationship Studio uses components from CodeGraphy V4, licensed under the MIT');
  noticeLines.push('License. See licenses/CodeGraphyV4-MIT.txt for the full license text and copyright notice');
  noticeLines.push('(09_security_privacy_and_licensing.md §4-5: this notice may state only this fact and must');
  noticeLines.push("not use CodeGraphy's name/logo as this product's own branding, nor remove its copyright).");
  noticeLines.push('');
  noticeLines.push(`This product also uses the following ${prodEntries.length} open-source packages:`);
  noticeLines.push('');

  for (const entry of prodEntries) {
    const { source } = licenseText(entry);
    const fileName = `${sanitizeFileNamePart(entry.name)}-${sanitizeFileNamePart(entry.versions[0])}.txt`;
    fs.writeFileSync(path.join(LICENSES_DIR, fileName), licenseText(entry).text);
    noticeLines.push(`  - ${entry.name}@${entry.versions[0]} (${entry.license}) -- licenses/${fileName}${source === 'spdx-template' ? ' [standard template, package ships no LICENSE file]' : ''}`);
  }
  noticeLines.push('');

  if (codegraphyEntry) {
    const codegraphyLicense = licenseText(codegraphyEntry);
    fs.writeFileSync(path.join(LICENSES_DIR, 'CodeGraphyV4-MIT.txt'), codegraphyLicense.text);
    if (codegraphyLicense.source !== 'package') {
      console.warn(
        'WARNING: @codegraphy-dev/core shipped no LICENSE file on disk -- licenses/CodeGraphyV4-MIT.txt was written from a standard MIT template, ' +
          'not the actual upstream file. Verify this manually before release (09_security_privacy_and_licensing.md §4 requires the real notice).'
      );
    }
  } else {
    console.warn('WARNING: @codegraphy-dev/core was not found in the desktop app\'s production dependency tree -- licenses/CodeGraphyV4-MIT.txt was NOT generated.');
  }

  fs.writeFileSync(path.join(OUT_DIR, 'ThirdPartyNotices.txt'), noticeLines.join('\n') + '\n');

  console.log(`Wrote ${path.join(OUT_DIR, 'sbom.json')} (${flattenLicenseGroups(fullTree).length} packages, full workspace)`);
  console.log(`Wrote ${path.join(OUT_DIR, 'ThirdPartyNotices.txt')} + ${prodEntries.length} license files under ${LICENSES_DIR} (production-only, apps/desktop)`);
}

main();
