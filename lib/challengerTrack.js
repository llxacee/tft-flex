const storage = require('./storage');
const riotApi = require('./riotApi');

const MATCH_CACHE_BATCH_SIZE = 5;
const DEFAULT_RADAR_REGIONS = ['VN2', 'KR', 'NA1'];

function normalizeRegion(region) {
  return riotApi.normalizePlatformKey(region);
}

function isPlaceholderItem(id) {
  return !id || /CHANGEME/i.test(String(id));
}

function compactMatchDetail(rawMatch, region) {
  const info = rawMatch?.info || {};
  const matchId = rawMatch?.metadata?.match_id || '';
  if (!matchId) return null;
  return {
    matchId,
    region: normalizeRegion(region),
    gameDatetime: Number(info.game_datetime) || 0,
    gameLength: Math.round(Number(info.game_length) || 0),
    queueId: Number(info.queue_id) || 0,
    tftSetNumber: Number(info.tft_set_number) || 0,
    cachedAt: Date.now(),
    participants: (Array.isArray(info.participants) ? info.participants : []).map((p) => ({
      puuid: p.puuid || '',
      riotIdGameName: p.riotIdGameName || '',
      riotIdTagline: p.riotIdTagline || '',
      placement: Number(p.placement) || 8,
      level: Number(p.level) || 7,
      lastRound: Number(p.last_round) || 0,
      goldLeft: Number(p.gold_left) || 0,
      augments: Array.isArray(p.augments) ? p.augments.filter((a) => a && !isPlaceholderItem(a)) : [],
      traits: (Array.isArray(p.traits) ? p.traits : [])
        .filter((t) => Number(t.tier_current) > 0)
        .map((t) => ({
          name: t.name,
          num_units: Number(t.num_units) || 0,
          tier_current: Number(t.tier_current) || 0,
          style: Number(t.style) || 0,
        })),
      units: (Array.isArray(p.units) ? p.units : []).map((u) => ({
        character_id: u.character_id,
        tier: Number(u.tier) || 1,
        rarity: Number(u.rarity) || 0,
        itemNames: (Array.isArray(u.itemNames) ? u.itemNames : [])
          .filter((id) => !isPlaceholderItem(id))
          .slice(0, 3),
      })),
    })),
  };
}

const compactRawMatch = compactMatchDetail;

function harvestRiotIdsFromMatch(cachedMatch, puuidToRiotId) {
  if (!cachedMatch || !Array.isArray(cachedMatch.participants) || !puuidToRiotId) return;
  for (const p of cachedMatch.participants) {
    if (!p?.puuid) continue;
    const gn = String(p.riotIdGameName || '').trim();
    const tl = String(p.riotIdTagline || '').trim();
    if (gn && tl) {
      puuidToRiotId[p.puuid] = `${gn}#${tl}`;
    }
  }
}

function buildKeyStatusFromError(err) {
  const now = new Date().toISOString();
  if (err?.code === 'key_expired' || err?.status === 401 || err?.status === 403) {
    return {
      status: 'expired',
      message: err.message || 'Riot API Key đã hết hạn (401/403). Hãy tạo lại mã mới.',
      lastCheckedAt: now,
      retryAfterSec: 0,
    };
  }
  if (err?.code === 'rate_limit' || err?.status === 429) {
    return {
      status: 'rate_limited',
      message: err.message || 'Đang chạm giới hạn tốc độ Riot (429).',
      lastCheckedAt: now,
      retryAfterSec: Number(err.retryAfterSec) || 10,
    };
  }
  if (err?.code === 'missing_key') {
    return {
      status: 'missing',
      message: err.message || 'Chưa nhập mã kết nối Riot (RGAPI-...).',
      lastCheckedAt: now,
      retryAfterSec: 0,
    };
  }
  return null;
}

function resolveParticipantBoard(participant, maps, comps) {
  const { resolveChamp, resolveItem, resolveTrait, resolveAugment } = maps;

  const units = (participant.units || [])
    .map((u) => {
      const ch = resolveChamp(u.character_id);
      const items = (u.itemNames || [])
        .filter((id) => !isPlaceholderItem(id))
        .map((id) => {
          const it = resolveItem(id);
          return {
            apiName: it?.apiName || id,
            name: it?.name || String(id).replace(/^(DA_|TFT\d*_Item_|TFT_Item_)/i, ''),
            iconPath: it?.iconPath || '',
          };
        })
        .slice(0, 3);
      return {
        characterId: u.character_id,
        apiName: ch?.apiName || u.character_id,
        name: ch?.name || String(u.character_id || '').replace(/^(DA_|TFT\d*_)/i, ''),
        cost: ch?.cost || Math.max(1, (Number(u.rarity) || 0) + 1),
        tier: Number(u.tier) || 1,
        iconPath: ch?.iconPath || '',
        items,
      };
    })
    .sort((a, b) => b.items.length - a.items.length || b.cost - a.cost || b.tier - a.tier);

  const activeTraits = (participant.traits || [])
    .filter((t) => Number(t.tier_current) > 0)
    .map((t) => {
      const tr = resolveTrait(t.name);
      return {
        apiName: tr?.apiName || t.name,
        name: tr?.name || String(t.name || '').replace(/^(DA_|TFT\d*_)/i, ''),
        numUnits: Number(t.num_units) || 0,
        tierCurrent: Number(t.tier_current) || 1,
        style: Number(t.style) || 1,
        tierKey: riotApi.styleToTierKey(t.style),
        iconPath: tr?.iconPath || '',
      };
    })
    .sort((a, b) => b.style - a.style || b.numUnits - a.numUnits);

  const augments = (participant.augments || [])
    .filter((id) => !isPlaceholderItem(id))
    .map((id) => {
      const aug = resolveAugment(id);
      return {
        apiName: aug?.apiName || id,
        name: aug?.name || String(id).replace(/^(DA_|TFT\d*_Augment_)/i, ''),
        rarityVi: aug?.rarityVi || '',
        iconPath: aug?.iconPath || '',
      };
    });

  const { matchedComp, compName } = riotApi.detectComp(units, activeTraits, comps);

  return {
    placement: Number(participant.placement) || 8,
    level: Number(participant.level) || 7,
    lastRound: Number(participant.lastRound ?? participant.last_round) || 0,
    units,
    activeTraits,
    augments,
    matchedComp,
    compName,
  };
}

function finalizeRates(acc) {
  const count = acc.count || 0;
  if (!count) return { count: 0, avp: 0, top4Rate: 0, winRate: 0 };
  return {
    count,
    avp: Number((acc.sumPlacement / count).toFixed(2)),
    top4Rate: Number(((acc.top4Count / count) * 100).toFixed(1)),
    winRate: Number(((acc.winCount / count) * 100).toFixed(1)),
  };
}

function aggregateRadarStats({ matchesList, topEntries, puuidToRiotId, gameData, comps }) {
  const maps = riotApi.buildLookupMaps(gameData);
  const componentSet = new Set((gameData?.components || []).map((c) => c.apiName));
  const topPuuidSet = new Set(topEntries.map((e) => e.puuid));

  const compMap = new Map();
  const itemMap = new Map();
  const augMap = new Map();
  const playerGamesCount = new Map();

  let boardsAnalyzed = 0;

  for (const match of matchesList) {
    if (!match || !Array.isArray(match.participants)) continue;
    for (const p of match.participants) {
      if (!topPuuidSet.has(p.puuid)) continue;
      boardsAnalyzed += 1;
      playerGamesCount.set(p.puuid, (playerGamesCount.get(p.puuid) || 0) + 1);

      const board = resolveParticipantBoard(p, maps, comps);
      const placement = board.placement;
      const isTop4 = placement <= 4 ? 1 : 0;
      const isWin = placement === 1 ? 1 : 0;

      // 1. Aggregate Comp
      const compKey = board.matchedComp?.id
        ? `comp:${board.matchedComp.id}`
        : `gen:${board.compName.toLowerCase()}`;
      let compAcc = compMap.get(compKey);
      if (!compAcc) {
        compAcc = {
          key: compKey,
          compId: board.matchedComp?.id || null,
          name: board.compName,
          count: 0,
          sumPlacement: 0,
          top4Count: 0,
          winCount: 0,
          unitFreq: new Map(),
          traitFreq: new Map(),
          itemFreq: new Map(),
        };
        compMap.set(compKey, compAcc);
      }
      compAcc.count += 1;
      compAcc.sumPlacement += placement;
      compAcc.top4Count += isTop4;
      compAcc.winCount += isWin;

      for (const u of board.units) {
        const uKey = u.apiName;
        let uEntry = compAcc.unitFreq.get(uKey);
        if (!uEntry) {
          uEntry = { apiName: u.apiName, name: u.name, cost: u.cost, iconPath: u.iconPath, count: 0, carried: 0 };
          compAcc.unitFreq.set(uKey, uEntry);
        }
        uEntry.count += 1;
        if (u.items.length >= 2) uEntry.carried += 1;

        for (const it of u.items) {
          if (isPlaceholderItem(it.apiName) || componentSet.has(it.apiName)) continue;
          let cIt = compAcc.itemFreq.get(it.apiName);
          if (!cIt) {
            cIt = { apiName: it.apiName, name: it.name, iconPath: it.iconPath, count: 0 };
            compAcc.itemFreq.set(it.apiName, cIt);
          }
          cIt.count += 1;
        }
      }

      for (const tr of board.activeTraits.slice(0, 4)) {
        let tEntry = compAcc.traitFreq.get(tr.apiName);
        if (!tEntry) {
          tEntry = { apiName: tr.apiName, name: tr.name, iconPath: tr.iconPath, count: 0, sumUnits: 0 };
          compAcc.traitFreq.set(tr.apiName, tEntry);
        }
        tEntry.count += 1;
        tEntry.sumUnits += tr.numUnits;
      }

      // 2. Aggregate Items (deduplicate per board so multi-slam counts once per game for placement stats, or count total equipped)
      const seenItemsOnBoard = new Set();
      for (const u of board.units) {
        for (const it of u.items) {
          if (isPlaceholderItem(it.apiName) || componentSet.has(it.apiName)) continue;
          let itAcc = itemMap.get(it.apiName);
          if (!itAcc) {
            itAcc = {
              apiName: it.apiName,
              name: it.name,
              iconPath: it.iconPath,
              count: 0,
              sumPlacement: 0,
              top4Count: 0,
              winCount: 0,
            };
            itemMap.set(it.apiName, itAcc);
          }
          if (!seenItemsOnBoard.has(it.apiName)) {
            seenItemsOnBoard.add(it.apiName);
            itAcc.count += 1;
            itAcc.sumPlacement += placement;
            itAcc.top4Count += isTop4;
            itAcc.winCount += isWin;
          }
        }
      }

      // 3. Aggregate Augments
      for (const aug of board.augments) {
        if (isPlaceholderItem(aug.apiName)) continue;
        let augAcc = augMap.get(aug.apiName);
        if (!augAcc) {
          augAcc = {
            apiName: aug.apiName,
            name: aug.name,
            rarityVi: aug.rarityVi,
            iconPath: aug.iconPath,
            count: 0,
            sumPlacement: 0,
            top4Count: 0,
            winCount: 0,
          };
          augMap.set(aug.apiName, augAcc);
        }
        augAcc.count += 1;
        augAcc.sumPlacement += placement;
        augAcc.top4Count += isTop4;
        augAcc.winCount += isWin;
      }
    }
  }

  const topComps = Array.from(compMap.values())
    .map((c) => {
      const rates = finalizeRates(c);
      const coreUnits = Array.from(c.unitFreq.values())
        .sort((a, b) => b.count - a.count || b.carried - a.carried || b.cost - a.cost)
        .slice(0, 8)
        .map(({ apiName, name, cost, iconPath, count, carried }) => ({
          apiName,
          name,
          cost,
          iconPath,
          pickRate: Math.round((count / c.count) * 100),
          isCarry: carried / Math.max(1, count) >= 0.4,
        }));
      const coreTraits = Array.from(c.traitFreq.values())
        .sort((a, b) => b.count - a.count || b.sumUnits - a.sumUnits)
        .slice(0, 4)
        .map((t) => ({
          apiName: t.apiName,
          name: t.name,
          iconPath: t.iconPath,
          avgUnits: Math.round(t.sumUnits / Math.max(1, t.count)),
        }));
      const topItems = Array.from(c.itemFreq.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 4)
        .map((it) => ({ apiName: it.apiName, name: it.name, iconPath: it.iconPath, count: it.count }));
      return {
        key: c.key,
        compId: c.compId,
        name: c.name,
        ...rates,
        coreUnits,
        coreTraits,
        topItems,
      };
    })
    .sort((a, b) => {
      const aMulti = a.count >= 2 ? 1 : 0;
      const bMulti = b.count >= 2 ? 1 : 0;
      if (aMulti !== bMulti) return bMulti - aMulti;
      return b.count - a.count || a.avp - b.avp;
    })
    .slice(0, 12);

  const topItems = Array.from(itemMap.values())
    .map((it) => ({
      apiName: it.apiName,
      name: it.name,
      iconPath: it.iconPath,
      ...finalizeRates(it),
    }))
    .sort((a, b) => b.count - a.count || a.avp - b.avp)
    .slice(0, 20);

  const topAugments = Array.from(augMap.values())
    .map((a) => ({
      apiName: a.apiName,
      name: a.name,
      rarityVi: a.rarityVi,
      iconPath: a.iconPath,
      ...finalizeRates(a),
    }))
    .sort((a, b) => b.count - a.count || a.avp - b.avp)
    .slice(0, 20);

  const topPlayers = topEntries.map((e) => {
    const tier = e.tier || 'CHALLENGER';
    const tierVi = e.tierVi || riotApi.translateRankTier(tier) || 'Thách Đấu';
    return {
      rankIndex: e.rankIndex,
      puuid: e.puuid,
      riotId: puuidToRiotId[e.puuid] || `${tierVi} #${e.rankIndex}`,
      tier,
      tierVi,
      lp: e.lp,
      wins: e.wins,
      losses: e.losses,
      gamesInWindow: playerGamesCount.get(e.puuid) || 0,
    };
  });

  return {
    boardsAnalyzed,
    topPlayers,
    topComps,
    topItems,
    topAugments,
  };
}

function aggregateRadarMatches({
  region = 'VN2',
  windowHours = 48,
  topPlayers = [],
  matches = [],
  gameData,
  metaComps = [],
  comps = [],
  cachedHits = 0,
  apiCalls = 0,
  puuidToRiotId = {},
}) {
  const normRegion = normalizeRegion(region);
  const clampedHours = Math.min(72, Math.max(12, Number(windowHours) || 48));
  const effectiveComps =
    Array.isArray(metaComps) && metaComps.length
      ? metaComps
      : Array.isArray(comps)
        ? comps
        : [];

  const nameMap = { ...(puuidToRiotId && typeof puuidToRiotId === 'object' ? puuidToRiotId : {}) };
  const topEntries = (Array.isArray(topPlayers) ? topPlayers : [])
    .filter((p) => p && p.puuid)
    .map((p, idx) => {
      if (p.riotId && String(p.riotId).includes('#') && !nameMap[p.puuid]) {
        nameMap[p.puuid] = String(p.riotId).trim();
      }
      const tier = p.tier || 'CHALLENGER';
      return {
        rankIndex: Number(p.rankIndex) || idx + 1,
        puuid: p.puuid,
        tier,
        tierVi: p.tierVi || riotApi.translateRankTier(tier) || 'Thách Đấu',
        lp: Number(p.lp ?? p.leaguePoints) || 0,
        wins: Number(p.wins) || 0,
        losses: Number(p.losses) || 0,
      };
    });

  const seenMatchIds = new Set();
  const rankedMatches = [];
  for (const m of Array.isArray(matches) ? matches : []) {
    if (!m || !Array.isArray(m.participants)) continue;
    const mid = m.matchId || '';
    if (mid && seenMatchIds.has(mid)) continue;
    if (mid) seenMatchIds.add(mid);
    harvestRiotIdsFromMatch(m, nameMap);
    if (!m.queueId || Number(m.queueId) === 1100) {
      rankedMatches.push(m);
    }
  }

  const agg = aggregateRadarStats({
    matchesList: rankedMatches,
    topEntries,
    puuidToRiotId: nameMap,
    gameData,
    comps: effectiveComps,
  });

  return {
    region: normRegion,
    scannedAt: new Date().toISOString(),
    windowHours: clampedHours,
    playersScanned: topEntries.length,
    matchesAnalyzed: rankedMatches.length,
    boardsAnalyzed: agg.boardsAnalyzed,
    cachedHits: Number(cachedHits) || 0,
    apiCalls: Number(apiCalls) || 0,
    topPlayers: agg.topPlayers,
    topComps: agg.topComps,
    topItems: agg.topItems,
    topAugments: agg.topAugments,
  };
}

async function scanChallengerRadar({
  apiKey,
  region = 'VN2',
  topCount = 15,
  windowHours = 48,
  matchesPerPlayer = 6,
  gameData,
  comps = [],
  onProgress = null,
  shouldCancel = null,
}) {
  const normRegion = normalizeRegion(region);
  const clampedTop = Math.min(20, Math.max(5, Number(topCount) || 15));
  const clampedHours = Math.min(72, Math.max(12, Number(windowHours) || 48));
  const clampedPerPlayer = Math.min(12, Math.max(3, Number(matchesPerPlayer) || 6));
  const startTimeSec = Math.floor((Date.now() - clampedHours * 3600 * 1000) / 1000);

  const track = storage.getChallengerTrack();
  const matchCache = storage.getMatchCache();
  let unsavedMatches = 0;
  let apiCalls = 0;
  let cachedHits = 0;

  const report = (patch) => {
    if (typeof onProgress === 'function') {
      onProgress({
        region: normRegion,
        apiCalls,
        cachedHits,
        ...patch,
      });
    }
  };

  const checkCancelled = () => {
    if (typeof shouldCancel === 'function' && shouldCancel()) {
      const err = new Error('Đã dừng quét Radar theo yêu cầu.');
      err.code = 'scan_cancelled';
      throw err;
    }
  };

  try {
    checkCancelled();
    report({ stage: 'league', message: `Đang lấy Top ${clampedTop} BXH (${normRegion})...`, done: 0, total: clampedTop });
    const league = await riotApi.fetchChallengerLeague({ apiKey, region: normRegion, limit: clampedTop });
    apiCalls += 1;
    const topEntries = league.entries || [];
    if (!topEntries.length) {
      throw new Error(`Không tìm thấy danh sách xếp hạng cao cho máy chủ ${normRegion}.`);
    }

    const matchIdSet = new Set();
    for (let i = 0; i < topEntries.length; i++) {
      checkCancelled();
      const entry = topEntries[i];
      report({
        stage: 'match_ids',
        message: `Đang lấy danh sách trận (${i + 1}/${topEntries.length})...`,
        done: i,
        total: topEntries.length,
      });
      const ids = await riotApi.fetchMatchIdsByPuuid({
        apiKey,
        puuid: entry.puuid,
        region: normRegion,
        count: clampedPerPlayer,
        startTimeSec,
      });
      apiCalls += 1;
      for (const id of ids) {
        if (id) matchIdSet.add(id);
      }
    }

    const uniqueMatchIds = Array.from(matchIdSet);
    const collectedMatches = [];

    for (let i = 0; i < uniqueMatchIds.length; i++) {
      checkCancelled();
      const matchId = uniqueMatchIds[i];
      report({
        stage: 'matches',
        message: `Đang tải & phân tích trận (${i + 1}/${uniqueMatchIds.length}, cache: ${cachedHits})...`,
        done: i,
        total: uniqueMatchIds.length,
      });

      let cached = matchCache.matches[matchId];
      if (cached && Array.isArray(cached.participants)) {
        cachedHits += 1;
      } else {
        const raw = await riotApi.fetchMatchDetail({ apiKey, matchId, region: normRegion });
        apiCalls += 1;
        cached = compactRawMatch(raw, normRegion);
        if (cached) {
          matchCache.matches[matchId] = cached;
          unsavedMatches += 1;
          if (unsavedMatches >= MATCH_CACHE_BATCH_SIZE) {
            storage.saveMatchCache(matchCache);
            unsavedMatches = 0;
          }
        }
      }

      if (cached) {
        harvestRiotIdsFromMatch(cached, track.puuidToRiotId);
        if (!cached.queueId || cached.queueId === 1100) {
          collectedMatches.push(cached);
        }
      }
    }

    // Fallback lookup only for Top players still missing Riot ID in puuidToRiotId cache
    const missingNameEntries = topEntries.filter((e) => !track.puuidToRiotId[e.puuid]);
    for (let i = 0; i < missingNameEntries.length; i++) {
      checkCancelled();
      const entry = missingNameEntries[i];
      report({
        stage: 'names',
        message: `Đang bổ sung tên tuyển thủ (${i + 1}/${missingNameEntries.length})...`,
        done: i,
        total: missingNameEntries.length,
      });
      try {
        const acc = await riotApi.lookupAccountByPuuid({ apiKey, puuid: entry.puuid, region: normRegion });
        apiCalls += 1;
        if (acc.riotId) {
          track.puuidToRiotId[entry.puuid] = acc.riotId;
        }
      } catch (err) {
        if (err?.code === 'key_expired' || err?.code === 'rate_limit') throw err;
      }
    }

    const radarResult = aggregateRadarMatches({
      region: normRegion,
      windowHours: clampedHours,
      topPlayers: topEntries,
      matches: collectedMatches,
      gameData,
      metaComps: comps,
      cachedHits,
      apiCalls,
      puuidToRiotId: track.puuidToRiotId,
    });

    track.updatedAt = radarResult.scannedAt;
    if (gameData?.patch) track.patch = gameData.patch;
    track.radarByRegion[normRegion] = radarResult;
    track.keyStatus = {
      status: 'valid',
      message: 'Riot API Key đang hoạt động tốt.',
      lastCheckedAt: radarResult.scannedAt,
      retryAfterSec: 0,
    };

    if (unsavedMatches > 0) {
      storage.saveMatchCache(matchCache);
      unsavedMatches = 0;
    }
    const savedTrack = storage.saveChallengerTrack(track);
    storage.exportChallengerFallback(savedTrack);

    report({
      stage: 'done',
      message: `Hoàn tất quét Top ${topEntries.length} (${normRegion}): ${collectedMatches.length} trận.`,
      done: uniqueMatchIds.length,
      total: uniqueMatchIds.length,
    });

    return {
      ok: true,
      radar: radarResult,
      cachedMatchCount: Object.keys(matchCache.matches).length,
      keyStatus: savedTrack.keyStatus,
    };
  } catch (err) {
    const keyErrStatus = buildKeyStatusFromError(err);
    if (keyErrStatus) track.keyStatus = keyErrStatus;
    throw err;
  } finally {
    if (unsavedMatches > 0) {
      try {
        storage.saveMatchCache(matchCache);
      } catch {}
    }
    try {
      storage.saveChallengerTrack(track);
    } catch {}
  }
}

function summarizeWatchlistPlayerMatches({ profile, matchesList, gameData, comps }) {
  const maps = riotApi.buildLookupMaps(gameData);
  const recentMatches = [];
  const compCounter = new Map();
  let sumPlacement = 0;
  let top4Count = 0;
  let winCount = 0;

  for (const match of matchesList) {
    const p = (match?.participants || []).find((x) => x.puuid === profile.puuid);
    if (!p) continue;
    const board = resolveParticipantBoard(p, maps, comps);
    const placement = board.placement;
    sumPlacement += placement;
    if (placement <= 4) top4Count += 1;
    if (placement === 1) winCount += 1;

    const cKey = board.matchedComp?.id
      ? `comp:${board.matchedComp.id}`
      : `gen:${board.compName.toLowerCase()}`;
    let cAcc = compCounter.get(cKey);
    if (!cAcc) {
      cAcc = {
        compId: board.matchedComp?.id || null,
        name: board.compName,
        count: 0,
        sumPlacement: 0,
        top4Count: 0,
      };
      compCounter.set(cKey, cAcc);
    }
    cAcc.count += 1;
    cAcc.sumPlacement += placement;
    if (placement <= 4) cAcc.top4Count += 1;

    const queueId = Number(match.queueId) || 0;
    const mode = queueId === 1100 ? 'Rank' : queueId === 1160 ? 'Cặp Đôi' : 'Thường';

    recentMatches.push({
      matchId: match.matchId,
      gameDatetime: match.gameDatetime ? new Date(match.gameDatetime).toISOString() : null,
      queueId,
      mode,
      placement,
      level: board.level,
      lastRound: board.lastRound,
      lastRoundLabel: riotApi.roundNumberToStage(board.lastRound),
      compId: board.matchedComp?.id || null,
      compName: board.compName,
      traits: board.activeTraits.slice(0, 5),
      augments: board.augments,
      units: board.units,
    });
  }

  recentMatches.sort((a, b) => Date.parse(b.gameDatetime || 0) - Date.parse(a.gameDatetime || 0));

  const games = recentMatches.length;
  const favoriteComps = Array.from(compCounter.values())
    .map((c) => ({
      compId: c.compId,
      name: c.name,
      count: c.count,
      avp: Number((c.sumPlacement / c.count).toFixed(2)),
      top4Rate: Number(((c.top4Count / c.count) * 100).toFixed(1)),
    }))
    .sort((a, b) => b.count - a.count || a.avp - b.avp)
    .slice(0, 4);

  return {
    id: `${profile.region}:${profile.puuid}`,
    region: profile.region,
    riotId: profile.riotId,
    puuid: profile.puuid,
    rankText: profile.rankText || 'Chưa xếp hạng',
    lp: Number(profile.lp) || 0,
    wins: Number(profile.wins) || 0,
    losses: Number(profile.losses) || 0,
    lastSyncedAt: new Date().toISOString(),
    stats: {
      games,
      avp: games ? Number((sumPlacement / games).toFixed(2)) : 0,
      top4Rate: games ? Number(((top4Count / games) * 100).toFixed(1)) : 0,
      winRate: games ? Number(((winCount / games) * 100).toFixed(1)) : 0,
      favoriteComps,
    },
    recentMatches,
  };
}

async function syncWatchlistPlayer({
  apiKey,
  riotId,
  region = 'VN2',
  count = 15,
  gameData,
  comps = [],
}) {
  const normRegion = normalizeRegion(region);
  const clampedCount = Math.min(20, Math.max(5, Number(count) || 15));
  const track = storage.getChallengerTrack();
  const matchCache = storage.getMatchCache();
  let unsavedMatches = 0;

  try {
    // Lookup profile + rankText/lp via Riot Account + League by-puuid (works for players outside Top 20)
    const profile = await riotApi.lookupRiotProfile({
      apiKey,
      riotId,
      region: normRegion,
      throttled: true,
    });
    track.puuidToRiotId[profile.puuid] = profile.riotId;

    const matchIds = await riotApi.fetchMatchIdsByPuuid({
      apiKey,
      puuid: profile.puuid,
      region: normRegion,
      count: clampedCount,
    });

    const playerMatches = [];
    for (const matchId of matchIds) {
      let cached = matchCache.matches[matchId];
      if (!cached || !Array.isArray(cached.participants)) {
        const raw = await riotApi.fetchMatchDetail({ apiKey, matchId, region: normRegion });
        cached = compactRawMatch(raw, normRegion);
        if (cached) {
          matchCache.matches[matchId] = cached;
          unsavedMatches += 1;
          if (unsavedMatches >= MATCH_CACHE_BATCH_SIZE) {
            storage.saveMatchCache(matchCache);
            unsavedMatches = 0;
          }
        }
      }
      if (cached) {
        harvestRiotIdsFromMatch(cached, track.puuidToRiotId);
        playerMatches.push(cached);
      }
    }

    const playerEntry = summarizeWatchlistPlayerMatches({
      profile,
      matchesList: playerMatches,
      gameData,
      comps,
    });

    const idx = track.watchlist.findIndex((w) => w.id === playerEntry.id || w.puuid === playerEntry.puuid);
    if (idx >= 0) {
      track.watchlist[idx] = playerEntry;
    } else {
      track.watchlist.unshift(playerEntry);
    }

    track.updatedAt = new Date().toISOString();
    if (gameData?.patch) track.patch = gameData.patch;
    track.keyStatus = {
      status: 'valid',
      message: 'Riot API Key đang hoạt động tốt.',
      lastCheckedAt: track.updatedAt,
      retryAfterSec: 0,
    };

    if (unsavedMatches > 0) {
      storage.saveMatchCache(matchCache);
      unsavedMatches = 0;
    }
    const savedTrack = storage.saveChallengerTrack(track);
    storage.exportChallengerFallback(savedTrack);

    return {
      ok: true,
      player: playerEntry,
      watchlist: savedTrack.watchlist,
      cachedMatchCount: Object.keys(matchCache.matches).length,
      keyStatus: savedTrack.keyStatus,
    };
  } catch (err) {
    const keyErrStatus = buildKeyStatusFromError(err);
    if (keyErrStatus) track.keyStatus = keyErrStatus;
    throw err;
  } finally {
    if (unsavedMatches > 0) {
      try {
        storage.saveMatchCache(matchCache);
      } catch {}
    }
    try {
      storage.saveChallengerTrack(track);
    } catch {}
  }
}

async function syncAllWatchlist({ apiKey, count = 15, gameData, comps = [] }) {
  const track = storage.getChallengerTrack();
  const currentList = Array.isArray(track.watchlist) ? [...track.watchlist] : [];
  const results = [];
  for (const item of currentList) {
    if (!item?.riotId) continue;
    const res = await syncWatchlistPlayer({
      apiKey,
      riotId: item.riotId,
      region: item.region || 'VN2',
      count,
      gameData,
      comps,
    });
    if (res?.player) results.push(res.player);
  }
  const latestTrack = storage.getChallengerTrack();
  return {
    ok: true,
    syncedCount: results.length,
    watchlist: latestTrack.watchlist,
    keyStatus: latestTrack.keyStatus,
  };
}

function removeWatchlistPlayer(playerId) {
  const track = storage.getChallengerTrack();
  const targetId = String(playerId || '').trim();
  const before = track.watchlist.length;
  track.watchlist = track.watchlist.filter(
    (w) => w.id !== targetId && w.puuid !== targetId && w.riotId !== targetId
  );
  if (track.watchlist.length !== before) {
    track.updatedAt = new Date().toISOString();
    const saved = storage.saveChallengerTrack(track);
    storage.exportChallengerFallback(saved);
    return { ok: true, removed: true, watchlist: saved.watchlist };
  }
  return { ok: true, removed: false, watchlist: track.watchlist };
}

module.exports = {
  DEFAULT_RADAR_REGIONS,
  normalizeRegion,
  compactMatchDetail,
  aggregateRadarMatches,
  scanChallengerRadar,
  syncWatchlistPlayer,
  syncAllWatchlist,
  removeWatchlistPlayer,
};
