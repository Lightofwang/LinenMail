#!/usr/bin/env node
/**
 * Syncs LinenMail version across Tauri & NPM manifests from the GitHub tag (e.g. v1.0.2 -> 1.0.2).
 * When not running on a v* tag, preserves the existing version from src-tauri/tauri.conf.json.
 * Exports APP_VERSION into $GITHUB_ENV when running in GitHub Actions.
 */
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const tauriConfPath = path.join(rootDir, 'src-tauri', 'tauri.conf.json');
const cargoTomlPath = path.join(rootDir, 'src-tauri', 'Cargo.toml');
const coreCargoTomlPath = path.join(rootDir, 'crates', 'linenmail-core', 'Cargo.toml');
const ohosCargoTomlPath = path.join(rootDir, 'crates', 'linenmail-ohos', 'Cargo.toml');
const packageJsonPath = path.join(rootDir, 'package.json');

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function updateCargoPackageVersion(filePath, finalVersion, label) {
  const cargoToml = fs.readFileSync(filePath, 'utf8');
  const updatedCargo = cargoToml.replace(
    /(\[package\][\s\S]*?^version\s*=\s*")([^"]+)(")/m,
    `$1${finalVersion}$3`
  );
  if (updatedCargo === cargoToml && !cargoToml.includes(`version = "${finalVersion}"`)) {
    console.error(`[sync-version] Failed to locate [package] version in ${label}`);
    process.exit(1);
  }
  fs.writeFileSync(filePath, updatedCargo, 'utf8');
}

function resolveTagVersion() {
  const explicitArg = process.argv[2]?.trim();
  if (explicitArg) {
    return explicitArg.replace(/^v/i, '');
  }
  const ref = process.env.GITHUB_REF || '';
  const refName = process.env.GITHUB_REF_NAME || '';
  if (ref.startsWith('refs/tags/')) {
    const tag = ref.slice('refs/tags/'.length);
    if (/^v\d+\.\d+\.\d+/i.test(tag)) {
      return tag.replace(/^v/i, '');
    }
  } else if (/^v\d+\.\d+\.\d+/i.test(refName)) {
    return refName.replace(/^v/i, '');
  }
  return null;
}

const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
const tagVersion = resolveTagVersion();

let finalVersion = tauriConf.version || '1.0.0';

if (tagVersion) {
  if (!SEMVER_RE.test(tagVersion)) {
    console.error(`[sync-version] Invalid semver tag: "${tagVersion}"`);
    process.exit(1);
  }
  finalVersion = tagVersion;

  // 1. Update src-tauri/tauri.conf.json
  tauriConf.version = finalVersion;
  fs.writeFileSync(tauriConfPath, `${JSON.stringify(tauriConf, null, 2)}\n`, 'utf8');

  // 2. Update [package] version in src-tauri/Cargo.toml and shared crates/*/Cargo.toml
  updateCargoPackageVersion(cargoTomlPath, finalVersion, 'src-tauri/Cargo.toml');
  if (fs.existsSync(coreCargoTomlPath)) {
    updateCargoPackageVersion(coreCargoTomlPath, finalVersion, 'crates/linenmail-core/Cargo.toml');
  }
  if (fs.existsSync(ohosCargoTomlPath)) {
    updateCargoPackageVersion(ohosCargoTomlPath, finalVersion, 'crates/linenmail-ohos/Cargo.toml');
  }

  // 3. Update package.json
  const pkgJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
  pkgJson.version = finalVersion;
  fs.writeFileSync(packageJsonPath, `${JSON.stringify(pkgJson, null, 2)}\n`, 'utf8');

  console.log(`[sync-version] Synced release version -> ${finalVersion}`);
} else {
  console.log(`[sync-version] No v* tag detected; using current version ${finalVersion}`);
}

if (process.env.GITHUB_ENV) {
  fs.appendFileSync(process.env.GITHUB_ENV, `APP_VERSION=${finalVersion}\n`, 'utf8');
}
