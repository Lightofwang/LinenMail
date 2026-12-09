#!/usr/bin/env node
/**
 * Generates accurate, version-scoped release notes for LinenMail CI releases
 * and unified `latest.json` auto-updater manifests.
 *
 * Strategy:
 * 1. Hand-written override (highest priority):
 *    Reads `RELEASE_NOTES.md` (or `--notes-file`) ONLY when it explicitly declares
 *    the exact target release version via `<!-- version: x.y.z -->` or a Markdown
 *    version heading (`## vX.Y.Z` / `## 素笺 LinenMail vX.Y.Z`).
 * 2. Automatic Git tag-range changelog (default fallback):
 *    Finds the highest SemVer `v*` tag strictly smaller than the target version
 *    (or the latest `v*` tag on `workflow_dispatch`), filters CI/guard noise,
 *    groups commits by Conventional Commits categories, appends standard package
 *    installation instructions, and attaches a GitHub compare link.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/i;

const NOISE_PATTERNS = [
  /^docs\(guard\):/i,
  /^chore\(release\):/i,
  /^Merge\s/i,
];

const PACKAGE_NOTES_FOOTER = [
  '### 📦 安装包说明',
  '- **Windows**：提供 `NSIS` 安装版（`*-setup.exe`）与免安装绿色便携版（`*-portable.exe` / `*-portable.zip`）。',
  '- **macOS**：提供 Apple Silicon 与 Intel 通用版（`*_universal.dmg`），首次打开请参考镜像内的「首次打开说明.txt」。',
  '- **Android**：提供 ARM64 安装包（`*_android-arm64.apk`）。',
].join('\n');

function parseArgs(argv) {
  const args = {
    version: '',
    tag: '',
    notesFile: 'RELEASE_NOTES.md',
    out: 'build-release-notes.md',
    repo: process.env.GITHUB_REPOSITORY || 'Lightofwang/LinenMail',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--version' && argv[i + 1]) {
      args.version = argv[++i];
    } else if (token === '--tag' && argv[i + 1]) {
      args.tag = argv[++i];
    } else if (token === '--notes-file' && argv[i + 1]) {
      args.notesFile = argv[++i];
    } else if (token === '--out' && argv[i + 1]) {
      args.out = argv[++i];
    } else if (token === '--repo' && argv[i + 1]) {
      args.repo = argv[++i];
    }
  }
  return args;
}

function parseSemver(input) {
  const trimmed = String(input || '').trim();
  const match = SEMVER_RE.exec(trimmed);
  if (!match) return null;
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = Number.parseInt(match[3], 10);
  const prerelease = match[4] ? match[4].split('.') : [];
  return {
    major,
    minor,
    patch,
    prerelease,
    normalized: `${major}.${minor}.${patch}${match[4] ? `-${match[4]}` : ''}`,
  };
}

function compareSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;

  const aPre = a.prerelease;
  const bPre = b.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i += 1) {
    if (i >= aPre.length) return -1;
    if (i >= bPre.length) return 1;

    const aPart = aPre[i];
    const bPart = bPre[i];
    if (aPart === bPart) continue;

    const aNum = /^\d+$/.test(aPart);
    const bNum = /^\d+$/.test(bPart);
    if (aNum && bNum) {
      const diff = Number.parseInt(aPart, 10) - Number.parseInt(bPart, 10);
      if (diff !== 0) return diff;
    } else if (aNum && !bNum) {
      return -1;
    } else if (!aNum && bNum) {
      return 1;
    } else {
      const cmp = aPart.localeCompare(bPart);
      if (cmp !== 0) return cmp;
    }
  }
  return 0;
}

function resolveVersionAndTag(args) {
  const envRef = process.env.GITHUB_REF || '';
  const envRefName = process.env.GITHUB_REF_NAME || '';
  const envTag = envRef.startsWith('refs/tags/')
    ? envRef.slice('refs/tags/'.length)
    : /^v\d+\.\d+\.\d+/i.test(envRefName)
    ? envRefName
    : '';

  let rawVersion = '';
  if (args.version.trim()) {
    rawVersion = args.version.trim();
  } else if (args.tag.trim()) {
    rawVersion = args.tag.trim();
  } else if (process.env.APP_VERSION && process.env.APP_VERSION.trim()) {
    rawVersion = process.env.APP_VERSION.trim();
  } else if (envTag) {
    rawVersion = envTag;
  } else {
    try {
      const tauriConfPath = path.join(process.cwd(), 'src-tauri', 'tauri.conf.json');
      const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
      rawVersion = String(tauriConf.version || '1.0.0');
    } catch {
      rawVersion = '1.0.0';
    }
  }

  const parsed = parseSemver(rawVersion);
  const version = parsed ? parsed.normalized : rawVersion.replace(/^v/i, '').trim() || '1.0.0';
  const explicitOrEnvTag = args.tag.trim() || envTag;
  const targetTag = explicitOrEnvTag || `v${version}`;
  const isTagEvent = Boolean(args.tag.trim() || envRef.startsWith('refs/tags/v'));

  return {
    version,
    semver: parsed || parseSemver('1.0.0'),
    targetTag,
    isTagEvent,
  };
}

/**
 * Extracts explicitly declared release version from a hand-written notes file.
 * Supports:
 * - HTML comment marker: `<!-- version: 1.0.10 -->` (preferred if present)
 * - Markdown heading: `## v1.0.10` or `## 素笺 LinenMail v1.0.10`
 */
function extractDeclaredNotesVersion(markdown) {
  const commentMatch = /<!--\s*version\s*:\s*(v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\s*-->/i.exec(
    markdown
  );
  if (commentMatch) {
    return parseSemver(commentMatch[1]);
  }

  const headingMatch =
    /^#{1,3}\s+(?:(?:素笺\s*)?LinenMail\s+)?(v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(?![0-9A-Za-z.-])/im.exec(
      markdown
    );
  if (headingMatch) {
    return parseSemver(headingMatch[1]);
  }

  return null;
}

function cleanHandWrittenNotes(markdown) {
  return markdown
    .replace(/^\uFEFF/, '')
    .replace(/<!--\s*version\s*:[^>]*-->\s*\r?\n?/gi, '')
    .replace(/^<!--[\s\S]*?-->\s*\r?\n?/gm, '')
    .trim();
}

function runGit(gitArgs) {
  try {
    return execFileSync('git', gitArgs, {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    return null;
  }
}

function gitRefExists(ref) {
  if (!ref) return false;
  return runGit(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]) !== null;
}

function listSemverTags() {
  const raw = runGit(['tag', '--list', 'v*']);
  if (!raw) return [];
  const tags = [];
  for (const line of raw.split(/\r?\n/)) {
    const tag = line.trim();
    if (!tag) continue;
    const semver = parseSemver(tag);
    if (!semver) continue;
    tags.push({ tag, semver });
  }
  tags.sort((a, b) => compareSemver(a.semver, b.semver));
  return tags;
}

function readGitCommits(rangeArgs) {
  const raw = runGit(['log', ...rangeArgs, '--no-merges', '--pretty=format:%H%x1f%h%x1f%s']);
  if (!raw) return [];
  const commits = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\x1f');
    if (parts.length < 3) continue;
    const hash = parts[0].trim();
    const shortHash = parts[1].trim();
    const subject = parts.slice(2).join('\x1f').trim();
    if (!subject) continue;
    commits.push({ hash, shortHash, subject });
  }
  return commits;
}

function isNoiseCommit(subject) {
  return NOISE_PATTERNS.some((re) => re.test(subject));
}

function formatCommitItem(commit) {
  const convMatch = /^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/.exec(commit.subject);
  if (!convMatch) {
    return {
      group: 'maintenance',
      line: `- ${commit.subject} (${commit.shortHash})`,
    };
  }

  const type = convMatch[1].toLowerCase();
  const scope = convMatch[2] ? convMatch[2].trim() : '';
  const desc = convMatch[4].trim();
  const prefix = scope ? `**${scope}**：` : '';
  const line = `- ${prefix}${desc} (${commit.shortHash})`;

  if (type === 'feat') {
    return { group: 'feat', line };
  }
  if (type === 'fix') {
    return { group: 'fix', line };
  }
  if (type === 'refactor' || type === 'perf' || type === 'style') {
    return { group: 'polish', line };
  }
  return { group: 'maintenance', line };
}

function generateFromGitHistory({ version, semver, targetTag, isTagEvent, repo }) {
  const hasTargetTagRef = isTagEvent && gitRefExists(targetTag);
  const currRef = hasTargetTagRef ? targetTag : 'HEAD';
  const allTags = listSemverTags();

  let prevTag = null;
  if (isTagEvent) {
    // Strictly smaller than target SemVer
    for (let i = allTags.length - 1; i >= 0; i -= 1) {
      if (compareSemver(allTags[i].semver, semver) < 0) {
        prevTag = allTags[i].tag;
        break;
      }
    }
  } else if (allTags.length > 0) {
    // workflow_dispatch / preview mode: compare from latest v* tag to HEAD
    prevTag = allTags[allTags.length - 1].tag;
  }

  let rawCommits = prevTag
    ? readGitCommits([`${prevTag}..${currRef}`])
    : readGitCommits([currRef, '-n', '20']);

  // If preview mode runs directly on the latest tag commit (0 commits since latest tag),
  // step back to the previous tag so generated notes stay informative.
  if (!isTagEvent && rawCommits.length === 0 && allTags.length >= 2) {
    prevTag = allTags[allTags.length - 2].tag;
    rawCommits = readGitCommits([`${prevTag}..${currRef}`]);
  }

  const filteredCommits = rawCommits.filter((c) => !isNoiseCommit(c.subject));
  const effectiveCommits =
    filteredCommits.length > 0 ? filteredCommits : rawCommits.slice(0, 10);

  const buckets = {
    feat: [],
    fix: [],
    polish: [],
    maintenance: [],
  };

  for (const commit of effectiveCommits) {
    const item = formatCommitItem(commit);
    buckets[item.group].push(item.line);
  }

  const sections = [`## 素笺 LinenMail v${version}`];

  const sectionDefs = [
    { key: 'feat', title: '### ✨ 新增功能' },
    { key: 'fix', title: '### 🐛 问题修复' },
    { key: 'polish', title: '### 🎨 体验优化与重构' },
    { key: 'maintenance', title: '### 📝 文档与工程维护' },
  ];

  let hasAnySection = false;
  for (const def of sectionDefs) {
    if (buckets[def.key].length > 0) {
      hasAnySection = true;
      sections.push(`${def.title}\n${buckets[def.key].join('\n')}`);
    }
  }

  if (!hasAnySection) {
    sections.push('### 📝 更新说明\n- 常规构建与稳定性维护。');
  }

  sections.push(PACKAGE_NOTES_FOOTER);

  if (prevTag) {
    const compareTarget = isTagEvent ? targetTag : 'HEAD';
    sections.push(
      `完整变更对比：https://github.com/${repo}/compare/${prevTag}...${compareTarget}`
    );
  }

  return {
    content: sections.join('\n\n'),
    prevTag,
    currRef,
    rawCount: rawCommits.length,
    effectiveCount: effectiveCommits.length,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const resolved = resolveVersionAndTag(args);
  const notesPath = path.resolve(process.cwd(), args.notesFile);
  const outPath = path.resolve(process.cwd(), args.out);

  let finalNotes = '';
  let sourceMode = 'git-auto';

  if (fs.existsSync(notesPath)) {
    const rawFile = fs.readFileSync(notesPath, 'utf8');
    const declared = extractDeclaredNotesVersion(rawFile);
    if (declared && compareSemver(declared, resolved.semver) === 0) {
      const cleaned = cleanHandWrittenNotes(rawFile);
      if (cleaned) {
        finalNotes = cleaned;
        sourceMode = `manual (${args.notesFile})`;
      }
    }
  }

  if (!finalNotes) {
    const generated = generateFromGitHistory({
      ...resolved,
      repo: args.repo,
    });
    finalNotes = generated.content;
    console.log(
      `[generate-release-notes] Mode: git-auto (v${resolved.version}, range=${
        generated.prevTag ? `${generated.prevTag}..${generated.currRef}` : `${generated.currRef} (last 20)`
      }, commits=${generated.effectiveCount}/${generated.rawCount})`
    );
  } else {
    console.log(
      `[generate-release-notes] Mode: ${sourceMode} matched v${resolved.version}`
    );
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${finalNotes.trim()}\n`, 'utf8');
  console.log(`[generate-release-notes] Wrote release notes -> ${outPath}`);
}

main();
