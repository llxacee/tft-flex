import fs from 'fs';
import path from 'path';
import cdragon from '../lib/cdragon.js';
import metaSync from '../lib/metaSync.js';
import itemStatsLib from '../lib/itemStats.js';
import unitStatsLib from '../lib/unitStats.js';
import patchAnalysis from '../lib/patchAnalysis.js';
import traitSolver from '../lib/traitSolver.js';
import gemini from '../lib/gemini.js';
import riotApi from '../lib/riotApi.js';
import challengerTrack from '../lib/challengerTrack.js';
import fallbackLoader from '../lib/fallbackLoader.js';
import qrSvg from '../lib/qrSvg.js';
import storage from '../lib/storage.js';

function readBundledFallbackJson(filename, defaultValue) {
  const candidates = [
    path.join(process.cwd(), 'public', 'fallback-data', filename),
    path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'public', 'fallback-data', filename),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const raw = fs.readFileSync(p, 'utf8');
        if (raw.trim()) return JSON.parse(raw);
      }
    } catch {}
  }
  return defaultValue;
}

function readBundledChallengerFallback() {
  return readBundledFallbackJson('challenger-track.json', {
    updatedAt: null,
    patch: '',
    radarByRegion: {},
    watchlist: [],
  });
}

const VERTEX_EXPRESS_BASE = 'https://aiplatform.googleapis.com/v1/publishers/google/models';
const VERTEX_EXPRESS_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'];
const VERTEX_UNSUPPORTED_ALIASES = new Set(['gemini-flash-latest']);

function sanitizeLogText(text) {
  return String(text || '')
    .replace(/AQ\.[A-Za-z0-9._-]+/g, '[REDACTED_KEY]')
    .replace(/AIza[A-Za-z0-9_-]+/g, '[REDACTED_KEY]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

function installVercelGeminiFetchRouter() {
  if (globalThis.__tftVercelGeminiFetchInstalled || typeof globalThis.fetch !== 'function') return;
  const nativeFetch = globalThis.fetch.bind(globalThis);

  globalThis.fetch = async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : input?.url || '';
    if (!rawUrl.startsWith('https://generativelanguage.googleapis.com/v1beta/models')) {
      return nativeFetch(input, init);
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      return nativeFetch(input, init);
    }

    const apiKey = String(parsedUrl.searchParams.get('key') || '').trim();
    const isAqKey = apiKey.startsWith('AQ.');

    const match = parsedUrl.pathname.match(/^\/v1beta\/models\/([^/:]+):generateContent$/);
    const model = match ? decodeURIComponent(match[1]) : 'unknown';

    const callAndLog = async (url, provider) => {
      try {
        const res = await nativeFetch(url, init);
        if (!res.ok) {
          let errTag = '';
          try {
            const cloneText = await res.clone().text();
            const parsedErr = cloneText ? JSON.parse(cloneText) : null;
            const errStatus = parsedErr?.error?.status || '';
            const errMsg = parsedErr?.error?.message || cloneText || '';
            errTag = sanitizeLogText([errStatus, errMsg].filter(Boolean).join(': '));
          } catch {}
          console.warn(
            `[Vercel AI] provider=${provider} model=${model} http=${res.status}${errTag ? ` detail=${errTag}` : ''}`
          );
        }
        return res;
      } catch (err) {
        console.warn(
          `[Vercel AI] provider=${provider} model=${model} network_error=${sanitizeLogText(err?.name || err?.message)}`
        );
        throw err;
      }
    };

    if (!isAqKey) {
      return callAndLog(rawUrl, 'ai-studio');
    }

    // For AQ. keys: try AI Studio first (for AQ. keys created in AI Studio),
    // and only fall back to Vertex AI Express Mode if AI Studio rejects the key (401/403).
    const aiStudioRes = await callAndLog(rawUrl, 'ai-studio-aq');
    if (aiStudioRes.ok || ![401, 403].includes(aiStudioRes.status)) {
      return aiStudioRes;
    }

    if (parsedUrl.pathname === '/v1beta/models') {
      const synthetic = {
        models: VERTEX_EXPRESS_MODELS.map((m) => ({
          name: `models/${m}`,
          supportedGenerationMethods: ['generateContent'],
        })),
      };
      return new Response(JSON.stringify(synthetic), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    if (!match || VERTEX_UNSUPPORTED_ALIASES.has(model)) {
      return aiStudioRes;
    }

    const vertexUrl = `${VERTEX_EXPRESS_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    return callAndLog(vertexUrl, 'vertex-express');
  };

  globalThis.__tftVercelGeminiFetchInstalled = true;
}

installVercelGeminiFetchRouter();

const CACHE_TTL_MS = 6 * 3600 * 1000;

const ALLOWED_ORIGIN_EXACT = new Set([
  'https://tft-race.pages.dev',
  'https://tft-race-vn.pages.dev',
  'https://tft-race.vercel.app',
  'https://tft-race-vn.vercel.app',
]);

function resolveAllowedOrigin(origin) {
  const clean = String(origin || '').trim();
  if (!clean) return 'https://tft-race.pages.dev';
  if (ALLOWED_ORIGIN_EXACT.has(clean)) return clean;
  if (/^https:\/\/[a-z0-9-]+\.tft-race(?:-vn)?\.pages\.dev$/i.test(clean)) return clean;
  if (/^https:\/\/tft-race(?:-vn)?-[a-z0-9-]+\.vercel\.app$/i.test(clean)) return clean;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) return clean;
  return 'https://tft-race.pages.dev';
}

function applyCorsHeaders(req, res) {
  const allowedOrigin = resolveAllowedOrigin(req.headers?.origin);
  res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Riot-Api-Key');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Vary', 'Origin');
}

let sharedKeyCursor = 0;

function getEnvGeminiKeys() {
  const combined = [process.env.GEMINI_API_KEYS || '', process.env.GEMINI_API_KEY || '']
    .filter(Boolean)
    .join('\n');
  const seen = new Set();
  const out = [];
  for (const part of String(combined).split(/[\r\n,;]+/)) {
    const clean = part.trim().replace(/^['"]+|['"]+$/g, '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function resolveGeminiConfig(body) {
  if (Array.isArray(body?.geminiApiKeys)) {
    const personal = body.geminiApiKeys.map((k) => String(k || '').trim()).filter(Boolean);
    if (personal.length) {
      return {
        apiKeys: personal,
        activeKeyIndex: Number.isInteger(body.activeGeminiKeyIndex) ? body.activeGeminiKeyIndex : 0,
        isSharedPool: false,
      };
    }
  }
  if (typeof body?.geminiApiKey === 'string' && body.geminiApiKey.trim()) {
    return {
      apiKeys: body.geminiApiKey.trim(),
      activeKeyIndex: Number.isInteger(body.activeGeminiKeyIndex) ? body.activeGeminiKeyIndex : 0,
      isSharedPool: false,
    };
  }
  const envKeys = getEnvGeminiKeys();
  const startIdx = envKeys.length ? sharedKeyCursor % envKeys.length : 0;
  return {
    apiKeys: envKeys,
    activeKeyIndex: startIdx,
    isSharedPool: true,
  };
}

function advanceSharedKeyCursor(cfg, usedKeyIndex) {
  if (!cfg?.isSharedPool || !Array.isArray(cfg.apiKeys) || !cfg.apiKeys.length) return;
  if (Number.isInteger(usedKeyIndex)) {
    sharedKeyCursor = (usedKeyIndex + 1) % cfg.apiKeys.length;
  } else {
    sharedKeyCursor = (sharedKeyCursor + 1) % cfg.apiKeys.length;
  }
}

const memCache = {
  gameData: null,
  gameDataAt: 0,
  metaComps: null,
  metaCompsAt: 0,
  itemStats: null,
  itemStatsAt: 0,
  unitStats: null,
  unitStatsAt: 0,
  unitDetails: new Map(),
  patchReport: null,
  patchReportAt: 0,
};

function isFresh(ts) {
  return Boolean(ts) && Date.now() - ts < CACHE_TTL_MS;
}

function sendJson(res, payload, status = 200, cdnCacheSeconds = 0) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (cdnCacheSeconds > 0) {
    res.setHeader(
      'Cache-Control',
      `public, max-age=300, s-maxage=${cdnCacheSeconds}, stale-while-revalidate=86400`
    );
  } else {
    res.setHeader('Cache-Control', 'no-store');
  }
  res.status(status).send(JSON.stringify(payload));
}

async function readJsonBody(req, maxBytes = 5 * 1024 * 1024) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    if (!req.body.trim()) return {};
    if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
      throw new Error('Dữ liệu gửi lên vượt quá giới hạn cho phép.');
    }
    try {
      return JSON.parse(req.body);
    } catch {
      throw new Error('Định dạng dữ liệu gửi lên không hợp lệ.');
    }
  }
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw new Error('Dữ liệu gửi lên vượt quá giới hạn cho phép.');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw || !raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('Định dạng dữ liệu gửi lên không hợp lệ.');
  }
}

function extractRiotApiKey(req, body) {
  const headerKey = req.headers?.['x-riot-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) return headerKey.trim();
  if (typeof body?.riotApiKey === 'string' && body.riotApiKey.trim()) return body.riotApiKey.trim();
  return '';
}

function sendRiotStepError(res, err, fallbackMsg) {
  const isExpired = err?.code === 'key_expired' || err?.status === 401 || err?.status === 403;
  const isRateLimit = err?.code === 'rate_limit' || err?.status === 429;
  const isMissing = err?.code === 'missing_key';
  const status = isExpired ? 401 : isRateLimit ? 429 : 400;
  const code = isExpired
    ? 'key_expired'
    : isRateLimit
      ? 'rate_limit'
      : isMissing
        ? 'missing_key'
        : err?.code || 'riot_error';
  return sendJson(
    res,
    {
      ok: false,
      code,
      retryAfterSec: isRateLimit ? Number(err?.retryAfterSec) || 10 : 0,
      error: err?.message || fallbackMsg,
    },
    status,
    0
  );
}

async function ensureGameData(force = false) {
  if (!force && memCache.gameData?.synced && isFresh(memCache.gameDataAt)) {
    return memCache.gameData;
  }
  if (!force) {
    try {
      const disk = storage.getGameData();
      if (disk?.synced && disk.syncedAt) {
        const diskAt = new Date(disk.syncedAt).getTime();
        if (isFresh(diskAt)) {
          memCache.gameData = disk;
          memCache.gameDataAt = diskAt;
          return disk;
        }
      }
    } catch {}
  }
  try {
    const fresh = await cdragon.syncGameData();
    memCache.gameData = fresh;
    memCache.gameDataAt = Date.now();
    return fresh;
  } catch (err) {
    if (!force) {
      const bundled = readBundledFallbackJson('game-data.json', null);
      if (bundled?.synced) {
        memCache.gameData = bundled;
        memCache.gameDataAt = Date.now();
        return bundled;
      }
    }
    throw err;
  }
}

async function ensureLiveMetaComps(force = false) {
  if (!force && Array.isArray(memCache.metaComps) && memCache.metaComps.length && isFresh(memCache.metaCompsAt)) {
    return memCache.metaComps;
  }
  const gameData = await ensureGameData(false);
  let comps = [];
  try {
    comps = await metaSync.fetchLiveMetaComps(gameData);
  } catch (err) {
    if (!force && Array.isArray(memCache.metaComps) && memCache.metaComps.length) {
      return memCache.metaComps;
    }
    if (force) throw err;
    comps = fallbackLoader.readFallbackMetaComps();
  }
  memCache.metaComps = comps;
  memCache.metaCompsAt = Date.now();
  return comps;
}

async function ensureItemStats(force = false) {
  const gameData = await ensureGameData(false);
  const expectedSet = gameData?.setMutator || `TFTSet${gameData?.setNumber || 19}`;
  if (!force && memCache.itemStats?.synced && memCache.itemStats.setMutator === expectedSet && isFresh(memCache.itemStatsAt)) {
    return memCache.itemStats;
  }
  if (!force) {
    try {
      const disk = storage.getItemStats();
      if (disk?.synced && disk.setMutator === expectedSet && disk.fetchedAt) {
        const diskAt = new Date(disk.fetchedAt).getTime();
        if (isFresh(diskAt)) {
          memCache.itemStats = disk;
          memCache.itemStatsAt = diskAt;
          return disk;
        }
      }
    } catch {}
  }
  try {
    const fresh = await itemStatsLib.fetchLiveItemStats(gameData);
    memCache.itemStats = fresh;
    memCache.itemStatsAt = Date.now();
    try {
      storage.saveItemStats(fresh);
    } catch {}
    return fresh;
  } catch (err) {
    if (!force && memCache.itemStats?.synced) return memCache.itemStats;
    if (force) throw err;
    return { synced: false, items: [] };
  }
}

async function ensureUnitStats(force = false) {
  const gameData = await ensureGameData(false);
  const expectedSet = gameData?.setMutator || `TFTSet${gameData?.setNumber || 19}`;
  if (!force && memCache.unitStats?.synced && memCache.unitStats.setMutator === expectedSet && isFresh(memCache.unitStatsAt)) {
    return memCache.unitStats;
  }
  if (!force) {
    try {
      const disk = storage.getUnitStats();
      if (disk?.synced && disk.setMutator === expectedSet && disk.fetchedAt) {
        const diskAt = new Date(disk.fetchedAt).getTime();
        if (isFresh(diskAt)) {
          memCache.unitStats = disk;
          memCache.unitStatsAt = diskAt;
          return disk;
        }
      }
    } catch {}
  }
  try {
    const fresh = await unitStatsLib.fetchLiveUnitStats(gameData);
    memCache.unitStats = fresh;
    memCache.unitStatsAt = Date.now();
    try {
      storage.saveUnitStats(fresh);
    } catch {}
    return fresh;
  } catch (err) {
    if (!force && memCache.unitStats?.synced) return memCache.unitStats;
    if (force) throw err;
    return { synced: false, units: [] };
  }
}

async function ensureUnitDetail(unitApiName, force = false) {
  const gameData = await ensureGameData(false);
  const expectedSet = gameData?.setMutator || `TFTSet${gameData?.setNumber || 19}`;
  const key = `${expectedSet}|${unitApiName}`;
  const cached = memCache.unitDetails.get(key);
  if (!force && cached && isFresh(cached.at)) {
    return cached.data;
  }
  const detail = await unitStatsLib.fetchLiveUnitDetail(gameData, unitApiName);
  memCache.unitDetails.set(key, { at: Date.now(), data: detail });
  return detail;
}

async function ensurePatchReport(force = false) {
  const gameData = await ensureGameData(false);
  const expectedSet = gameData?.setMutator || `TFTSet${gameData?.setNumber || 19}`;
  if (!force && memCache.patchReport?.synced && memCache.patchReport.setMutator === expectedSet && isFresh(memCache.patchReportAt)) {
    return memCache.patchReport;
  }
  if (!force) {
    try {
      const disk = storage.getPatchReport();
      if (disk?.synced && disk.setMutator === expectedSet && disk.fetchedAt) {
        const diskAt = new Date(disk.fetchedAt).getTime();
        if (isFresh(diskAt)) {
          memCache.patchReport = disk;
          memCache.patchReportAt = diskAt;
          return disk;
        }
      }
    } catch {}
  }
  const comps = await ensureLiveMetaComps(false).catch(() => []);
  try {
    const fresh = await patchAnalysis.buildLivePatchReport(gameData, comps);
    memCache.patchReport = fresh;
    memCache.patchReportAt = Date.now();
    try {
      storage.savePatchReport(fresh);
    } catch {}
    return fresh;
  } catch (err) {
    if (!force && memCache.patchReport?.synced) return memCache.patchReport;
    if (force) throw err;
    return { synced: false };
  }
}

export default async function handler(req, res) {
  applyCorsHeaders(req, res);

  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  try {
    const proto = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'tft-race.vercel.app';
    const url = new URL(req.url || '/', `${proto}://${host}`);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    if (pathname === '/api/health' && method === 'GET') {
      const envKeys = getEnvGeminiKeys();
      return sendJson(res, {
        ok: true,
        app: 'TFT RACE',
        mode: 'web',
        serverHasGeminiKey: envKeys.length > 0,
        serverGeminiKeyCount: envKeys.length,
      });
    }

    if (pathname === '/api/auto-update/check' && method === 'GET') {
      let gameData = await ensureGameData(false);
      const latestDdVer = await cdragon.fetchLatestDdragonVersion().catch(() => null);
      if (latestDdVer && gameData?.ddragonVersion && latestDdVer !== gameData.ddragonVersion) {
        memCache.gameData = null;
        memCache.gameDataAt = 0;
        memCache.metaComps = null;
        memCache.metaCompsAt = 0;
        memCache.itemStats = null;
        memCache.itemStatsAt = 0;
        memCache.unitStats = null;
        memCache.unitStatsAt = 0;
        memCache.unitDetails.clear();
        memCache.patchReport = null;
        memCache.patchReportAt = 0;
        gameData = await ensureGameData(true);
      }
      return sendJson(
        res,
        {
          ok: true,
          patch: gameData?.patch || '',
          setName: gameData?.setName || '',
          setMutator: gameData?.setMutator || '',
          ddragonVersion: gameData?.ddragonVersion || '',
          syncedAt: gameData?.syncedAt || '',
        },
        200,
        600
      );
    }

    if (pathname === '/api/game-data' && method === 'GET') {
      const data = await ensureGameData(false);
      return sendJson(res, data, 200, 3600);
    }

    if (pathname === '/api/game-data/sync' && method === 'POST') {
      const data = await ensureGameData(true);
      memCache.metaComps = null;
      memCache.metaCompsAt = 0;
      memCache.itemStats = null;
      memCache.itemStatsAt = 0;
      memCache.unitStats = null;
      memCache.unitStatsAt = 0;
      memCache.unitDetails.clear();
      memCache.patchReport = null;
      memCache.patchReportAt = 0;
      return sendJson(res, data, 200, 0);
    }

    if (pathname === '/api/comps/meta' && method === 'GET') {
      const comps = await ensureLiveMetaComps(false);
      return sendJson(res, comps, 200, 3600);
    }

    if (pathname === '/api/comps/sync-meta' && method === 'POST') {
      const comps = await ensureLiveMetaComps(true);
      return sendJson(res, { ok: true, count: comps.length, comps }, 200, 0);
    }

    if (pathname === '/api/item-stats' && method === 'GET') {
      const stats = await ensureItemStats(false);
      return sendJson(res, stats, 200, 3600);
    }

    if (pathname === '/api/item-stats/sync' && method === 'POST') {
      const stats = await ensureItemStats(true);
      return sendJson(res, stats, 200, 0);
    }

    if (pathname === '/api/unit-stats' && method === 'GET') {
      const stats = await ensureUnitStats(false);
      return sendJson(res, stats, 200, 3600);
    }

    if (pathname === '/api/unit-stats/sync' && method === 'POST') {
      memCache.unitDetails.clear();
      const stats = await ensureUnitStats(true);
      return sendJson(res, stats, 200, 0);
    }

    if (pathname === '/api/unit-stats/detail' && method === 'GET') {
      const unitApiName = url.searchParams.get('unit') || '';
      if (!unitApiName) {
        return sendJson(res, { error: 'Thiếu mã tướng cần tra cứu.' }, 400, 0);
      }
      const detail = await ensureUnitDetail(unitApiName, false);
      return sendJson(res, detail, 200, 3600);
    }

    if (pathname === '/api/patch-analysis' && method === 'GET') {
      const report = await ensurePatchReport(false);
      return sendJson(res, report, 200, 3600);
    }

    if (pathname === '/api/patch-analysis/sync' && method === 'POST') {
      const report = await ensurePatchReport(true);
      return sendJson(res, report, 200, 0);
    }

    if (pathname === '/api/patch-analysis/ai' && method === 'POST') {
      const body = await readJsonBody(req);
      const gameData = await ensureGameData(false);
      let report = await ensurePatchReport(false);
      if (!report?.synced) {
        report = await ensurePatchReport(true);
      }
      const customText = String(body.customPatchText || '').trim();
      const patchNotesText = customText || report.patchNotes?.fullText || '';
      const patchTitle = customText ? 'Ghi chú bản cập nhật người chơi dán vào' : report.patchNotes?.title || '';

      const geminiCfg = resolveGeminiConfig(body);
      const aiSummary = await gemini.analyzePatchNotes({
        apiKeys: geminiCfg.apiKeys,
        activeKeyIndex: geminiCfg.activeKeyIndex,
        isSharedPool: geminiCfg.isSharedPool,
        preferredModel: String(body.preferredModel || '').trim(),
        patchNotesText,
        patchTitle,
        liveReport: report,
        gameContext: {
          setName: gameData?.setName || 'TFT',
          patch: report?.patch || gameData?.patch || 'mới nhất',
        },
      });
      advanceSharedKeyCursor(geminiCfg, aiSummary?.usedKeyIndex);

      const responseReport = {
        ...report,
        aiSummary,
        aiUpdatedAt: new Date().toISOString(),
      };
      return sendJson(res, { ok: true, aiSummary, report: responseReport }, 200, 0);
    }

    if (pathname === '/api/trait-solver' && method === 'POST') {
      const body = await readJsonBody(req);
      const gameData = await ensureGameData(false);
      const result = traitSolver.solve(gameData, body);
      return sendJson(res, result, 200, 0);
    }

    if (pathname === '/api/icon' && method === 'GET') {
      const iconPath = url.searchParams.get('path') || '';
      const label = url.searchParams.get('label') || '?';
      const { contentType, buffer } = await cdragon.getIconBuffer(iconPath, label);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=604800, s-maxage=604800');
      res.status(200).send(buffer);
      return;
    }

    if (pathname === '/api/ingame-info' && method === 'GET') {
      const rawCustom = String(url.searchParams.get('url') || '').trim();
      const targetUrl = /^https?:\/\//i.test(rawCustom) ? rawCustom : 'https://tft-race.pages.dev';
      let qr = '';
      try {
        qr = qrSvg.renderQrSvg(targetUrl, 176);
      } catch {
        qr = '';
      }
      return sendJson(
        res,
        {
          ok: true,
          mode: 'web',
          localUrl: url.origin,
          lanUrl: targetUrl,
          allLanUrls: [targetUrl],
          qrSvg: qr,
        },
        200,
        0
      );
    }

    if (pathname === '/api/riot/test' && method === 'POST') {
      const body = await readJsonBody(req);
      const apiKey = String(body.riotApiKey || '').trim();
      const riotId = String(body.riotId || '').trim();
      const region = String(body.riotRegion || 'VN2').trim().toUpperCase() || 'VN2';
      try {
        const profile = await riotApi.lookupRiotProfile({ apiKey, riotId, region });
        return sendJson(res, { ok: true, message: 'Kết nối tài khoản Riot thành công!', profile }, 200, 0);
      } catch (err) {
        return sendJson(res, { ok: false, error: err.message }, 400, 0);
      }
    }

    if (pathname === '/api/riot/sync' && method === 'POST') {
      const body = await readJsonBody(req);
      const apiKey = String(body.riotApiKey || '').trim();
      const riotId = String(body.riotId || '').trim();
      const region = String(body.riotRegion || 'VN2').trim().toUpperCase() || 'VN2';
      const count = Number(body.count) || 10;

      if (!apiKey) {
        return sendJson(res, { error: 'Bạn chưa nhập mã kết nối Riot (RGAPI-...).' }, 400, 0);
      }
      if (!riotId) {
        return sendJson(res, { error: 'Bạn chưa nhập Riot ID (dạng Tên#Tag).' }, 400, 0);
      }

      const gameData = await ensureGameData(false);
      const comps =
        Array.isArray(body.comps) && body.comps.length
          ? body.comps
          : await ensureLiveMetaComps(false).catch(() => []);
      const existingMatches = Array.isArray(body.existingMatches) ? body.existingMatches : [];

      try {
        const result = await riotApi.syncRecentMatches({
          apiKey,
          riotId,
          region,
          count,
          gameData,
          comps,
          existingMatches,
        });
        return sendJson(
          res,
          {
            ok: true,
            importedCount: result.importedCount,
            skippedCount: result.skippedCount,
            totalFetched: result.totalFetched,
            profile: result.profile,
            newMatches: result.newMatches,
          },
          200,
          0
        );
      } catch (err) {
        return sendJson(res, { error: err.message }, 400, 0);
      }
    }

    if (pathname === '/api/challenger/state' && method === 'GET') {
      const snap = readBundledChallengerFallback();
      return sendJson(
        res,
        {
          ok: true,
          ...snap,
          cachedMatchCount: 0,
          hasRiotKey: false,
          maskedRiotKey: '',
          keyStatus: { status: 'missing', message: 'Chế độ Web (dữ liệu snapshot).', lastCheckedAt: null, retryAfterSec: 0 },
          scanJob: { running: false, progress: null },
        },
        200,
        300
      );
    }

    if (pathname === '/api/challenger/key' && method === 'POST') {
      const body = await readJsonBody(req);
      const apiKey = extractRiotApiKey(req, body);
      const region = challengerTrack.normalizeRegion(body.region || 'VN2');
      const keyStatus = await riotApi.checkRiotKeyStatus({ apiKey, region });
      return sendJson(res, { ok: keyStatus.ok, keyStatus }, 200, 0);
    }

    if (pathname === '/api/challenger/radar/step-league' && method === 'POST') {
      const body = await readJsonBody(req);
      const apiKey = extractRiotApiKey(req, body);
      if (!apiKey) {
        return sendJson(res, { ok: false, code: 'missing_key', error: 'Bạn chưa nhập mã kết nối Riot (RGAPI-...).' }, 400, 0);
      }
      const region = challengerTrack.normalizeRegion(body.region || 'VN2');
      const topCount = Math.min(20, Math.max(5, Number(body.topCount) || 15));
      try {
        const league = await riotApi.fetchChallengerLeague({ apiKey, region, limit: topCount });
        return sendJson(
          res,
          {
            ok: true,
            region: league.region,
            tier: league.tier,
            entries: league.entries || [],
          },
          200,
          0
        );
      } catch (err) {
        return sendRiotStepError(res, err, 'Không thể lấy danh sách BXH Riot.');
      }
    }

    if (pathname === '/api/challenger/radar/step-match-ids' && method === 'POST') {
      const body = await readJsonBody(req);
      const apiKey = extractRiotApiKey(req, body);
      if (!apiKey) {
        return sendJson(res, { ok: false, code: 'missing_key', error: 'Bạn chưa nhập mã kết nối Riot (RGAPI-...).' }, 400, 0);
      }
      const region = challengerTrack.normalizeRegion(body.region || 'VN2');
      const puuids = (Array.isArray(body.puuids) ? body.puuids : [])
        .map((p) => String(p || '').trim())
        .filter(Boolean)
        .slice(0, 3);
      if (!puuids.length) {
        return sendJson(res, { ok: true, matchIds: [], apiCalls: 0 }, 200, 0);
      }
      const matchesPerPlayer = Math.min(12, Math.max(3, Number(body.matchesPerPlayer) || 6));
      const windowHours = Math.min(72, Math.max(12, Number(body.windowHours) || 48));
      const startTimeSec = Math.floor((Date.now() - windowHours * 3600 * 1000) / 1000);
      try {
        const seen = new Set();
        const matchIds = [];
        let apiCalls = 0;
        for (const puuid of puuids) {
          const ids = await riotApi.fetchMatchIdsByPuuid({
            apiKey,
            puuid,
            region,
            count: matchesPerPlayer,
            startTimeSec,
          });
          apiCalls += 1;
          for (const id of ids) {
            if (id && !seen.has(id)) {
              seen.add(id);
              matchIds.push(id);
            }
          }
        }
        return sendJson(res, { ok: true, matchIds, apiCalls }, 200, 0);
      } catch (err) {
        return sendRiotStepError(res, err, 'Không thể lấy danh sách trận từ Riot.');
      }
    }

    if (pathname === '/api/challenger/radar/step-match-detail' && method === 'POST') {
      const body = await readJsonBody(req);
      const apiKey = extractRiotApiKey(req, body);
      if (!apiKey) {
        return sendJson(res, { ok: false, code: 'missing_key', error: 'Bạn chưa nhập mã kết nối Riot (RGAPI-...).' }, 400, 0);
      }
      const region = challengerTrack.normalizeRegion(body.region || 'VN2');
      const matchId = String(body.matchId || '').trim();
      if (!matchId) {
        return sendJson(res, { ok: false, error: 'Thiếu matchId cần tải.' }, 400, 0);
      }
      try {
        const raw = await riotApi.fetchMatchDetail({ apiKey, matchId, region });
        const compact = challengerTrack.compactMatchDetail(raw, region);
        return sendJson(res, { ok: true, match: compact }, 200, 0);
      } catch (err) {
        return sendRiotStepError(res, err, 'Không thể tải chi tiết trận từ Riot.');
      }
    }

    if (pathname === '/api/challenger/radar/aggregate' && method === 'POST') {
      const body = await readJsonBody(req, 5 * 1024 * 1024);
      const region = challengerTrack.normalizeRegion(body.region || 'VN2');
      const windowHours = Math.min(72, Math.max(12, Number(body.windowHours) || 48));
      const topPlayers = Array.isArray(body.topPlayers) ? body.topPlayers : [];
      const matches = Array.isArray(body.matches) ? body.matches : [];
      const cachedHits = Number(body.cachedHits) || 0;
      const apiCalls = Number(body.apiCalls) || 0;
      const gameData = await ensureGameData(false);
      const metaComps =
        Array.isArray(body.comps) && body.comps.length
          ? body.comps
          : await ensureLiveMetaComps(false).catch(() => []);
      const radar = challengerTrack.aggregateRadarMatches({
        region,
        windowHours,
        topPlayers,
        matches,
        gameData,
        metaComps,
        cachedHits,
        apiCalls,
      });
      return sendJson(res, { ok: true, radar }, 200, 0);
    }

    if (pathname === '/api/challenger/watchlist/add' && method === 'POST') {
      const body = await readJsonBody(req);
      const apiKey = String(body.riotApiKey || '').trim();
      const riotId = String(body.riotId || '').trim();
      const region = challengerTrack.normalizeRegion(body.region || 'VN2');
      const count = Math.min(15, Math.max(5, Number(body.count) || 10));
      if (!apiKey) {
        return sendJson(res, { ok: false, code: 'missing_key', error: 'Bạn chưa nhập mã kết nối Riot (RGAPI-...).' }, 400, 0);
      }
      if (!riotId) {
        return sendJson(res, { ok: false, error: 'Vui lòng nhập Riot ID dạng TênInGame#Tag.' }, 400, 0);
      }
      const gameData = await ensureGameData(false);
      const comps =
        Array.isArray(body.comps) && body.comps.length
          ? body.comps
          : await ensureLiveMetaComps(false).catch(() => []);
      try {
        const result = await challengerTrack.syncWatchlistPlayer({
          apiKey,
          riotId,
          region,
          count,
          gameData,
          comps,
        });
        return sendJson(res, result, 200, 0);
      } catch (err) {
        const st = err?.status === 401 || err?.status === 403 ? 401 : err?.status === 429 ? 429 : 400;
        return sendJson(res, { ok: false, code: err?.code || 'watchlist_error', error: err.message }, st, 0);
      }
    }

    if (pathname === '/api/challenger/watchlist/sync' && method === 'POST') {
      const body = await readJsonBody(req);
      const apiKey = String(body.riotApiKey || '').trim();
      const riotId = String(body.riotId || '').trim();
      const region = challengerTrack.normalizeRegion(body.region || 'VN2');
      const count = Math.min(15, Math.max(5, Number(body.count) || 10));
      if (!apiKey) {
        return sendJson(res, { ok: false, code: 'missing_key', error: 'Bạn chưa nhập mã kết nối Riot (RGAPI-...).' }, 400, 0);
      }
      if (!riotId) {
        return sendJson(res, { ok: false, error: 'Thiếu Riot ID cần đồng bộ.' }, 400, 0);
      }
      const gameData = await ensureGameData(false);
      const comps =
        Array.isArray(body.comps) && body.comps.length
          ? body.comps
          : await ensureLiveMetaComps(false).catch(() => []);
      try {
        const result = await challengerTrack.syncWatchlistPlayer({
          apiKey,
          riotId,
          region,
          count,
          gameData,
          comps,
        });
        return sendJson(res, result, 200, 0);
      } catch (err) {
        const st = err?.status === 401 || err?.status === 403 ? 401 : err?.status === 429 ? 429 : 400;
        return sendJson(res, { ok: false, code: err?.code || 'watchlist_error', error: err.message }, st, 0);
      }
    }

    if (pathname === '/api/chat/send' && method === 'POST') {
      const body = await readJsonBody(req);
      const userText = String(body.message || '').trim();
      if (!userText) {
        return sendJson(res, { error: 'Vui lòng nhập câu hỏi trước khi gửi.' }, 400, 0);
      }
      const geminiCfg = resolveGeminiConfig(body);
      const seasonContext =
        typeof body.seasonContext === 'string' && body.seasonContext.trim()
          ? body.seasonContext.trim()
          : gemini.buildSeasonContextSummary({
              gameData: await ensureGameData(false).catch(() => null),
              comps: await ensureLiveMetaComps(false).catch(() => []),
              unitStats: await ensureUnitStats(false).catch(() => null),
              itemStats: await ensureItemStats(false).catch(() => null),
              patchReport: await ensurePatchReport(false).catch(() => null),
            });
      const aiRes = await gemini.chatWithCoach({
        apiKeys: geminiCfg.apiKeys,
        activeKeyIndex: geminiCfg.activeKeyIndex,
        isSharedPool: geminiCfg.isSharedPool,
        preferredModel: String(body.preferredModel || '').trim(),
        history: Array.isArray(body.history) ? body.history : [],
        message: userText,
        seasonContext,
      });
      advanceSharedKeyCursor(geminiCfg, aiRes?.usedKeyIndex);
      return sendJson(
        res,
        {
          ok: true,
          reply: aiRes.reply,
          model: aiRes.model,
          usedKeyIndex: aiRes.usedKeyIndex,
          totalKeys: aiRes.totalKeys,
          usingSharedPool: geminiCfg.isSharedPool,
          notice: aiRes.notice || '',
        },
        200,
        0
      );
    }

    if (pathname === '/api/ai/test' && method === 'POST') {
      const body = await readJsonBody(req);
      const geminiCfg = resolveGeminiConfig(body);
      const result = await gemini.testConnection(
        geminiCfg.apiKeys,
        String(body.preferredModel || '').trim(),
        geminiCfg.activeKeyIndex,
        geminiCfg.isSharedPool
      );
      if (result?.ok) advanceSharedKeyCursor(geminiCfg, result.usedKeyIndex);
      return sendJson(res, result, result.ok ? 200 : 400, 0);
    }

    if (pathname === '/api/ai/analyze-match' && method === 'POST') {
      const body = await readJsonBody(req);
      const gameData = await ensureGameData(false).catch(() => null);
      const geminiCfg = resolveGeminiConfig(body);
      const analysis = await gemini.analyzeBot4Match({
        apiKeys: geminiCfg.apiKeys,
        activeKeyIndex: geminiCfg.activeKeyIndex,
        isSharedPool: geminiCfg.isSharedPool,
        preferredModel: String(body.preferredModel || '').trim(),
        match: {
          rank: body.rank,
          mode: body.mode,
          compName: body.compName,
          augments: body.augments,
          matchReview: body.matchReview || null,
          riotData: body.riotData || null,
        },
        description: body.description,
        imagesBase64: Array.isArray(body.imagesBase64) ? body.imagesBase64 : [],
        errorTags: Array.isArray(body.errorTags) ? body.errorTags : [],
        gameContext: {
          setName: gameData?.setName || 'TFT',
          patch: gameData?.patch || 'mới nhất',
        },
      });
      advanceSharedKeyCursor(geminiCfg, analysis?.usedKeyIndex);
      return sendJson(res, analysis, 200, 0);
    }

    if (pathname === '/api/ai/summarize-bot4' && method === 'POST') {
      const body = await readJsonBody(req);
      const gameData = await ensureGameData(false).catch(() => null);
      const geminiCfg = resolveGeminiConfig(body);
      const summary = await gemini.summarizeLast10Bot4({
        apiKeys: geminiCfg.apiKeys,
        activeKeyIndex: geminiCfg.activeKeyIndex,
        isSharedPool: geminiCfg.isSharedPool,
        preferredModel: String(body.preferredModel || '').trim(),
        matches: Array.isArray(body.matches) ? body.matches : [],
        allErrorTags: Array.isArray(body.allErrorTags) ? body.allErrorTags : [],
        gameContext: {
          setName: gameData?.setName || 'TFT',
          patch: gameData?.patch || 'mới nhất',
        },
      });
      advanceSharedKeyCursor(geminiCfg, summary?.usedKeyIndex);
      return sendJson(res, summary, 200, 0);
    }

    return sendJson(res, { error: 'Không tìm thấy đường dẫn yêu cầu.' }, 404, 0);
  } catch (err) {
    console.error('Vercel API error:', err);
    return sendJson(res, { error: err?.message || 'Đã xảy ra lỗi xử lý.' }, 500, 0);
  }
}
