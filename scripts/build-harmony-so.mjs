#!/usr/bin/env node
/**
 * Build crates/linenmail-ohos via `ohrs build --release` and copy the resulting
 * liblinenmail_ohos.so binaries into harmony/entry/libs/<abi>/.
 *
 * Usage:
 *   node scripts/build-harmony-so.mjs [--debug]
 *
 * Prerequisites:
 *   - OHOS_NDK_HOME environment variable pointing to the HarmonyOS Native SDK
 *   - `ohrs` CLI installed (`cargo install ohrs`)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const ohosCrateDir = path.join(repoRoot, 'crates', 'linenmail-ohos');
const harmonyLibsRoot = path.join(repoRoot, 'harmony', 'entry', 'libs');

const isDebug = process.argv.includes('--debug');
const buildArgs = isDebug ? ['build'] : ['build', '--release'];

if (!process.env.OHOS_NDK_HOME) {
  console.error('[build-harmony-so] Missing OHOS_NDK_HOME environment variable.');
  console.error('Example: OHOS_NDK_HOME=/path/to/ohos-sdk/native node scripts/build-harmony-so.mjs');
  process.exit(1);
}

console.log(`[build-harmony-so] Running: ohrs ${buildArgs.join(' ')} in ${ohosCrateDir}`);
execFileSync('ohrs', buildArgs, {
  cwd: ohosCrateDir,
  stdio: 'inherit',
});

const distDir = path.join(ohosCrateDir, 'dist');
if (!fs.existsSync(distDir)) {
  console.error(`[build-harmony-so] Expected output directory not found: ${distDir}`);
  process.exit(1);
}

const abiDirs = fs
  .readdirSync(distDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

let copiedCount = 0;
for (const abi of abiDirs) {
  const srcSo = path.join(distDir, abi, 'liblinenmail_ohos.so');
  if (!fs.existsSync(srcSo)) {
    continue;
  }
  const destDir = path.join(harmonyLibsRoot, abi);
  fs.mkdirSync(destDir, { recursive: true });
  const destSo = path.join(destDir, 'liblinenmail_ohos.so');
  fs.copyFileSync(srcSo, destSo);
  const sizeMb = (fs.statSync(destSo).size / (1024 * 1024)).toFixed(2);
  console.log(`[build-harmony-so] Copied ${abi}/liblinenmail_ohos.so (${sizeMb} MB)`);
  copiedCount += 1;
}

if (copiedCount === 0) {
  console.error(`[build-harmony-so] No liblinenmail_ohos.so artifacts found under ${distDir}`);
  process.exit(1);
}

console.log(`[build-harmony-so] Done (${copiedCount} ABI target(s) updated).`);
