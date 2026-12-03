import cdragon from '../../lib/cdragon.js';
import metaSync from '../../lib/metaSync.js';
import itemStatsLib from '../../lib/itemStats.js';
import unitStatsLib from '../../lib/unitStats.js';
import patchAnalysis from '../../lib/patchAnalysis.js';
import traitSolver from '../../lib/traitSolver.js';
import gemini from '../../lib/gemini.js';
import riotApi from '../../lib/riotApi.js';
import sampleData from '../../lib/sampleData.js';
import qrSvg from '../../lib/qrSvg.js';
import storage from '../../lib/storage.js';

const CACHE_TTL_MS = 6 * 3600 * 1000;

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

function jsonResponse(payload, status = 200, cdnCacheSeconds = 0) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
  };
  if (cdnCacheSeconds > 0) {
    headers['Cache-Control'] = 'public, max-age=300';
    headers['Netlify-CDN-Cache-Control'] = `public, s-maxage=${cdnCacheSeconds}, stale-while-revalidate=86400`;
  } else {
    headers['Cache-Control'] = 'no-store';
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

async function readJsonBody(req) {
  const raw = await req.text();
  if (!raw || !raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('Định dạng dữ liệu gửi lên không hợp lệ.');
  }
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
  const fresh = await cdragon.syncGameData();
  memCache.gameData = fresh;
  memCache.gameDataAt = Date.now();
  return fresh;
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
    comps = sampleData.buildSampleComps(gameData);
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

export default async (req, context) => {
  try {
    const url = new URL(req.url);
    let pathname = url.pathname.replace(/\/+$/, '') || '/';
    if (pathname.startsWith('/.netlify/functions/api')) {
      pathname = '/api' + pathname.slice('/.netlify/functions/api'.length);
    }
    const method = req.method.toUpperCase();

    if (pathname === '/api/health' && method === 'GET') {
      return jsonResponse({ ok: true, mode: 'web' });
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
      return jsonResponse(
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
      return jsonResponse(data, 200, 3600);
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
      return jsonResponse(data, 200, 0);
    }

    if (pathname === '/api/comps/meta' && method === 'GET') {
      const comps = await ensureLiveMetaComps(false);
      return jsonResponse(comps, 200, 3600);
    }

    if (pathname === '/api/comps/sync-meta' && method === 'POST') {
      const comps = await ensureLiveMetaComps(true);
      return jsonResponse({ ok: true, count: comps.length, comps }, 200, 0);
    }

    if (pathname === '/api/item-stats' && method === 'GET') {
      const stats = await ensureItemStats(false);
      return jsonResponse(stats, 200, 3600);
    }

    if (pathname === '/api/item-stats/sync' && method === 'POST') {
      const stats = await ensureItemStats(true);
      return jsonResponse(stats, 200, 0);
    }

    if (pathname === '/api/unit-stats' && method === 'GET') {
      const stats = await ensureUnitStats(false);
      return jsonResponse(stats, 200, 3600);
    }

    if (pathname === '/api/unit-stats/sync' && method === 'POST') {
      memCache.unitDetails.clear();
      const stats = await ensureUnitStats(true);
      return jsonResponse(stats, 200, 0);
    }

    if (pathname === '/api/unit-stats/detail' && method === 'GET') {
      const unitApiName = url.searchParams.get('unit') || '';
      if (!unitApiName) {
        return jsonResponse({ error: 'Thiếu mã tướng cần tra cứu.' }, 400, 0);
      }
      const detail = await ensureUnitDetail(unitApiName, false);
      return jsonResponse(detail, 200, 3600);
    }

    if (pathname === '/api/patch-analysis' && method === 'GET') {
      const report = await ensurePatchReport(false);
      return jsonResponse(report, 200, 3600);
    }

    if (pathname === '/api/patch-analysis/sync' && method === 'POST') {
      const report = await ensurePatchReport(true);
      return jsonResponse(report, 200, 0);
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

      const aiSummary = await gemini.analyzePatchNotes({
        apiKeys: Array.isArray(body.geminiApiKeys) && body.geminiApiKeys.length ? body.geminiApiKeys : body.geminiApiKey,
        activeKeyIndex: Number.isInteger(body.activeGeminiKeyIndex) ? body.activeGeminiKeyIndex : 0,
        preferredModel: String(body.preferredModel || '').trim(),
        patchNotesText,
        patchTitle,
        liveReport: report,
        gameContext: {
          setName: gameData?.setName || 'TFT',
          patch: report?.patch || gameData?.patch || 'mới nhất',
        },
      });

      const responseReport = {
        ...report,
        aiSummary,
        aiUpdatedAt: new Date().toISOString(),
      };
      return jsonResponse({ ok: true, aiSummary, report: responseReport }, 200, 0);
    }

    if (pathname === '/api/trait-solver' && method === 'POST') {
      const body = await readJsonBody(req);
      const gameData = await ensureGameData(false);
      const result = traitSolver.solve(gameData, body);
      return jsonResponse(result, 200, 0);
    }

    if (pathname === '/api/icon' && method === 'GET') {
      const iconPath = url.searchParams.get('path') || '';
      const label = url.searchParams.get('label') || '?';
      const { contentType, buffer } = await cdragon.getIconBuffer(iconPath, label);
      return new Response(buffer, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=604800',
          'Netlify-CDN-Cache-Control': 'public, s-maxage=604800',
        },
      });
    }

    if (pathname === '/api/ingame-info' && method === 'GET') {
      const rawCustom = String(url.searchParams.get('url') || '').trim();
      const targetUrl = /^https?:\/\//i.test(rawCustom) ? rawCustom : url.origin;
      let qr = '';
      try {
        qr = qrSvg.renderQrSvg(targetUrl, 176);
      } catch {
        qr = '';
      }
      return jsonResponse(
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
        return jsonResponse({ ok: true, message: 'Kết nối tài khoản Riot thành công!', profile }, 200, 0);
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message }, 400, 0);
      }
    }

    if (pathname === '/api/riot/sync' && method === 'POST') {
      const body = await readJsonBody(req);
      const apiKey = String(body.riotApiKey || '').trim();
      const riotId = String(body.riotId || '').trim();
      const region = String(body.riotRegion || 'VN2').trim().toUpperCase() || 'VN2';
      const count = Number(body.count) || 10;

      if (!apiKey) {
        return jsonResponse({ error: 'Bạn chưa nhập mã kết nối Riot (RGAPI-...).' }, 400, 0);
      }
      if (!riotId) {
        return jsonResponse({ error: 'Bạn chưa nhập Riot ID (dạng Tên#Tag).' }, 400, 0);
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
        return jsonResponse(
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
        return jsonResponse({ error: err.message }, 400, 0);
      }
    }

    if (pathname === '/api/chat/send' && method === 'POST') {
      const body = await readJsonBody(req);
      const userText = String(body.message || '').trim();
      if (!userText) {
        return jsonResponse({ error: 'Vui lòng nhập câu hỏi trước khi gửi.' }, 400, 0);
      }
      const apiKeys = Array.isArray(body.geminiApiKeys) && body.geminiApiKeys.length
        ? body.geminiApiKeys
        : body.geminiApiKey;
      const activeKeyIndex = Number.isInteger(body.activeGeminiKeyIndex) ? body.activeGeminiKeyIndex : 0;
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
        apiKeys,
        activeKeyIndex,
        preferredModel: String(body.preferredModel || '').trim(),
        history: Array.isArray(body.history) ? body.history : [],
        message: userText,
        seasonContext,
      });
      return jsonResponse(
        {
          ok: true,
          reply: aiRes.reply,
          model: aiRes.model,
          usedKeyIndex: aiRes.usedKeyIndex,
          totalKeys: aiRes.totalKeys,
          notice: aiRes.notice || '',
        },
        200,
        0
      );
    }

    if (pathname === '/api/ai/test' && method === 'POST') {
      const body = await readJsonBody(req);
      const result = await gemini.testConnection(
        Array.isArray(body.geminiApiKeys) && body.geminiApiKeys.length ? body.geminiApiKeys : body.geminiApiKey,
        String(body.preferredModel || '').trim(),
        Number.isInteger(body.activeGeminiKeyIndex) ? body.activeGeminiKeyIndex : 0
      );
      return jsonResponse(result, result.ok ? 200 : 400, 0);
    }

    if (pathname === '/api/ai/analyze-match' && method === 'POST') {
      const body = await readJsonBody(req);
      const gameData = await ensureGameData(false).catch(() => null);
      const analysis = await gemini.analyzeBot4Match({
        apiKeys: Array.isArray(body.geminiApiKeys) && body.geminiApiKeys.length ? body.geminiApiKeys : body.geminiApiKey,
        activeKeyIndex: Number.isInteger(body.activeGeminiKeyIndex) ? body.activeGeminiKeyIndex : 0,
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
      return jsonResponse(analysis, 200, 0);
    }

    if (pathname === '/api/ai/summarize-bot4' && method === 'POST') {
      const body = await readJsonBody(req);
      const gameData = await ensureGameData(false).catch(() => null);
      const summary = await gemini.summarizeLast10Bot4({
        apiKeys: Array.isArray(body.geminiApiKeys) && body.geminiApiKeys.length ? body.geminiApiKeys : body.geminiApiKey,
        activeKeyIndex: Number.isInteger(body.activeGeminiKeyIndex) ? body.activeGeminiKeyIndex : 0,
        preferredModel: String(body.preferredModel || '').trim(),
        matches: Array.isArray(body.matches) ? body.matches : [],
        allErrorTags: Array.isArray(body.allErrorTags) ? body.allErrorTags : [],
        gameContext: {
          setName: gameData?.setName || 'TFT',
          patch: gameData?.patch || 'mới nhất',
        },
      });
      return jsonResponse(summary, 200, 0);
    }

    return jsonResponse({ error: 'Không tìm thấy đường dẫn yêu cầu.' }, 404, 0);
  } catch (err) {
    console.error('Netlify API error:', err);
    return jsonResponse({ error: err?.message || 'Đã xảy ra lỗi xử lý.' }, 500, 0);
  }
};

export const config = {
  path: '/api/*',
};
