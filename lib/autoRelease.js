'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const cdragon = require('./cdragon');
const metaSync = require('./metaSync');
const itemStats = require('./itemStats');
const unitStats = require('./unitStats');
const patchAnalysis = require('./patchAnalysis');

const PROJECT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(PROJECT_DIR, 'public');
const FALLBACK_DIR = path.join(PUBLIC_DIR, 'fallback-data');
const RELEASE_DIR = path.join(PROJECT_DIR, 'release');
const VERSION_FILE = path.join(PROJECT_DIR, 'version.json');
const STATE_FILE = path.join(PROJECT_DIR, '.auto-release-state.json');
const LOCK_FILE = path.join(PROJECT_DIR, '.auto-release.lock');
const LOG_FILE = path.join(PROJECT_DIR, 'lich-su-tu-cap-nhat.txt');
const NETLIFY_STATE_FILE = path.join(PROJECT_DIR, '.netlify', 'state.json');
const EXPECTED_NETLIFY_SITE_ID = '3ed5968f-f389-468c-93ca-82869722da10';
const MAX_GITHUB_RELEASES = 5;

const EXCLUDED_LIB_FILES = new Set([
  'buildShareZip.ps1',
  'buildReleaseZips.ps1',
  'autoRelease.js',
  'autoUpdateRunner.ps1',
  'runAutoUpdateHidden.vbs',
]);

const FORBIDDEN_FILENAMES = [
  'secrets.json',
  'user_matches.json',
  'user_settings.json',
  'user_tiers.json',
  'user_mistakes.json',
  'user_comps.json',
  'hud_state.json',
];

const SECRET_REGEXES = [
  { label: 'Gemini API Key', regex: /AIza[0-9A-Za-z\-_]{20,}/ },
  { label: 'Riot API Key', regex: /RGAPI-[0-9a-fA-F\-]{20,}/ },
  { label: 'GitHub Token', regex: /\bgh[po]_[0-9A-Za-z]{20,}\b/ },
];

const ARGS = new Set(process.argv.slice(2));
const FORCE_RELEASE = ARGS.has('--force');

function formatDateTime(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

function logConsole(msg) {
  console.log(`[${formatDateTime()}] ${msg}`);
}

function appendHistoryLog(status, version, details) {
  const line = `[${formatDateTime()}] ${status} | Phiên bản: ${version} | ${details}\r\n`;
  try {
    if (!fs.existsSync(LOG_FILE)) {
      const header =
        '\uFEFF=== NHẬT KÝ TỰ ĐỘNG CẬP NHẬT TFT FLEX ===\r\n' +
        'Hệ thống tự động kiểm tra 2 ngày/lần lúc 10:00 sáng (chạy ngầm, không tốn AI).\r\n' +
        '------------------------------------------------------------------------\r\n';
      fs.writeFileSync(LOG_FILE, header + line, 'utf8');
    } else {
      fs.appendFileSync(LOG_FILE, line, 'utf8');
    }
  } catch (err) {
    console.error('Không thể ghi file nhật ký:', err.message);
  }
}

function acquireLock() {
  if (fs.existsSync(LOCK_FILE)) {
    try {
      const raw = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'));
      const ageMs = Date.now() - Number(raw.startedAt || 0);
      let alive = false;
      if (raw.pid && ageMs < 30 * 60 * 1000) {
        try {
          process.kill(raw.pid, 0);
          alive = true;
        } catch {
          alive = false;
        }
      }
      if (alive) {
        return false;
      }
    } catch {
      // Stale or corrupt lock file; overwrite it.
    }
  }
  fs.writeFileSync(
    LOCK_FILE,
    JSON.stringify({ pid: process.pid, startedAt: Date.now() }, null, 2),
    'utf8'
  );
  return true;
}

function releaseLock() {
  try {
    if (fs.existsSync(LOCK_FILE)) fs.unlinkSync(LOCK_FILE);
  } catch {}
}

function readJsonSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function sha256(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

function roundNum(v, decimals = 2) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round(n * factor) / factor;
}

function normalizeGameData(gd) {
  if (!gd || typeof gd !== 'object') return null;
  const { syncedAt, ...rest } = gd;
  return rest;
}

function normalizeMetaComps(comps) {
  if (!Array.isArray(comps)) return [];
  return comps.slice(0, 15).map((c) => ({
    id: c.id || '',
    name: c.name || '',
    tag: c.tag || '',
    carries: c.carries || [],
    bisItems: c.bisItems || [],
    slamItems: c.slamItems || [],
    rerollTargets: c.rerollTargets || [],
    board: c.board || [],
    teamPlannerCode: c.teamPlannerCode || '',
    metaStats: c.metaStats
      ? {
          avp: c.metaStats.avp != null ? roundNum(c.metaStats.avp, 1) : null,
          tier: c.tier || c.metaStats.tier || '',
          levelling: c.metaStats.levelling || '',
        }
      : null,
  }));
}

function normalizeItemStats(data) {
  if (!data || typeof data !== 'object') return null;
  const items = Array.isArray(data.items)
    ? data.items.slice(0, 15).map((it) => ({
        apiName: it.apiName || it.id || '',
        avp: roundNum(it.avp ?? it.avg, 1),
      }))
    : [];
  return {
    setMutator: data.setMutator || '',
    patch: data.patch || '',
    count: Array.isArray(data.items) ? data.items.length : 0,
    topItems: items,
  };
}

function normalizeUnitStats(data) {
  if (!data || typeof data !== 'object') return null;
  const units = Array.isArray(data.units)
    ? data.units.slice(0, 15).map((u) => ({
        apiName: u.apiName || u.id || '',
        avp: roundNum(u.avp ?? u.avg, 1),
      }))
    : [];
  return {
    setMutator: data.setMutator || '',
    patch: data.patch || '',
    count: Array.isArray(data.units) ? data.units.length : 0,
    topUnits: units,
  };
}

function normalizePatchAnalysis(data) {
  if (!data || typeof data !== 'object') return null;
  return {
    setMutator: data.setMutator || '',
    patch: data.patch || '',
    patchNotes: data.patchNotes
      ? {
          title: data.patchNotes.title || '',
          url: data.patchNotes.url || '',
          publishedAt: data.patchNotes.publishedAt || '',
        }
      : null,
    verdict: data.metaPace?.verdict?.headline || '',
    risingComps: Array.isArray(data.risingComps)
      ? data.risingComps.slice(0, 5).map((c) => ({
          clusterId: c.clusterId || '',
          name: c.name || '',
        }))
      : [],
  };
}

function computeDataHash(bundle) {
  const normalized = {
    gameData: normalizeGameData(bundle.gameData),
    metaComps: normalizeMetaComps(bundle.metaComps),
    itemStats: normalizeItemStats(bundle.itemStats),
    unitStats: normalizeUnitStats(bundle.unitStats),
    patchAnalysis: normalizePatchAnalysis(bundle.patchAnalysis),
  };
  return sha256(JSON.stringify(normalized));
}

function walkFiles(dirPath, filterFn = () => true, baseDir = dirPath) {
  const results = [];
  if (!fs.existsSync(dirPath)) return results;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    const rel = path.relative(baseDir, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      if (filterFn(rel, true)) {
        results.push(...walkFiles(full, filterFn, baseDir));
      }
    } else if (filterFn(rel, false)) {
      results.push({ full, rel });
    }
  }
  return results;
}

function computeAppSourceHash() {
  const hash = crypto.createHash('sha256');
  const rootFiles = ['server.js', 'MO_APP.bat', 'MO_APP_TRONG_GAME.bat', 'TFT FLEX.exe', 'netlify.toml'];
  for (const name of rootFiles) {
    const p = path.join(PROJECT_DIR, name);
    if (fs.existsSync(p)) {
      hash.update(`FILE:${name}\n`);
      hash.update(fs.readFileSync(p));
    }
  }

  const libFiles = walkFiles(
    path.join(PROJECT_DIR, 'lib'),
    (rel, isDir) => isDir || !EXCLUDED_LIB_FILES.has(rel)
  );
  for (const f of libFiles) {
    hash.update(`LIB:${f.rel}\n`);
    hash.update(fs.readFileSync(f.full));
  }

  const publicFiles = walkFiles(
    PUBLIC_DIR,
    (rel, isDir) => !(rel === 'fallback-data' || rel.startsWith('fallback-data/'))
  );
  for (const f of publicFiles) {
    hash.update(`PUBLIC:${f.rel}\n`);
    hash.update(fs.readFileSync(f.full));
  }

  const netlifyFiles = walkFiles(path.join(PROJECT_DIR, 'netlify', 'functions'));
  for (const f of netlifyFiles) {
    hash.update(`NETLIFY:${f.rel}\n`);
    hash.update(fs.readFileSync(f.full));
  }

  return hash.digest('hex');
}

function findExecutable(candidates) {
  for (const c of candidates) {
    if (!c) continue;
    if (path.isAbsolute(c)) {
      if (fs.existsSync(c)) return c;
    } else {
      const res = spawnSync('where.exe', [c], { encoding: 'utf8', windowsHide: true });
      if (res.status === 0 && res.stdout) {
        const first = res.stdout.trim().split(/\r?\n/)[0];
        if (first && fs.existsSync(first)) return first;
      }
    }
  }
  return '';
}

function findGhExe() {
  return findExecutable([
    'C:\\Program Files\\GitHub CLI\\gh.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'GitHub CLI', 'gh.exe'),
    'gh.exe',
  ]);
}

function findNetlifyCmd() {
  return findExecutable([
    path.join(process.env.APPDATA || '', 'npm', 'netlify.cmd'),
    'netlify.cmd',
  ]);
}

function runProcess(exe, args, opts = {}) {
  return spawnSync(exe, args, {
    cwd: PROJECT_DIR,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 20 * 1024 * 1024,
    ...opts,
  });
}

function checkCSharpBinaries() {
  const pairs = [
    { cs: path.join(PROJECT_DIR, 'lib', 'TftFlexLauncher.cs'), exe: path.join(PROJECT_DIR, 'TFT FLEX.exe'), refs: ['System.Windows.Forms.dll', 'System.Drawing.dll'], winexe: true },
    { cs: path.join(PROJECT_DIR, 'lib', 'TftGameWatcher.cs'), exe: path.join(PROJECT_DIR, 'lib', 'TftGameWatcher.exe'), refs: ['System.Windows.Forms.dll', 'System.Drawing.dll'], winexe: true },
    { cs: path.join(PROJECT_DIR, 'lib', 'TftHudHelper.cs'), exe: path.join(PROJECT_DIR, 'lib', 'TftHudHelper.exe'), refs: ['System.Windows.Forms.dll', 'System.Drawing.dll'], winexe: true },
  ];
  const csc = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
  for (const p of pairs) {
    if (!fs.existsSync(p.cs)) continue;
    const needBuild =
      !fs.existsSync(p.exe) ||
      fs.statSync(p.cs).mtimeMs > fs.statSync(p.exe).mtimeMs + 1000;
    if (!needBuild) continue;
    if (!fs.existsSync(csc)) {
      throw new Error(`Thiếu trình biên dịch Windows để cập nhật ${path.basename(p.exe)}.`);
    }
    const cscArgs = [
      '/nologo',
      p.winexe ? '/target:winexe' : '/target:exe',
      `/out:${p.exe}`,
      ...p.refs.map((r) => `/r:${r}`),
      p.cs,
    ];
    const res = runProcess(csc, cscArgs);
    if (res.status !== 0) {
      throw new Error(`Lỗi biên dịch công cụ Windows (${path.basename(p.cs)}): ${(res.stdout || res.stderr || '').trim().slice(0, 300)}`);
    }
  }
}

function checkSyntaxAllJs() {
  const jsFiles = [
    path.join(PROJECT_DIR, 'server.js'),
    ...walkFiles(path.join(PROJECT_DIR, 'lib'), (rel, isDir) => isDir || rel.endsWith('.js')).map((f) => f.full),
    ...walkFiles(PUBLIC_DIR, (rel, isDir) => isDir || rel.endsWith('.js')).map((f) => f.full),
    ...walkFiles(path.join(PROJECT_DIR, 'netlify', 'functions'), (rel, isDir) => isDir || /\.(js|mjs)$/.test(rel)).map((f) => f.full),
  ];

  for (const file of jsFiles) {
    const res = runProcess(process.execPath, ['--check', file]);
    if (res.status !== 0) {
      const rel = path.relative(PROJECT_DIR, file);
      throw new Error(`Phát hiện lỗi cú pháp ở tệp ${rel} (có thể đang sửa dở).`);
    }
  }
}

function scanForLeaks() {
  const dirsToScan = [
    { dir: PUBLIC_DIR, label: 'public' },
    { dir: path.join(PROJECT_DIR, 'netlify', 'functions'), label: 'netlify/functions' },
    { dir: path.join(PROJECT_DIR, 'lib'), label: 'lib' },
  ];

  const files = [{ full: path.join(PROJECT_DIR, 'server.js'), label: 'server.js' }];
  for (const d of dirsToScan) {
    for (const f of walkFiles(d.dir)) {
      if (d.label === 'lib' && EXCLUDED_LIB_FILES.has(f.rel)) continue;
      files.push({ full: f.full, label: `${d.label}/${f.rel}` });
    }
  }

  for (const f of files) {
    const lower = f.label.toLowerCase();
    for (const bad of FORBIDDEN_FILENAMES) {
      if (lower.endsWith('/' + bad) || lower === bad || lower.includes('/screenshots/')) {
        throw new Error(`Phát hiện tệp dữ liệu cá nhân không được phép phát hành: ${f.label}`);
      }
    }
    if (/\.(js|mjs|json|html|css|txt|bat|ps1|cs)$/i.test(f.full)) {
      const stat = fs.statSync(f.full);
      if (stat.size > 0 && stat.size < 2 * 1024 * 1024) {
        const content = fs.readFileSync(f.full, 'utf8');
        for (const s of SECRET_REGEXES) {
          if (s.regex.test(content)) {
            throw new Error(`Phát hiện rò rỉ khóa bí mật (${s.label}) trong tệp ${f.label}`);
          }
        }
      }
    }
  }
}

async function waitForHttp(url, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      return res;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 350));
    }
  }
  throw lastErr || new Error(`Hết thời gian chờ kết nối ${url}`);
}

async function runSmokeTest() {
  const testPort = 3987;
  const tempAppData = fs.mkdtempSync(path.join(os.tmpdir(), 'tft-flex-smoke-'));
  let child = null;
  let stderrBuf = '';

  try {
    child = spawn(process.execPath, [path.join(PROJECT_DIR, 'server.js')], {
      cwd: PROJECT_DIR,
      windowsHide: true,
      env: {
        ...process.env,
        PORT: String(testPort),
        APPDATA: tempAppData,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
    });

    const baseUrl = `http://127.0.0.1:${testPort}`;
    const homeRes = await waitForHttp(`${baseUrl}/`, 12000);
    if (!homeRes.ok) {
      throw new Error(`Trang chính khởi động thử trả về mã lỗi ${homeRes.status}`);
    }
    const html = await homeRes.text();
    if (!html.includes('TFT FLEX') && !html.includes('<html')) {
      throw new Error('Trang chính khởi động thử không hiển thị đúng giao diện ứng dụng.');
    }

    const healthRes = await fetch(`${baseUrl}/api/health`);
    if (!healthRes.ok) {
      throw new Error(`Kiểm tra trạng thái máy chủ thất bại (mã ${healthRes.status}).`);
    }
    const healthJson = await healthRes.json();
    if (!healthJson || !healthJson.ok) {
      throw new Error('Phản hồi kiểm tra trạng thái máy chủ không hợp lệ.');
    }

    const fallbackChecks = [
      'game-data.json',
      'meta-comps.json',
      'item-stats.json',
      'unit-stats.json',
      'patch-analysis.json',
    ];
    for (const fname of fallbackChecks) {
      const fRes = await fetch(`${baseUrl}/fallback-data/${fname}`);
      if (!fRes.ok) {
        throw new Error(`Không tải được dữ liệu dự phòng Web (${fname}, mã ${fRes.status}).`);
      }
      const parsed = await fRes.json();
      if (!parsed || (Array.isArray(parsed) && parsed.length === 0)) {
        throw new Error(`Dữ liệu dự phòng Web (${fname}) bị rỗng hoặc lỗi cấu trúc.`);
      }
    }

    if (child.exitCode !== null) {
      throw new Error(`Ứng dụng tự thoát bất thường khi chạy thử: ${stderrBuf.trim().slice(0, 250)}`);
    }
  } finally {
    if (child && child.exitCode === null) {
      try {
        child.kill('SIGTERM');
      } catch {}
      await new Promise((r) => setTimeout(r, 400));
      if (child.exitCode === null) {
        try {
          spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
        } catch {}
      }
    }
    try {
      fs.rmSync(tempAppData, { recursive: true, force: true });
    } catch {}
  }
}

function runPackagingScript() {
  const scriptPath = path.join(PROJECT_DIR, 'lib', 'buildReleaseZips.ps1');
  const res = runProcess('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    scriptPath,
  ]);
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || '').trim().slice(0, 350);
    throw new Error(`Đóng gói 2 bản Desktop thất bại: ${detail}`);
  }
  let parsed = null;
  try {
    parsed = JSON.parse(res.stdout.trim());
  } catch {
    throw new Error('Kết quả đóng gói trả về không hợp lệ.');
  }
  if (!parsed || !parsed.ok) {
    throw new Error('Đóng gói báo lỗi không xác định.');
  }
  if (!parsed.patchZip?.under2MB) {
    throw new Error(`Bản cập nhật nhẹ vượt quá 2 MB (${parsed.patchZip?.sizeMB} MB).`);
  }
  if (parsed.patchZip?.hasData || parsed.patchZip?.hasNodeRuntime) {
    throw new Error('Bản cập nhật nhẹ bị dính tệp không hợp lệ.');
  }
  return parsed;
}

function bumpPatchVersion(ver) {
  const parts = String(ver || '1.0.0')
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  while (parts.length < 3) parts.push(0);
  parts[2] += 1;
  return `${parts[0]}.${parts[1]}.${parts[2]}`;
}

function cleanupLocalReleaseDir() {
  if (!fs.existsSync(RELEASE_DIR)) return;
  for (const name of fs.readdirSync(RELEASE_DIR)) {
    const full = path.join(RELEASE_DIR, name);
    try {
      fs.rmSync(full, { recursive: true, force: true });
    } catch {}
  }
}

function cleanupOldGitHubReleases(ghExe, repo) {
  const listRes = runProcess(ghExe, [
    'release',
    'list',
    '--repo',
    repo,
    '--limit',
    '100',
    '--json',
    'tagName,createdAt,isLatest',
  ]);
  if (listRes.status !== 0) return 0;
  let releases = [];
  try {
    releases = JSON.parse(listRes.stdout || '[]');
  } catch {
    return 0;
  }
  if (!Array.isArray(releases) || releases.length <= MAX_GITHUB_RELEASES) return 0;

  releases.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const toDelete = releases.slice(MAX_GITHUB_RELEASES).filter((r) => !r.isLatest);
  let deleted = 0;
  for (const rel of toDelete) {
    const delRes = runProcess(ghExe, [
      'release',
      'delete',
      rel.tagName,
      '--repo',
      repo,
      '--yes',
      '--cleanup-tag',
    ]);
    if (delRes.status === 0) deleted += 1;
  }
  return deleted;
}

function backupFiles(filePaths) {
  const map = new Map();
  for (const p of filePaths) {
    if (fs.existsSync(p)) {
      map.set(p, fs.readFileSync(p));
    } else {
      map.set(p, null);
    }
  }
  return map;
}

function restoreFiles(backupMap) {
  for (const [p, content] of backupMap.entries()) {
    try {
      if (content === null) {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } else {
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, content);
      }
    } catch {}
  }
}

async function fetchAllFreshGameData() {
  logConsole('Đang tải dữ liệu tướng, trang bị, tộc/hệ mới nhất...');
  const gameData = await cdragon.syncGameData();
  if (!gameData || !gameData.synced || !Array.isArray(gameData.champions) || gameData.champions.length < 30) {
    throw new Error('Không tải được dữ liệu tướng/trang bị TFT mới nhất.');
  }

  logConsole('Đang tải chỉ số trang bị, chỉ số tướng và đội hình Meta mới nhất...');
  const [freshItemStats, freshUnitStats, freshMetaComps] = await Promise.all([
    itemStats.fetchLiveItemStats(gameData),
    unitStats.fetchLiveUnitStats(gameData),
    metaSync.fetchLiveMetaComps(gameData),
  ]);

  if (!freshItemStats?.synced || !Array.isArray(freshItemStats.items) || freshItemStats.items.length === 0) {
    throw new Error('Không tải được dữ liệu chỉ số trang bị mới nhất.');
  }
  if (!freshUnitStats?.synced || !Array.isArray(freshUnitStats.units) || freshUnitStats.units.length === 0) {
    throw new Error('Không tải được dữ liệu chỉ số tướng mới nhất.');
  }
  if (!Array.isArray(freshMetaComps) || freshMetaComps.length === 0) {
    throw new Error('Không tải được danh sách đội hình Meta mới nhất.');
  }

  logConsole('Đang tổng hợp phân tích bản vá mới nhất...');
  const freshPatchAnalysis = await patchAnalysis.buildLivePatchReport(gameData, freshMetaComps);
  if (!freshPatchAnalysis?.synced) {
    throw new Error('Không tải được báo cáo bản vá mới nhất.');
  }

  return {
    gameData,
    itemStats: freshItemStats,
    unitStats: freshUnitStats,
    metaComps: freshMetaComps,
    patchAnalysis: freshPatchAnalysis,
  };
}

function loadCurrentFallbackBundle() {
  return {
    gameData: readJsonSafe(path.join(FALLBACK_DIR, 'game-data.json')),
    itemStats: readJsonSafe(path.join(FALLBACK_DIR, 'item-stats.json')),
    unitStats: readJsonSafe(path.join(FALLBACK_DIR, 'unit-stats.json')),
    metaComps: readJsonSafe(path.join(FALLBACK_DIR, 'meta-comps.json')),
    patchAnalysis: readJsonSafe(path.join(FALLBACK_DIR, 'patch-analysis.json')),
  };
}

function writeFallbackBundle(bundle) {
  fs.mkdirSync(FALLBACK_DIR, { recursive: true });
  fs.writeFileSync(path.join(FALLBACK_DIR, 'game-data.json'), JSON.stringify(bundle.gameData, null, 2), 'utf8');
  fs.writeFileSync(path.join(FALLBACK_DIR, 'item-stats.json'), JSON.stringify(bundle.itemStats, null, 2), 'utf8');
  fs.writeFileSync(path.join(FALLBACK_DIR, 'unit-stats.json'), JSON.stringify(bundle.unitStats, null, 2), 'utf8');
  fs.writeFileSync(path.join(FALLBACK_DIR, 'meta-comps.json'), JSON.stringify(bundle.metaComps), 'utf8');
  fs.writeFileSync(path.join(FALLBACK_DIR, 'patch-analysis.json'), JSON.stringify(bundle.patchAnalysis), 'utf8');
}

async function main() {
  const versionObj = readJsonSafe(VERSION_FILE, { version: '1.0.0', repo: 'llxacee/tft-flex' });
  const currentVersion = String(versionObj.version || '1.0.0').trim();
  const repo = String(versionObj.repo || 'llxacee/tft-flex').trim();

  if (!acquireLock()) {
    logConsole('Đang có một lượt tự cập nhật khác chạy ngầm, bỏ qua lượt này.');
    appendHistoryLog('BỎ QUA', currentVersion, 'Đang có lượt tự cập nhật khác chạy song song.');
    return;
  }

  const managedFiles = [
    VERSION_FILE,
    path.join(FALLBACK_DIR, 'game-data.json'),
    path.join(FALLBACK_DIR, 'item-stats.json'),
    path.join(FALLBACK_DIR, 'unit-stats.json'),
    path.join(FALLBACK_DIR, 'meta-comps.json'),
    path.join(FALLBACK_DIR, 'patch-analysis.json'),
  ];
  const backup = backupFiles(managedFiles);
  let gitCommitted = false;
  let createdTag = '';

  try {
    // 1. Check required CLI tools before doing heavy work
    const ghExe = findGhExe();
    if (!ghExe) {
      throw new Error('Không tìm thấy công cụ GitHub (gh) trên máy.');
    }
    const netlifyCmd = findNetlifyCmd();
    if (!netlifyCmd) {
      throw new Error('Không tìm thấy công cụ Netlify trên máy.');
    }
    const netlifyState = readJsonSafe(NETLIFY_STATE_FILE);
    if (!netlifyState || netlifyState.siteId !== EXPECTED_NETLIFY_SITE_ID) {
      throw new Error('Cấu hình liên kết trang Web tft-flex.netlify.app không khớp, đã hủy để tránh đẩy nhầm trang.');
    }

    // 2. Fetch fresh TFT game data & compare (Gate 1)
    const freshBundle = await fetchAllFreshGameData();
    const freshDataHash = computeDataHash(freshBundle);
    const currentAppHash = computeAppSourceHash();
    const prevState = readJsonSafe(STATE_FILE);
    const prevFallbackHash = computeDataHash(loadCurrentFallbackBundle());

    const dataChanged = prevState
      ? freshDataHash !== prevState.dataHash
      : freshDataHash !== prevFallbackHash;
    const appChanged = prevState
      ? currentAppHash !== prevState.appHash
      : false;

    if (!FORCE_RELEASE && !dataChanged && !appChanged) {
      // Save baseline state on first run so future runs also track app source changes cleanly
      if (!prevState) {
        fs.writeFileSync(
          STATE_FILE,
          JSON.stringify(
            {
              lastVersion: currentVersion,
              lastCheckedAt: new Date().toISOString(),
              appHash: currentAppHash,
              dataHash: prevFallbackHash,
              patch: freshBundle.gameData.patch || '',
              setName: freshBundle.gameData.setName || '',
            },
            null,
            2
          ),
          'utf8'
        );
      }
      const msg = `Không có thay đổi mới về dữ liệu game (Bản ${freshBundle.gameData.patch || 'hiện tại'}) hay ứng dụng. Dừng lại, không tạo bản rác.`;
      logConsole(msg);
      appendHistoryLog('BỎ QUA', currentVersion, msg);
      return;
    }

    const changeReasons = [];
    if (dataChanged) changeReasons.push(`dữ liệu game/meta mới (Bản ${freshBundle.gameData.patch || '?'})`);
    if (appChanged) changeReasons.push('cập nhật mới trong ứng dụng');
    if (FORCE_RELEASE && changeReasons.length === 0) changeReasons.push('chạy ép cập nhật thủ công');

    logConsole(`Phát hiện thay đổi mới: ${changeReasons.join(' và ')}. Bắt đầu kiểm tra an toàn...`);

    // 3. Safety Gate 2: Check C#, syntax, leaks, smoke test, test packaging
    checkCSharpBinaries();
    checkSyntaxAllJs();
    scanForLeaks();

    // Write fresh fallback data for smoke test & test packaging
    writeFallbackBundle(freshBundle);

    logConsole('Đang chạy khởi động thử ứng dụng trong môi trường cách ly...');
    await runSmokeTest();

    logConsole('Đang chạy đóng gói thử và kiểm tra độ sạch gói phát hành...');
    runPackagingScript();

    // 4. Bump version & final package (Gate 3)
    const nextVersion = bumpPatchVersion(currentVersion);
    const nextTag = `v${nextVersion}`;
    logConsole(`Kiểm tra an toàn đạt 100%! Nâng phiên bản ${currentVersion} -> ${nextVersion}...`);

    fs.writeFileSync(
      VERSION_FILE,
      JSON.stringify({ version: nextVersion, repo }, null, 2) + '\n',
      'utf8'
    );

    const pkgResult = runPackagingScript();

    // Save clean git snapshot + tag
    const gitAdd = runProcess('git', ['add', 'version.json', 'public/fallback-data']);
    if (gitAdd.status === 0) {
      const gitCommit = runProcess('git', [
        'commit',
        '-m',
        `chore(release): tự động cập nhật dữ liệu TFT v${nextVersion}`,
      ]);
      if (gitCommit.status === 0) {
        gitCommitted = true;
        const gitTag = runProcess('git', ['tag', '-f', nextTag]);
        if (gitTag.status === 0) {
          createdTag = nextTag;
        }
      }
    }

    // 5. Upload 2 packages to GitHub Releases as latest (use relative ASCII paths to avoid Unicode path issues)
    const fullZip = 'release/TFT_FLEX_Full.zip';
    const patchZip = 'release/TFT_FLEX_Patch.zip';
    const releaseNotes = [
      `Bản tự động cập nhật **TFT FLEX v${nextVersion}** (${formatDateTime()}).`,
      '',
      `- Nội dung thay đổi: ${changeReasons.join(', ')}.`,
      `- Phiên bản game đồng bộ: ${freshBundle.gameData.setName || 'ĐTCL'} — Bản ${freshBundle.gameData.patch || 'mới nhất'}.`,
      `- Gói đầy đủ: ${pkgResult.fullZip.sizeMB} MB | Gói cập nhật nhẹ: ${pkgResult.patchZip.sizeKB} KB.`,
    ].join('\n');

    logConsole(`Đang đẩy 2 gói lên GitHub Releases (${repo} - ${nextTag})...`);
    const ghRes = runProcess(ghExe, [
      'release',
      'create',
      nextTag,
      fullZip,
      patchZip,
      '--repo',
      repo,
      '--latest',
      '--title',
      `TFT FLEX ${nextTag}`,
      '--notes',
      releaseNotes,
    ]);
    if (ghRes.status !== 0) {
      throw new Error(`Không thể đẩy bản phát hành lên GitHub: ${(ghRes.stderr || ghRes.stdout || '').trim().slice(0, 300)}`);
    }

    // 6. Deploy Web to https://tft-flex.netlify.app
    logConsole('Đang cập nhật bản Web lên https://tft-flex.netlify.app ...');
    const netlifyRes = runProcess('powershell.exe', [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      `& '${netlifyCmd.replace(/'/g, "''")}' deploy --prod`,
    ]);
    if (netlifyRes.status !== 0) {
      throw new Error(`Đã lên GitHub ${nextTag} nhưng cập nhật bản Web Netlify bị lỗi: ${(netlifyRes.stderr || netlifyRes.stdout || '').trim().slice(0, 300)}`);
    }

    // 7. Cleanup local release/ zips and keep max 5 releases on GitHub
    logConsole('Đang dọn dẹp tệp đóng gói thừa trên máy và bản phát hành cũ trên GitHub...');
    cleanupLocalReleaseDir();
    const deletedOldReleases = cleanupOldGitHubReleases(ghExe, repo);

    // 8. Save new state
    fs.writeFileSync(
      STATE_FILE,
      JSON.stringify(
        {
          lastVersion: nextVersion,
          lastReleasedAt: new Date().toISOString(),
          appHash: computeAppSourceHash(),
          dataHash: freshDataHash,
          patch: freshBundle.gameData.patch || '',
          setName: freshBundle.gameData.setName || '',
        },
        null,
        2
      ),
      'utf8'
    );

    const summary =
      `Phát hành thành công ${currentVersion} -> ${nextVersion} (${changeReasons.join(', ')}). ` +
      `Đã đẩy bản Đầy đủ (${pkgResult.fullZip.sizeMB} MB) + bản Nhẹ (${pkgResult.patchZip.sizeKB} KB) lên GitHub, ` +
      `cập nhật Web tft-flex.netlify.app và dọn sạch tệp thừa` +
      (deletedOldReleases > 0 ? ` (xóa ${deletedOldReleases} bản cũ trên GitHub).` : '.');

    logConsole(summary);
    appendHistoryLog('THÀNH CÔNG', nextVersion, summary);
  } catch (err) {
    const reason = err?.message || String(err);
    logConsole(`HỦY LƯỢT PHÁT HÀNH: ${reason}`);

    // Rollback local files & clean release/ if failed before full publish
    restoreFiles(backup);
    cleanupLocalReleaseDir();
    if (createdTag) {
      runProcess('git', ['tag', '-d', createdTag]);
    }
    if (gitCommitted) {
      runProcess('git', ['reset', '--soft', 'HEAD~1']);
    }

    appendHistoryLog('LỖI / ĐÃ HỦY', currentVersion, reason);
    process.exitCode = 1;
  } finally {
    releaseLock();
  }
}

main();
