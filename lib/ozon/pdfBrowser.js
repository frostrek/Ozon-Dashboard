import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Fix for Windows / Bun when running in sandbox: use workspace temp directory
const projectTemp = path.join(process.cwd(), '.temp');
if (!existsSync(projectTemp)) {
  try {
    const { mkdirSync } = await import('node:fs');
    mkdirSync(projectTemp, { recursive: true });
  } catch {}
}
process.env.TEMP = projectTemp;
process.env.TMP = projectTemp;

function systemChromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ].filter(Boolean);
  return candidates.find((file) => existsSync(file)) || '';
}

let sharedBrowserPromise = null;
let idleCloseTimer = null;
let activePages = 0;

function scheduleIdleClose(browser) {
  if (idleCloseTimer) clearTimeout(idleCloseTimer);
  idleCloseTimer = setTimeout(() => {
    if (activePages > 0) return;
    sharedBrowserPromise = null;
    browser.close().catch(() => {});
  }, 60_000);
}

async function sweepStaleProfiles() {
  try {
    const { readdirSync, statSync, rmSync } = await import('node:fs');
    const cutoff = Date.now() - 30 * 60 * 1000;
    for (const entry of readdirSync(projectTemp)) {
      if (!entry.startsWith('chrome-profile-')) continue;
      const full = path.join(projectTemp, entry);
      try {
        if (statSync(full).mtimeMs < cutoff) {
          rmSync(full, { recursive: true, force: true });
        }
      } catch {}
    }
  } catch {}
}

async function createBrowser() {
  if (String(process.env.PUPPETEER_CACHE_DIR || '').includes('cursor-sandbox-cache')) {
    delete process.env.PUPPETEER_CACHE_DIR;
  }
  await sweepStaleProfiles();

  const localChrome = systemChromePath();
  const uniqueProfileDir = path.join(projectTemp, `chrome-profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const browser = localChrome
    ? await (await import('puppeteer')).launch({
        headless: true,
        executablePath: localChrome,
        userDataDir: uniqueProfileDir,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
      })
    : await (async () => {
        const chromium = await import('@sparticuz/chromium');
        const puppeteerCore = await import('puppeteer-core');
        const chrome = chromium.default || chromium;
        if (chrome.setGraphicsMode !== undefined) chrome.setGraphicsMode = false;
        const executablePath = await chrome.executablePath();
        return puppeteerCore.launch({
          args: chrome.args,
          defaultViewport: chrome.defaultViewport,
          executablePath,
          headless: chrome.headless,
        });
      })();

  browser.on('disconnected', async () => {
    sharedBrowserPromise = null;
    try {
      const { rmSync } = await import('node:fs');
      rmSync(uniqueProfileDir, { recursive: true, force: true });
    } catch {}
  });
  return browser;
}

export async function launchPdfBrowser() {
  if (idleCloseTimer) {
    clearTimeout(idleCloseTimer);
    idleCloseTimer = null;
  }
  if (!sharedBrowserPromise) {
    sharedBrowserPromise = createBrowser().catch((err) => {
      sharedBrowserPromise = null;
      throw err;
    });
  }
  const browser = await sharedBrowserPromise;
  activePages += 1;

  return {
    newPage: () => browser.newPage(),
    close: async () => {
      activePages = Math.max(0, activePages - 1);
      scheduleIdleClose(browser);
    },
  };
}
