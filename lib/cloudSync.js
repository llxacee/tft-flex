'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const cdragon = require('./cdragon');
const metaSync = require('./metaSync');
const itemStats = require('./itemStats');
const unitStats = require('./unitStats');
const patchAnalysis = require('./patchAnalysis');
const challengerTrack = require('./challengerTrack');
const gemini = require('./gemini');

const PROJECT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(PROJECT_DIR, 'public');
const FALLBACK_DIR = path.join(PUBLIC_DIR, 'fallback-data');

const ARGS = new Set(process.argv.slice(2));
const FORCE_UPDATE = ARGS.has('--force');

const SECRET_REGEXES = [
  { label: 'Gemini API Key', regex: /AIza[0-9A-Za-z\-_]{20,}/ },
  { label: 'Riot API Key', regex: /RGAPI-[0-9a-fA-F\-]{20,}/ },
  { label: 'GitHub Token', regex: /\bgh[po]_[0-9A-Za-z]{20,}\b/ },
  { label: 'Netlify Token', regex: /\bnfp_[0-9A-Za-z]{20,}\b/ },
];

function log(msg) {
  console.log(`[TFT Cloud Sync] ${msg}`);
}

function setGitHubOutput(name, value) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) return;
  const cleanVal = String(value ?? '').replace(/[\r\n]+/g, ' ');
  fs.appendFileSync(outputPath, `${name}=${cleanVal}\n`, 'utf8');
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

function normalizeChallengerTrack(data) {
  if (!data || typeof data !== 'object') return null;
  const regions = {};
  for (const [k, v] of Object.entries(data.radarByRegion || {})) {
    regions[k] = {
      matchesAnalyzed: v?.matchesAnalyzed || 0,
      topComps: (v?.topComps || []).slice(0, 8).map((c) => ({ key: c.key, avp: roundNum(c.avp, 1) })),
      top1: v?.topPlayers?.[0]?.riotId || '',
    };
  }
  return {
    patch: data.patch || '',
    regions,
    augTierCounts: (data.augmentTiers || []).map((g) => `${g.tier}:${(g.augments || []).length}`),
    watchlistCount: Array.isArray(data.watchlist) ? data.watchlist.length : 0,
  };
}

function computeDataHash(bundle) {
  const normalized = {
    gameData: normalizeGameData(bundle.gameData),
    metaComps: normalizeMetaComps(bundle.metaComps),
    itemStats: normalizeItemStats(bundle.itemStats),
    unitStats: normalizeUnitStats(bundle.unitStats),
    patchAnalysis: normalizePatchAnalysis(bundle.patchAnalysis),
    challengerTrack: normalizeChallengerTrack(bundle.challengerTrack),
  };
  return sha256(JSON.stringify(normalized));
}

function loadCurrentFallbackBundle() {
  return {
    gameData: readJsonSafe(path.join(FALLBACK_DIR, 'game-data.json')),
    itemStats: readJsonSafe(path.join(FALLBACK_DIR, 'item-stats.json')),
    unitStats: readJsonSafe(path.join(FALLBACK_DIR, 'unit-stats.json')),
    metaComps: readJsonSafe(path.join(FALLBACK_DIR, 'meta-comps.json')),
    patchAnalysis: readJsonSafe(path.join(FALLBACK_DIR, 'patch-analysis.json')),
    challengerTrack: readJsonSafe(path.join(FALLBACK_DIR, 'challenger-track.json')),
  };
}

function writeFallbackBundle(bundle) {
  fs.mkdirSync(FALLBACK_DIR, { recursive: true });
  fs.writeFileSync(path.join(FALLBACK_DIR, 'game-data.json'), JSON.stringify(bundle.gameData, null, 2), 'utf8');
  fs.writeFileSync(path.join(FALLBACK_DIR, 'item-stats.json'), JSON.stringify(bundle.itemStats, null, 2), 'utf8');
  fs.writeFileSync(path.join(FALLBACK_DIR, 'unit-stats.json'), JSON.stringify(bundle.unitStats, null, 2), 'utf8');
  fs.writeFileSync(path.join(FALLBACK_DIR, 'meta-comps.json'), JSON.stringify(bundle.metaComps), 'utf8');
  fs.writeFileSync(path.join(FALLBACK_DIR, 'patch-analysis.json'), JSON.stringify(bundle.patchAnalysis), 'utf8');
  if (bundle.challengerTrack) {
    fs.writeFileSync(path.join(FALLBACK_DIR, 'challenger-track.json'), JSON.stringify(bundle.challengerTrack, null, 2), 'utf8');
  }
}

function scanDirectoryForLeaks(dirPath) {
  if (!fs.existsSync(dirPath)) return;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      scanDirectoryForLeaks(full);
    } else if (/\.(js|mjs|json|html|css|txt)$/i.test(entry.name)) {
      const stat = fs.statSync(full);
      if (stat.size > 0 && stat.size < 3 * 1024 * 1024) {
        const content = fs.readFileSync(full, 'utf8');
        for (const s of SECRET_REGEXES) {
          if (s.regex.test(content)) {
            throw new Error(`Phát hiện rò rỉ ${s.label} trong tệp ${path.relative(PROJECT_DIR, full)}`);
          }
        }
      }
    }
  }
}

async function fetchAllFreshGameData(prevBundle = {}) {
  log('Đang tải dữ liệu tướng, trang bị, tộc/hệ mới nhất từ CommunityDragon...');
  const gameData = await cdragon.syncGameData();
  if (!gameData || !gameData.synced || !Array.isArray(gameData.champions) || gameData.champions.length < 30) {
    throw new Error('Không tải được dữ liệu tướng/trang bị TFT mới nhất.');
  }

  log('Đang tải chỉ số trang bị, chỉ số tướng và đội hình Meta mới nhất...');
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

  log('Đang tổng hợp báo cáo bản vá mới nhất...');
  const freshPatchAnalysis = await patchAnalysis.buildLivePatchReport(gameData, freshMetaComps);
  if (!freshPatchAnalysis?.synced) {
    throw new Error('Không tải được báo cáo bản vá mới nhất.');
  }

  // Giữ hoặc tạo mới AI tóm tắt bản vá (chỉ gọi Gemini 1 lần mỗi khi ra bản vá mới!)
  const prevPatch = prevBundle?.patchAnalysis || null;
  const samePatchNotes = Boolean(
    prevPatch?.aiSummary &&
      ((prevPatch.patchNotes?.title && prevPatch.patchNotes.title === freshPatchAnalysis.patchNotes?.title) ||
        (!freshPatchAnalysis.patchNotes?.title && prevPatch.patch === freshPatchAnalysis.patch))
  );
  if (samePatchNotes) {
    freshPatchAnalysis.aiSummary = prevPatch.aiSummary;
    freshPatchAnalysis.aiUpdatedAt = prevPatch.aiUpdatedAt || null;
  } else {
    const rawKeys = process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || '';
    const apiKeys = gemini.normalizeKeys(rawKeys);
    if (apiKeys.length > 0) {
      try {
        log('Đang tạo bản tóm tắt AI cho bản vá mới...');
        const aiSummary = await gemini.analyzePatchNotes({
          apiKeys,
          patchNotesText: freshPatchAnalysis.patchNotes?.fullText || '',
          patchTitle: freshPatchAnalysis.patchNotes?.title || '',
          liveReport: freshPatchAnalysis,
          gameContext: {
            setName: gameData.setName || 'TFT',
            patch: freshPatchAnalysis.patch || gameData.patch || 'mới nhất',
          },
        });
        freshPatchAnalysis.aiSummary = aiSummary;
        freshPatchAnalysis.aiUpdatedAt = new Date().toISOString();
        log('Đã tạo thành công bản tóm tắt AI cho bản vá mới!');
      } catch (err) {
        log(`Bỏ qua tạo AI bản vá (sẽ thử lại kỳ sau): ${err?.message || err}`);
        if (prevPatch?.aiSummary) {
          freshPatchAnalysis.aiSummary = prevPatch.aiSummary;
          freshPatchAnalysis.aiUpdatedAt = prevPatch.aiUpdatedAt || null;
        }
      }
    } else if (prevPatch?.aiSummary) {
      freshPatchAnalysis.aiSummary = prevPatch.aiSummary;
      freshPatchAnalysis.aiUpdatedAt = prevPatch.aiUpdatedAt || null;
    } else {
      log('Không có GEMINI_API_KEY trong môi trường — bỏ qua tóm tắt AI tự động cho bản vá.');
    }
  }

  // Kéo Radar Thách Đấu công khai (VN2 / KR / NA1) + Xếp hạng Lõi + làm mới Watchlist mẫu
  log('Đang kéo dữ liệu Radar Thách Đấu công khai (MetaTFT Public API)...');
  let freshChallenger = prevBundle?.challengerTrack || null;
  try {
    const radarSnap = await challengerTrack.fetchAllRegionsRadar({
      regions: challengerTrack.RADAR_REGIONS,
      days: 2,
      topLimit: 20,
      gameData,
      comps: freshMetaComps,
    });
    const seedWatchlist = Array.isArray(prevBundle?.challengerTrack?.watchlist)
      ? prevBundle.challengerTrack.watchlist
      : [];
    const refreshedWatchlist = [];
    for (const w of seedWatchlist.slice(0, 8)) {
      if (!w?.riotId) continue;
      try {
        const updatedP = await challengerTrack.fetchPublicPlayerProfile({
          riotId: w.riotId,
          region: w.region || 'VN2',
          count: 15,
          gameData,
          comps: freshMetaComps,
        });
        refreshedWatchlist.push(updatedP);
      } catch {
        refreshedWatchlist.push(w);
      }
    }
    freshChallenger = {
      updatedAt: radarSnap.updatedAt,
      patch: gameData.patch || radarSnap.patch || '',
      source: radarSnap.source || 'MetaTFT Public API',
      radarByRegion: Object.keys(radarSnap.radarByRegion || {}).length
        ? radarSnap.radarByRegion
        : (prevBundle?.challengerTrack?.radarByRegion || {}),
      augmentTiers: radarSnap.augmentTiers?.length
        ? radarSnap.augmentTiers
        : (prevBundle?.challengerTrack?.augmentTiers || []),
      watchlist: refreshedWatchlist.length ? refreshedWatchlist : seedWatchlist,
    };
  } catch (err) {
    log(`Cảnh báo: không làm mới được Radar Thách Đấu kỳ này (${err?.message || err}). Giữ bản cũ.`);
  }

  return {
    gameData,
    itemStats: freshItemStats,
    unitStats: freshUnitStats,
    metaComps: freshMetaComps,
    patchAnalysis: freshPatchAnalysis,
    challengerTrack: freshChallenger,
  };
}

async function main() {
  const prevBundle = loadCurrentFallbackBundle();
  const prevHash = computeDataHash(prevBundle);

  const freshBundle = await fetchAllFreshGameData(prevBundle);
  const freshHash = computeDataHash(freshBundle);
  const patchLabel = String(freshBundle.gameData.patch || freshBundle.patchAnalysis.patch || 'latest').trim();

  const dataChanged = freshHash !== prevHash;
  log(`Bản vá hiện tại: ${patchLabel} | Có dữ liệu mới: ${dataChanged ? 'CÓ' : 'KHÔNG'} | Ép cập nhật: ${FORCE_UPDATE ? 'CÓ' : 'KHÔNG'}`);

  setGitHubOutput('patch_label', patchLabel);

  if (!dataChanged && !FORCE_UPDATE) {
    log('Dữ liệu game, meta và Thách Đấu không thay đổi so với lần trước. Dừng lại gọn gàng.');
    setGitHubOutput('data_changed', 'false');
    return;
  }

  writeFallbackBundle(freshBundle);
  scanDirectoryForLeaks(PUBLIC_DIR);

  log(`Đã cập nhật 6 tệp dữ liệu mới vào public/fallback-data/ (Bản vá ${patchLabel}).`);
  setGitHubOutput('data_changed', 'true');
}

main().catch((err) => {
  console.error('[TFT Cloud Sync] LỖI:', err && err.stack ? err.stack : err);
  process.exit(1);
});
