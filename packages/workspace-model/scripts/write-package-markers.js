// Node's module-type detection for a plain `.js` file walks up to the nearest package.json's
// "type" field. Our dual CJS/ESM build has no per-format package.json inside dist/cjs or
// dist/esm, so both would inherit whatever "type" this package's root package.json declares
// (or its default, commonjs) — silently misinterpreting the ESM build's `export` syntax as
// CommonJS. These tiny marker files disambiguate each output directory. They live outside
// dist/ in source control isn't right either (dist/ is gitignored, rebuilt every install), so
// this script regenerates them as part of `build`.
const fs = require('node:fs');
const path = require('node:path');

const distDir = path.join(__dirname, '..', 'dist');

fs.writeFileSync(path.join(distDir, 'cjs', 'package.json'), JSON.stringify({ type: 'commonjs' }, null, 2));
fs.writeFileSync(path.join(distDir, 'esm', 'package.json'), JSON.stringify({ type: 'module' }, null, 2));
