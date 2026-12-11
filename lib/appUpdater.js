const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const GITHUB_REPO = 'llxacee/tft-flex';
const LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const LATEST_RELEASE_URL = `https://github.com/${GITHUB_REPO}/releases/latest`;
const PATCH_ASSET_NAME = 'TFT_FLEX_Patch.zip';
const CHECK_CACHE_MS = 15 * 60 * 1000;

let cachedCheck = null;
let cachedAt = 0;

function getVersionInfo() {
  const versionFile = path.join(__dirname, '..', 'version.json');
  try {
    if (fs.existsSync(versionFile)) {
      const parsed = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
      return {
        version: String(parsed.version || '1.0.0').trim(),
        repo: String(parsed.repo || GITHUB_REPO).trim(),
      };
    }
  } catch {}
  return { version: '1.0.0', repo: GITHUB_REPO };
}

function getCurrentVersion() {
  return getVersionInfo().version;
}

function normalizeVersion(ver) {
  return String(ver || '')
    .trim()
    .replace(/^v/i, '')
    .split('-')[0];
}

function compareSemver(a, b) {
  const pa = normalizeVersion(a)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = normalizeVersion(b)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

async function checkForAppUpdate({ force = false } = {}) {
  const currentVersion = getCurrentVersion();
  if (!force && cachedCheck && Date.now() - cachedAt < CHECK_CACHE_MS) {
    return { ...cachedCheck, currentVersion };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(LATEST_RELEASE_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `TFT-FLEX/${currentVersion}`,
      },
      signal: controller.signal,
    });

    if (res.status === 404) {
      const result = {
        ok: true,
        hasUpdate: false,
        noReleaseYet: true,
        currentVersion,
        latestVersion: currentVersion,
        releaseUrl: LATEST_RELEASE_URL,
      };
      cachedCheck = result;
      cachedAt = Date.now();
      return result;
    }

    if (!res.ok) {
      throw new Error(`GitHub phản hồi mã ${res.status}`);
    }

    const data = await res.json();
    const rawTag = String(data.tag_name || data.name || '').trim();
    const latestVersion = normalizeVersion(rawTag) || currentVersion;
    const assets = Array.isArray(data.assets) ? data.assets : [];
    const patchAssetRaw =
      assets.find((a) => String(a.name || '').toLowerCase() === PATCH_ASSET_NAME.toLowerCase()) ||
      assets.find((a) => /patch.*\.zip$/i.test(String(a.name || '')));

    const isNewer = compareSemver(latestVersion, currentVersion) > 0;
    const patchAsset = patchAssetRaw
      ? {
          name: patchAssetRaw.name,
          size: Number(patchAssetRaw.size) || 0,
          downloadUrl: patchAssetRaw.browser_download_url || '',
        }
      : null;

    const result = {
      ok: true,
      hasUpdate: Boolean(isNewer && patchAsset && patchAsset.downloadUrl),
      isNewer,
      currentVersion,
      latestVersion,
      releaseName: String(data.name || rawTag || `v${latestVersion}`).trim(),
      releaseNotes: String(data.body || '').trim(),
      releaseUrl: data.html_url || LATEST_RELEASE_URL,
      publishedAt: data.published_at || '',
      patchAsset,
    };
    cachedCheck = result;
    cachedAt = Date.now();
    return result;
  } catch (err) {
    return {
      ok: false,
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      releaseUrl: LATEST_RELEASE_URL,
      error: err?.name === 'AbortError' ? 'Hết thời gian kết nối kiểm tra bản mới.' : err?.message || 'Không kiểm tra được bản cập nhật.',
    };
  } finally {
    clearTimeout(timer);
  }
}

function isTrustedDownloadUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host === 'objects.githubusercontent.com' ||
      host === 'release-assets.githubusercontent.com'
    );
  } catch {
    return false;
  }
}

async function prepareAndLaunchPatchUpdate({ appDir, serverPid }) {
  if (process.platform !== 'win32') {
    throw new Error('Tính năng tự cập nhật gói nhẹ hiện chỉ hỗ trợ trên bản Desktop Windows.');
  }

  const check = await checkForAppUpdate({ force: true });
  if (!check.ok) {
    throw new Error(check.error || 'Không thể kiểm tra bản cập nhật từ GitHub.');
  }
  if (!check.hasUpdate || !check.patchAsset?.downloadUrl) {
    throw new Error('Ứng dụng hiện đã là phiên bản mới nhất.');
  }

  const downloadUrl = check.patchAsset.downloadUrl;
  if (!isTrustedDownloadUrl(downloadUrl)) {
    throw new Error('Đường dẫn tải bản cập nhật không hợp lệ.');
  }

  const workDir = path.join(os.tmpdir(), `tft_flex_update_${Date.now()}`);
  const zipPath = path.join(workDir, PATCH_ASSET_NAME);
  const extractDir = path.join(workDir, 'extracted');
  fs.mkdirSync(extractDir, { recursive: true });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const resp = await fetch(downloadUrl, {
      headers: { 'User-Agent': `TFT-FLEX/${check.currentVersion}` },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`Không tải được gói cập nhật (HTTP ${resp.status}).`);
    }
    const arrayBuf = await resp.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    if (buf.length < 1024) {
      throw new Error('Gói cập nhật tải về không hợp lệ hoặc bị trống.');
    }
    fs.writeFileSync(zipPath, buf);
  } finally {
    clearTimeout(timer);
  }

  // Extract zip using PowerShell Expand-Archive
  const expandRes = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
    ],
    { windowsHide: true, timeout: 30000, encoding: 'utf8' }
  );
  if (expandRes.status !== 0) {
    throw new Error('Không giải nén được gói cập nhật nhẹ.');
  }

  // Locate source root (either extractDir directly or a single child folder containing server.js)
  let sourceRoot = extractDir;
  if (!fs.existsSync(path.join(sourceRoot, 'server.js'))) {
    const entries = fs.readdirSync(extractDir, { withFileTypes: true }).filter((e) => e.isDirectory());
    const matchDir = entries.find((e) => fs.existsSync(path.join(extractDir, e.name, 'server.js')));
    if (matchDir) {
      sourceRoot = path.join(extractDir, matchDir.name);
    }
  }
  if (!fs.existsSync(path.join(sourceRoot, 'server.js'))) {
    throw new Error('Gói cập nhật không chứa tệp khởi chạy hợp lệ.');
  }

  // Build detached updater script that waits for server exit, copies files (skipping runtime/ and data/), and restarts server.js
  const applyScriptPath = path.join(workDir, 'apply_patch.ps1');
  const nodeExe = process.execPath;
  const esc = (s) => String(s).replace(/'/g, "''");

  const psLines = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    `$serverPid = ${Number(serverPid) || 0}`,
    `$srcRoot = '${esc(sourceRoot)}'`,
    `$appDir = '${esc(appDir)}'`,
    `$nodeExe = '${esc(nodeExe)}'`,
    `$workDir = '${esc(workDir)}'`,
    `$newVer = '${esc(check.latestVersion)}'`,
    '',
    '# Wait briefly for current server.js to exit',
    'for ($i = 0; $i -lt 30; $i++) {',
    '  if ($serverPid -le 0) { break }',
    '  $p = Get-Process -Id $serverPid -ErrorAction SilentlyContinue',
    '  if (-not $p) { break }',
    '  Start-Sleep -Milliseconds 200',
    '}',
    'if ($serverPid -gt 0) { Stop-Process -Id $serverPid -Force -ErrorAction SilentlyContinue }',
    '',
    '# Stop helper processes cleanly so .exe files can be updated',
    'Get-Process -Name TftGameWatcher,TftHudHelper -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue',
    'Start-Sleep -Milliseconds 400',
    '',
    '# Copy updated source files, strictly skipping runtime/ and data/',
    '$skipTop = @("runtime", "data", ".git", ".vercel", ".wrangler")',
    'Get-ChildItem -LiteralPath $srcRoot -Force | ForEach-Object {',
    '  if ($skipTop -contains $_.Name.ToLowerInvariant()) { return }',
    '  $dest = Join-Path $appDir $_.Name',
    '  if ($_.PSIsContainer) {',
    '    New-Item -ItemType Directory -Force -Path $dest | Out-Null',
    '    Copy-Item -Path (Join-Path $_.FullName "*") -Destination $dest -Recurse -Force',
    '  } else {',
    '    Copy-Item -LiteralPath $_.FullName -Destination $dest -Force',
    '  }',
    '}',
    '',
    '# Ensure version.json reflects the installed version',
    '$verFile = Join-Path $appDir "version.json"',
    'if (-not (Test-Path -LiteralPath $verFile)) {',
    '  $verJson = "{""version"":""" + $newVer + """,""repo"":""llxacee/tft-flex""}"',
    '  [System.IO.File]::WriteAllText($verFile, $verJson, (New-Object System.Text.UTF8Encoding($false)))',
    '}',
    '',
    '# Restart TFT FLEX background server',
    'Start-Process -FilePath $nodeExe -ArgumentList "server.js" -WorkingDirectory $appDir -WindowStyle Hidden',
    '',
    'Start-Sleep -Seconds 2',
    'Remove-Item -LiteralPath $workDir -Recurse -Force -ErrorAction SilentlyContinue',
  ];

  fs.writeFileSync(applyScriptPath, psLines.join('\r\n'), 'utf8');

  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', applyScriptPath],
    {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }
  );
  child.unref();

  return {
    ok: true,
    restarting: true,
    fromVersion: check.currentVersion,
    toVersion: check.latestVersion,
  };
}

module.exports = {
  GITHUB_REPO,
  LATEST_RELEASE_URL,
  getCurrentVersion,
  compareSemver,
  checkForAppUpdate,
  prepareAndLaunchPatchUpdate,
};
