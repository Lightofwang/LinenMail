#!/usr/bin/env node
/**
 * Scans unified release-assets directory for multi-platform LinenMail installers,
 * computes SHA-256 digests and byte sizes, combines with RELEASE_NOTES.md,
 * and writes a single unified latest.json manifest for the cross-platform auto-updater.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = {
    dir: 'release-assets',
    out: '',
    version: '',
    repo: process.env.GITHUB_REPOSITORY || 'Lightofwang/LinenMail',
    notesFile: 'RELEASE_NOTES.md',
    strict: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dir' && argv[i + 1]) {
      args.dir = argv[++i];
    } else if (token === '--out' && argv[i + 1]) {
      args.out = argv[++i];
    } else if (token === '--version' && argv[i + 1]) {
      args.version = argv[++i];
    } else if (token === '--repo' && argv[i + 1]) {
      args.repo = argv[++i];
    } else if (token === '--notes-file' && argv[i + 1]) {
      args.notesFile = argv[++i];
    } else if (token === '--strict') {
      args.strict = true;
    }
  }
  return args;
}

function resolveVersion(explicitVersion) {
  if (explicitVersion && explicitVersion.trim()) {
    return explicitVersion.trim().replace(/^v/i, '');
  }
  if (process.env.APP_VERSION && process.env.APP_VERSION.trim()) {
    return process.env.APP_VERSION.trim().replace(/^v/i, '');
  }
  const tauriConfPath = path.join(process.cwd(), 'src-tauri', 'tauri.conf.json');
  const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
  return String(tauriConf.version || '1.0.0').replace(/^v/i, '');
}

function collectFilesRecursive(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.allocUnsafe(64 * 1024);
  try {
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

const args = parseArgs(process.argv.slice(2));
const version = resolveVersion(args.version);
const assetsDir = path.resolve(process.cwd(), args.dir);
const outPath = args.out
  ? path.resolve(process.cwd(), args.out)
  : path.join(assetsDir, 'latest.json');
const notesPath = path.resolve(process.cwd(), args.notesFile);

if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`[generate-latest-json] Invalid semver version: "${version}"`);
  process.exit(1);
}

const allFiles = collectFilesRecursive(assetsDir);
const byBaseName = new Map();
for (const fp of allFiles) {
  byBaseName.set(path.basename(fp), fp);
}

const CHANNEL_SPECS = [
  {
    key: 'windows-nsis',
    exact: `LinenMail_${version}_x64-setup.exe`,
    fallbackRe: /_x64-setup\.exe$/i,
    required: true,
  },
  {
    key: 'windows-portable',
    exact: `LinenMail_${version}_x64-portable.exe`,
    fallbackRe: /_x64-portable\.exe$/i,
    required: true,
  },
  {
    key: 'macos-universal',
    exact: `LinenMail_${version}_universal.dmg`,
    fallbackRe: /_universal\.dmg$/i,
    required: false,
  },
  {
    key: 'android-arm64',
    exact: `LinenMail_${version}_android-arm64.apk`,
    fallbackRe: /_android-arm64\.apk$/i,
    required: true,
  },
];

const platforms = {};
const missingRequired = [];
const missingOptional = [];

for (const spec of CHANNEL_SPECS) {
  let matchedPath = byBaseName.get(spec.exact) || null;
  if (!matchedPath) {
    for (const [name, fp] of byBaseName.entries()) {
      if (spec.fallbackRe.test(name)) {
        matchedPath = fp;
        break;
      }
    }
  }

  if (!matchedPath) {
    if (spec.required) {
      missingRequired.push(`${spec.key} (${spec.exact})`);
    } else {
      missingOptional.push(`${spec.key} (${spec.exact})`);
    }
    continue;
  }

  const fileName = path.basename(matchedPath);
  const stat = fs.statSync(matchedPath);
  const sha256 = sha256File(matchedPath);
  platforms[spec.key] = {
    url: `https://github.com/${args.repo}/releases/download/v${version}/${fileName}`,
    sha256,
    size: stat.size,
    file_name: fileName,
  };
}

if (Object.keys(platforms).length === 0) {
  console.error(`[generate-latest-json] No platform release artifacts found in ${assetsDir}`);
  process.exit(1);
}

if (args.strict && missingRequired.length > 0) {
  console.error(`[generate-latest-json] Missing required platform artifacts: ${missingRequired.join(', ')}`);
  process.exit(1);
}

const notes = fs.existsSync(notesPath)
  ? fs.readFileSync(notesPath, 'utf8').trim()
  : `素笺 LinenMail v${version}`;

const manifest = {
  version,
  pub_date: new Date().toISOString(),
  notes,
  release_url: `https://github.com/${args.repo}/releases/tag/v${version}`,
  platforms,
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

console.log(`[generate-latest-json] Generated ${outPath} for v${version}:`);
for (const [channel, meta] of Object.entries(platforms)) {
  console.log(`  - ${channel}: ${meta.file_name} (${meta.size} bytes, sha256=${meta.sha256.slice(0, 16)}...)`);
}
if (missingRequired.length > 0) {
  console.warn(`[generate-latest-json] Warning: omitted required channels: ${missingRequired.join(', ')}`);
}
if (missingOptional.length > 0) {
  console.log(`[generate-latest-json] Info: optional channels not included: ${missingOptional.join(', ')}`);
}
