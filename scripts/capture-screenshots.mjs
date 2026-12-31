#!/usr/bin/env node
/**
 * Reproducible real-UI screenshot capture script for LinenMail README.
 *
 * Usage:
 *   node scripts/capture-screenshots.mjs
 *
 * Behavior:
 * 1. Spawns a temporary `vite` dev server on 127.0.0.1:4173 (DEV mode only).
 * 2. Detects Playwright (local or global) or a system Chrome/Edge headless binary.
 * 3. Captures 7 sanitized real-UI screenshots into `docs/screenshots/`.
 * 4. If no headless browser is installed in the current environment, prints
 *    manual screenshot instructions and exits cleanly without failing builds.
 */

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'docs', 'screenshots');
const PORT = Number(process.env.SCREENSHOT_PORT || 4173);
const EXTERNAL_BASE_URL = (process.env.SCREENSHOT_BASE_URL || '').trim().replace(/\/+$/, '');
const BASE_URL = EXTERNAL_BASE_URL || `http://127.0.0.1:${PORT}`;

const SHOT_SPECS = [
  {
    name: 'desktop-inbox.png',
    path: '/?demoView=inbox',
    width: 1280,
    height: 800,
    deviceScaleFactor: 2,
    isMobile: false,
    waitSelector: 'main',
    description: '三栏桌面主界面（收件箱列表 + 暖纸张阅读栏 + 侧边栏 + AI 助手菜单）',
  },
  {
    name: 'desktop-compose-ai.png',
    path: '/?demoView=compose',
    width: 1280,
    height: 800,
    deviceScaleFactor: 2,
    isMobile: false,
    waitSelector: '[contenteditable="true"]',
    description: '写信编辑（富文本排版、轻量 Markdown 签名与 AI 一键美化）',
  },
  {
    name: 'desktop-toast-styles.png',
    path: '/?demoView=toast-showcase',
    width: 1280,
    height: 800,
    deviceScaleFactor: 2,
    isMobile: false,
    waitSelector: '[data-testid="demo-toast-showcase"]',
    description: 'Windows 右下角 4 款新邮件弹窗样式',
  },
  {
    name: 'desktop-settings.png',
    path: '/?demoView=settings&section=filters-section',
    width: 1280,
    height: 800,
    deviceScaleFactor: 2,
    isMobile: false,
    waitSelector: '#filters-section',
    description: '系统设置工作台（5 项精简导航、过滤与拦截分栏、AI 与偏好同步）',
  },
  {
    name: 'mobile-inbox.png',
    path: '/?demoView=inbox&demoPlatform=mobile',
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    isMobile: true,
    waitSelector: 'main',
    description: '移动端 / Android 收件箱列表（单行极简顶栏 + 悬浮写信按钮 + 底部导航）',
  },
  {
    name: 'mobile-detail.png',
    path: '/?demoView=inbox&mobileDetail=1&demoPlatform=mobile',
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    isMobile: true,
    waitSelector: 'article',
    description: '移动端 / Android 邮件阅读页（暖纸张正文 + 简洁邮件头 + 底部快捷回复）',
  },
  {
    name: 'mobile-compose.png',
    path: '/?demoView=compose&demoPlatform=mobile',
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    isMobile: true,
    waitSelector: '[contenteditable="true"]',
    description: '移动端 / Android 撰写新邮件（富文本排版、Markdown 签名与 AI 润色）',
  },
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(url, { timeoutMs = 25000, getFatalError } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const fatalError = getFatalError?.();
    if (fatalError) {
      throw fatalError;
    }
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Server still booting
    }
    await sleep(300);
  }
  const fatalError = getFatalError?.();
  if (fatalError) {
    throw fatalError;
  }
  throw new Error(`Vite dev server did not become ready at ${url} within ${timeoutMs}ms`);
}

function tryLoadPlaywright() {
  const req = createRequire(import.meta.url);
  const candidates = [
    'playwright',
    'playwright-core',
    '/usr/local/share/bun-global/node_modules/playwright',
    '/usr/local/share/bun-global/node_modules/playwright-core',
    '/usr/local/lib/node_modules/playwright',
  ];
  for (const mod of candidates) {
    try {
      const loaded = req(mod);
      if (loaded && loaded.chromium) {
        return { playwright: loaded, source: mod };
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function findSystemChromeBinary() {
  const candidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        ]
      : process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ]
      : [
          '/usr/bin/google-chrome',
          '/usr/bin/google-chrome-stable',
          '/usr/bin/chromium',
          '/usr/bin/chromium-browser',
          '/snap/bin/chromium',
        ];

  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  return null;
}

function printManualGuide() {
  console.log('\n[capture-screenshots] 未检测到 Playwright 或系统 Chrome/Edge 无头浏览器，已跳过自动截屏。');
  console.log('如需在本机手动生成脱敏截图，请执行以下两步：\n');
  console.log('  1. 启动本地开发预览服务器：npm run dev');
  console.log('  2. 在浏览器开发者工具中按以下视口访问并保存 PNG 至 docs/screenshots/：\n');
  for (const shot of SHOT_SPECS) {
    console.log(
      `     - docs/screenshots/${shot.name} (${shot.width}x${shot.height}): http://localhost:3000${shot.path}`
    );
  }
  console.log('');
}

async function captureWithPlaywright(playwright) {
  const browser = await playwright.chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
  });

  try {
    for (const shot of SHOT_SPECS) {
      const context = await browser.newContext({
        viewport: { width: shot.width, height: shot.height },
        deviceScaleFactor: shot.deviceScaleFactor,
        isMobile: shot.isMobile,
        hasTouch: shot.isMobile,
        locale: 'zh-CN',
      });
      const page = await context.newPage();
      const targetUrl = `${BASE_URL}${shot.path}`;

      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      try {
        await page.waitForSelector(shot.waitSelector, { timeout: 12000 });
      } catch {
        // Continue even if selector differs slightly
      }
      try {
        await page.waitForLoadState('networkidle', { timeout: 6000 });
      } catch {
        // External avatars or fonts may be blocked in restricted networks
      }
      await page.evaluate(async () => {
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
      });
      await sleep(750);

      const outPath = path.join(OUT_DIR, shot.name);
      await page.screenshot({ path: outPath, type: 'png', fullPage: false });
      const sizeKb = (fs.statSync(outPath).size / 1024).toFixed(1);
      console.log(`  ✓ ${shot.name} (${shot.width}x${shot.height}, ${sizeKb} KB) — ${shot.description}`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

async function captureWithSystemChrome(chromeBin) {
  for (const shot of SHOT_SPECS) {
    const outPath = path.join(OUT_DIR, shot.name);
    const targetUrl = `${BASE_URL}${shot.path}`;
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      `--window-size=${shot.width},${shot.height}`,
      `--force-device-scale-factor=${shot.deviceScaleFactor}`,
      '--virtual-time-budget=5000',
      `--screenshot=${outPath}`,
      targetUrl,
    ];
    execFileSync(chromeBin, args, { stdio: 'ignore', timeout: 30000 });
    const sizeKb = (fs.statSync(outPath).size / 1024).toFixed(1);
    console.log(`  ✓ ${shot.name} (${shot.width}x${shot.height}, ${sizeKb} KB) — ${shot.description}`);
  }
}

async function main() {
  const pw = tryLoadPlaywright();
  const systemChrome = pw ? null : findSystemChromeBinary();

  if (!pw && !systemChrome) {
    printManualGuide();
    return;
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });

  let viteProc = null;
  let viteStderr = '';
  let viteSpawnError = null;
  let viteEarlyExitCode = null;

  if (EXTERNAL_BASE_URL) {
    console.log(`[capture-screenshots] 使用已有开发服务器 (${BASE_URL})...`);
  } else {
    console.log(`[capture-screenshots] 启动临时 Vite 开发服务器 (${BASE_URL})...`);
    const viteJsEntry = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
    const hasLocalViteJs = fs.existsSync(viteJsEntry);
    const viteCmd = hasLocalViteJs ? process.execPath : 'npx';
    const viteArgs = hasLocalViteJs
      ? [viteJsEntry, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock']
      : ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'];

    viteProc = spawn(viteCmd, viteArgs, {
      cwd: ROOT_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: !hasLocalViteJs && process.platform === 'win32',
      env: { ...process.env, BROWSER: 'none' },
    });

    viteProc.on('error', (err) => {
      viteSpawnError = err;
    });
    viteProc.on('exit', (code) => {
      if (code !== null && code !== 0) {
        viteEarlyExitCode = code;
      }
    });
    viteProc.stderr?.on('data', (chunk) => {
      viteStderr += chunk.toString();
    });
  }

  try {
    await waitForServer(BASE_URL, {
      getFatalError: () => {
        if (viteSpawnError) {
          return new Error(`启动 Vite 失败: ${viteSpawnError.message}`);
        }
        if (viteEarlyExitCode !== null) {
          return new Error(`Vite 开发服务器提前退出 (exit code ${viteEarlyExitCode})`);
        }
        return null;
      },
    });
    console.log(
      pw
        ? `[capture-screenshots] 使用 Playwright (${pw.source}) 截取 ${SHOT_SPECS.length} 张真实界面图...`
        : `[capture-screenshots] 使用系统浏览器 (${systemChrome}) 截取 ${SHOT_SPECS.length} 张真实界面图...`
    );

    if (pw) {
      await captureWithPlaywright(pw.playwright);
    } else if (systemChrome) {
      await captureWithSystemChrome(systemChrome);
    }

    console.log(`\n[capture-screenshots] 全部截图已输出至 ${path.relative(ROOT_DIR, OUT_DIR)}/`);
  } catch (err) {
    console.error('[capture-screenshots] 截屏过程出错:', err instanceof Error ? err.message : err);
    if (viteStderr.trim()) {
      console.error('[vite stderr]', viteStderr.trim());
    }
    process.exitCode = 1;
  } finally {
    if (viteProc && !viteProc.killed) {
      viteProc.kill('SIGTERM');
      await sleep(300);
      if (!viteProc.killed) {
        viteProc.kill('SIGKILL');
      }
    }
  }
}

void main();
