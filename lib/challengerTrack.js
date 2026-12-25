'use strict';

const storage = require('./storage');

const RADAR_REGIONS = ['VN2', 'KR', 'NA1'];
const WATCHLIST_REGIONS = ['VN2', 'KR', 'NA1', 'SG2', 'TW2', 'JP1', 'OC1', 'EUW1'];
const TACTICS_REGION_MAP = {
  VN2: 'vn',
  KR: 'kr',
  NA1: 'na',
  SG2: 'sg',
  TW2: 'tw',
  JP1: 'jp',
  OC1: 'oce',
  EUW1: 'euw',
};

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function normalizeRegion(region) {
  const clean = String(region || 'VN2').trim().toUpperCase();
  const alias = {
    VN: 'VN2',
    VN2: 'VN2',
    KR: 'KR',
    NA: 'NA1',
    NA1: 'NA1',
    SG: 'SG2',
    SG2: 'SG2',
    SEA: 'SG2',
    TW: 'TW2',
    TW2: 'TW2',
    JP: 'JP1',
    JP1: 'JP1',
    OCE: 'OC1',
    OC1: 'OC1',
    EUW: 'EUW1',
    EUW1: 'EUW1',
  };
  return alias[clean] || 'VN2';
}

function isPlaceholderItem(id) {
  return !id || /CHANGEME/i.test(String(id));
}

function parseRiotId(raw) {
  const clean = String(raw || '').trim();
  const idx = clean.lastIndexOf('#');
  if (idx <= 0 || idx >= clean.length - 1) {
    throw new Error('Riot ID không hợp lệ. Vui lòng nhập đúng dạng TênInGame#Tag (ví dụ: YBY1#YBY2).');
  }
  const gameName = clean.slice(0, idx).trim();
  const tagLine = clean.slice(idx + 1).trim();
  if (!gameName || !tagLine) {
    throw new Error('Riot ID thiếu Tên hoặc Tag sau dấu #.');
  }
  return { gameName, tagLine, riotId: `${gameName}#${tagLine}` };
}

function translateRankText(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'Chưa xếp hạng';
  const map = {
    CHALLENGER: 'Thách Đấu',
    GRANDMASTER: 'Đại Cao Thủ',
    MASTER: 'Cao Thủ',
    DIAMOND: 'Kim Cương',
    EMERALD: 'Lục Bảo',
    PLATINUM: 'Bạch Kim',
    GOLD: 'Vàng',
    SILVER: 'Bạc',
    BRONZE: 'Đồng',
    IRON: 'Sắt',
  };
  let tier = 'UNRANKED';
  let tierVi = s;
  for (const [en, vi] of Object.entries(map)) {
    if (new RegExp(`^${en}\\b`, 'i').test(s)) {
      tier = en;
      tierVi = vi;
      break;
    }
  }
  const lpMatch = s.match(/(\d+)\s*LP/i);
  const lp = lpMatch ? Number(lpMatch[1]) : 0;
  return lpMatch ? `${tierVi} ${lp} LP` : tierVi === s ? s : tierVi;
}

function extractTierAndLp(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^(CHALLENGER|GRANDMASTER|MASTER|DIAMOND|EMERALD|PLATINUM|GOLD|SILVER|BRONZE|IRON)\b/i);
  const tier = m ? m[1].toUpperCase() : 'CHALLENGER';
  const lpMatch = s.match(/(\d+)\s*LP/i);
  const lp = lpMatch ? Number(lpMatch[1]) : 0;
  return { tier, lp, rankText: translateRankText(s) };
}

function roundNumberToStage(roundNum) {
  const r = Number(roundNum) || 0;
  if (r <= 0) return '—';
  if (r <= 4) return `1-${r}`;
  const adjusted = r - 4;
  const stage = Math.floor((adjusted - 1) / 7) + 2;
  const sub = ((adjusted - 1) % 7) + 1;
  return `${stage}-${sub}`;
}

function styleNumToTierKey(style) {
  const n = Number(style) || 0;
  if (n >= 4) return 'prismatic';
  if (n === 3) return 'gold';
  if (n === 2) return 'silver';
  if (n === 1) return 'bronze';
  return 'unique';
}

async function fetchJsonWithTimeout(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/plain, */*',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status} từ nguồn công khai (${new URL(url).hostname})`);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextWithTimeout(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function buildLookupMaps(gameData) {
  const gd = gameData || {};
  const champs = Array.isArray(gd.champions) ? gd.champions : [];
  const traits = Array.isArray(gd.traits) ? gd.traits : [];
  const augs = Array.isArray(gd.augments) ? gd.augments : [];
  const allItems = [
    ...(Array.isArray(gd.components) ? gd.components : []),
    ...(Array.isArray(gd.completedItems) ? gd.completedItems : []),
    ...(Array.isArray(gd.emblems) ? gd.emblems : []),
    ...(Array.isArray(gd.artifacts) ? gd.artifacts : []),
    ...(Array.isArray(gd.radiantItems) ? gd.radiantItems : []),
  ].filter((x) => x && !isPlaceholderItem(x.apiName));

  const champByApi = new Map();
  const champByLower = new Map();
  for (const c of champs) {
    if (!c?.apiName) continue;
    champByApi.set(c.apiName, c);
    champByLower.set(String(c.apiName).toLowerCase(), c);
  }

  const traitByApi = new Map();
  const traitByLower = new Map();
  for (const t of traits) {
    if (!t?.apiName) continue;
    traitByApi.set(t.apiName, t);
    traitByLower.set(String(t.apiName).toLowerCase(), t);
  }

  const itemByApi = new Map();
  const itemByLower = new Map();
  for (const it of allItems) {
    itemByApi.set(it.apiName, it);
    itemByLower.set(String(it.apiName).toLowerCase(), it);
  }

  const augByApi = new Map();
  const augByLower = new Map();
  for (const a of augs) {
    if (!a?.apiName) continue;
    augByApi.set(a.apiName, a);
    augByLower.set(String(a.apiName).toLowerCase(), a);
  }

  const componentSet = new Set((gd.components || []).map((c) => c.apiName));

  const resolveChamp = (id) => {
    const clean = String(id || '').trim();
    if (!clean) return null;
    return champByApi.get(clean) || champByLower.get(clean.toLowerCase()) || null;
  };
  const resolveTrait = (id) => {
    const clean = String(id || '').trim();
    if (!clean) return null;
    if (traitByApi.has(clean)) return traitByApi.get(clean);
    if (traitByLower.has(clean.toLowerCase())) return traitByLower.get(clean.toLowerCase());
    const stripped = clean.replace(/_\d+$/, '');
    return traitByApi.get(stripped) || traitByLower.get(stripped.toLowerCase()) || null;
  };
  const resolveItem = (id) => {
    const clean = String(id || '').trim();
    if (!clean || isPlaceholderItem(clean)) return null;
    return itemByApi.get(clean) || itemByLower.get(clean.toLowerCase()) || null;
  };
  const resolveAugment = (id) => {
    const clean = String(id || '').trim();
    if (!clean || isPlaceholderItem(clean)) return null;
    return augByApi.get(clean) || augByLower.get(clean.toLowerCase()) || null;
  };

  return {
    champByApi,
    traitByApi,
    itemByApi,
    augByApi,
    componentSet,
    resolveChamp,
    resolveTrait,
    resolveItem,
    resolveAugment,
  };
}

function detectComp(units, activeTraits, comps) {
  const unitSet = new Set((units || []).map((u) => String(u.apiName || u.characterId || '').toLowerCase()).filter(Boolean));
  let best = null;
  let bestScore = 0;

  for (const c of Array.isArray(comps) ? comps : []) {
    const boardIds = (Array.isArray(c.board) ? c.board : [])
      .map((u) => String(u.championApiName || '').toLowerCase())
      .filter(Boolean);
    if (!boardIds.length) continue;
    let hit = 0;
    for (const id of boardIds) {
      if (unitSet.has(id)) hit += 1;
    }
    const carryIds = (Array.isArray(c.carries) ? c.carries : []).map((id) => String(id).toLowerCase());
    let carryHit = 0;
    for (const id of carryIds) {
      if (unitSet.has(id)) carryHit += 1;
    }
    const ratio = hit / boardIds.length;
    if (hit < 4 || (ratio < 0.5 && carryHit === 0)) continue;
    const score = ratio * 10 + carryHit * 2 + hit * 0.4;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }

  if (best) {
    return { matchedComp: best, compName: best.name };
  }
  const topTraits = (activeTraits || []).slice(0, 2).map((t) => t.name).filter(Boolean);
  const topCarry = (units || []).find((u) => (u.items || []).length >= 2) || (units || [])[0];
  const label = [topTraits.join(' '), topCarry?.name].filter(Boolean).join(' • ') || 'Đội hình linh hoạt';
  return { matchedComp: null, compName: label };
}

function computeStatsFromPlaces(places) {
  if (!Array.isArray(places) || places.length < 8) {
    return { count: 0, avp: 0, top4Rate: 0, winRate: 0 };
  }
  const counts = places.slice(0, 8).map((x) => Number(x) || 0);
  const total = Number(places[8]) || counts.reduce((a, b) => a + b, 0);
  if (total <= 0) return { count: 0, avp: 0, top4Rate: 0, winRate: 0 };
  const sumPlace = counts.reduce((sum, cnt, idx) => sum + cnt * (idx + 1), 0);
  const top4 = counts[0] + counts[1] + counts[2] + counts[3];
  return {
    count: total,
    avp: Number((sumPlace / total).toFixed(2)),
    top4Rate: Number(((top4 / total) * 100).toFixed(1)),
    winRate: Number(((counts[0] / total) * 100).toFixed(1)),
  };
}

function buildClusterTitle(cl, maps) {
  const parts = [];
  for (const n of Array.isArray(cl?.name) ? cl.name : []) {
    const label =
      n.type === 'trait'
        ? maps.resolveTrait(n.name)?.name
        : n.type === 'augment'
          ? maps.resolveAugment(n.name)?.name
          : maps.resolveChamp(n.name)?.name;
    if (label && parts[parts.length - 1] !== label) parts.push(label);
  }
  return parts.join(' ') || 'Đội hình Thách Đấu';
}

function parseMetaTftBuildItems(cl, maps) {
  const items = [];
  const seen = new Set();
  for (const b of Array.isArray(cl?.builds) ? cl.builds : []) {
    const rawList = Array.isArray(b?.buildName) ? b.buildName : [];
    for (const id of rawList) {
      if (isPlaceholderItem(id) || seen.has(id)) continue;
      const it = maps.resolveItem(id);
      if (!it || maps.componentSet.has(it.apiName)) continue;
      seen.add(it.apiName);
      items.push({ apiName: it.apiName, name: it.name, iconPath: it.iconPath || '' });
      if (items.length >= 6) return items;
    }
  }
  return items;
}

function parseTacticsLeaderboardHtml(html, region, limit = 20) {
  const match = String(html || '').match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) return [];
  const parsed = JSON.parse(match[1]);
  const entries = parsed?.props?.pageProps?.data?.entries;
  if (!Array.isArray(entries)) return [];
  return entries.slice(0, limit).map((e, i) => {
    const tierRaw = Array.isArray(e.rank) ? String(e.rank[0] || 'CHALLENGER I') : 'CHALLENGER I';
    const lp = Array.isArray(e.rank) ? Number(e.rank[1] || 0) : 0;
    const { tier } = extractTierAndLp(`${tierRaw} ${lp} LP`);
    const games = Number(e.patchGames || e.games) || 0;
    const top4 = Number(e.patchTop4 || e.top4) || 0;
    const won = Number(e.patchWon || e.won) || 0;
    return {
      rankIndex: (Number(e.num) || i) + 1,
      puuid: '',
      riotId: e.playerName && e.tag ? `${e.playerName}#${e.tag}` : String(e.playerName || 'Ẩn danh'),
      region: normalizeRegion(region),
      tier,
      tierVi: translateRankText(tierRaw).replace(/\s+\d+\s*LP$/i, ''),
      lp,
      wins: won,
      losses: Math.max(0, games - top4),
      gamesTotal: Number(e.games) || games,
      recentGames: games,
      recentTop4Rate: games > 0 ? Number(((top4 / games) * 100).toFixed(1)) : null,
      recentAvp: null,
      recentLpChange: null,
      mostPlayedUnits: Array.isArray(e.patchMostPlayedUnits) ? e.patchMostPlayedUnits.slice(0, 5) : [],
    };
  });
}

async function fetchLeaderboard(region, limit = 20) {
  const normRegion = normalizeRegion(region);
  try {
    const json = await fetchJsonWithTimeout(
      `https://api.metatft.com/tft-leaderboard/v2/${normRegion.toLowerCase()}?offset=0&limit=${Math.min(50, Math.max(5, limit))}`
    );
    const rows = Array.isArray(json?.data) ? json.data : [];
    if (rows.length) {
      return {
        source: 'MetaTFT',
        players: rows.slice(0, limit).map((row, idx) => {
          const { tier, lp, rankText } = extractTierAndLp(row.rating || '');
          const tierVi = rankText.replace(/\s+\d+\s*LP$/i, '');
          const rec = row.stats?.RecentResult || {};
          const recGames = Number(rec.num_played) || 0;
          const recAvp = recGames > 0 && Number(rec.place_sum) > 0
            ? Number((Number(rec.place_sum) / recGames).toFixed(2))
            : null;
          const totalGames = Number(row.num_played || row.stats?.num_played) || 0;
          const totalWins = Number(row.stats?.wins) || 0;
          const overallAvp = totalGames > 0 && Number(row.stats?.place_sum) > 0
            ? Number((Number(row.stats.place_sum) / totalGames).toFixed(2))
            : null;
          return {
            rankIndex: Number(row.rank) || idx + 1,
            puuid: String(row.puuid || ''),
            riotId: String(row.riot_id || '').trim() || 'Ẩn danh',
            region: normRegion,
            tier,
            tierVi,
            lp,
            wins: totalWins,
            losses: Math.max(0, totalGames - totalWins),
            gamesTotal: totalGames,
            overallAvp,
            recentGames: recGames,
            recentWins: Number(rec.wins) || 0,
            recentAvp: recAvp,
            recentLpChange: Number.isFinite(Number(rec.lpChange)) ? Number(rec.lpChange) : null,
          };
        }),
      };
    }
  } catch {}

  const ttRegion = TACTICS_REGION_MAP[normRegion];
  if (ttRegion) {
    try {
      const html = await fetchTextWithTimeout(`https://tactics.tools/leaderboards/${ttRegion}`);
      const players = parseTacticsLeaderboardHtml(html, normRegion, limit);
      if (players.length) {
        return { source: 'Tactics.tools', players };
      }
    } catch {}
  }

  return { source: 'MetaTFT', players: [] };
}

async function fetchAugmentTierList(gameData) {
  const maps = buildLookupMaps(gameData);
  try {
    const json = await fetchJsonWithTimeout(
      'https://api-hc.metatft.com/tft-stat-api/augments_tiers?queue=1100&days=2&rank=CHALLENGER'
    );
    const tierList = json?.content?.content?.tierList;
    if (!Array.isArray(tierList) || !tierList.length) return [];
    const author = json?.content?.author?.gameName || 'Challenger MetaTFT';
    const out = [];
    for (const grp of tierList) {
      const tier = String(grp?.label || '').trim().toUpperCase();
      if (!['S', 'A', 'B', 'C', 'D'].includes(tier)) continue;
      const items = (Array.isArray(grp.content) ? grp.content : [])
        .filter((x) => x && x.type === 'augment' && x.id && !isPlaceholderItem(x.id))
        .map((x) => {
          const aug = maps.resolveAugment(x.id);
          if (!aug) return null;
          return {
            apiName: aug.apiName,
            name: aug.name,
            rarityVi: aug.rarityVi || '',
            iconPath: aug.iconPath || '',
          };
        })
        .filter(Boolean);
      if (items.length) {
        out.push({ tier, author, augments: items });
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchChallengerRadar({
  region = 'VN2',
  days = 2,
  topLimit = 20,
  gameData,
  comps = [],
  sharedCompsData = null,
}) {
  const normRegion = normalizeRegion(region);
  const clampedDays = Math.min(7, Math.max(1, Number(days) || 2));
  const maps = buildLookupMaps(gameData);
  const compById = new Map((comps || []).map((c) => [c.id, c]));

  const [compsDataJson, compsStatsJson, itemsStatsJson, lbRes] = await Promise.all([
    sharedCompsData
      ? Promise.resolve(sharedCompsData)
      : fetchJsonWithTimeout('https://api-hc.metatft.com/tft-comps-api/comps_data?queue=1100'),
    fetchJsonWithTimeout(
      `https://api-hc.metatft.com/tft-comps-api/comps_stats?queue=1100&days=${clampedDays}&rank=CHALLENGER&server=${normRegion}`
    ),
    fetchJsonWithTimeout(
      `https://api-hc.metatft.com/tft-stat-api/items?queue=1100&days=${clampedDays}&rank=CHALLENGER&server=${normRegion}`
    ).catch(() => null),
    fetchLeaderboard(normRegion, topLimit),
  ]);

  const rawClusters = compsDataJson?.results?.data?.cluster_details || {};
  const statsByCluster = new Map();
  let totalBoards = 0;

  for (const row of compsStatsJson?.results || []) {
    if (!row) continue;
    if (!row.cluster && Array.isArray(row.places)) {
      totalBoards = Number(row.places[0]) || totalBoards;
      continue;
    }
    const st = computeStatsFromPlaces(row.places);
    if (st.count > 0) {
      statsByCluster.set(String(row.cluster), st);
    }
  }
  const matchesAnalyzed = totalBoards > 0 ? Math.round(totalBoards / 8) : 0;
  const minCompCount = totalBoards >= 3000 ? 15 : totalBoards >= 1000 ? 8 : 4;

  const topComps = [];
  for (const cl of Object.values(rawClusters)) {
    const cid = String(cl?.Cluster || '');
    const st = statsByCluster.get(cid);
    if (!st || st.count < minCompCount) continue;

    const unitApis = String(cl.units_string || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const resolvedUnits = unitApis.map((api) => maps.resolveChamp(api)).filter(Boolean);
    if (resolvedUnits.length < 4) continue;

    const metaCompId = `meta_comp_${cid}`;
    const existingGuide = compById.get(metaCompId) || null;
    const carrySet = new Set(existingGuide?.carries || []);
    const lev = String(cl.levelling || '').trim();
    const levVi = /Fast 9/i.test(lev)
      ? 'Fast 9'
      : /Fast 8/i.test(lev)
        ? 'Fast 8'
        : /lvl\s*(\d+)/i.test(lev)
          ? `Reroll Cấp ${lev.match(/lvl\s*(\d+)/i)[1]}`
          : '';

    const coreUnits = resolvedUnits
      .slice(0, 9)
      .sort((a, b) => Number(b.cost || 1) - Number(a.cost || 1) || a.name.localeCompare(b.name, 'vi'))
      .map((u) => ({
        apiName: u.apiName,
        name: u.name,
        cost: Number(u.cost) || 1,
        iconPath: u.iconPath || '',
        isCarry: carrySet.has(u.apiName),
      }));

    const traitCount = new Map();
    for (const u of resolvedUnits) {
      for (const trName of u.traits || []) {
        traitCount.set(trName, (traitCount.get(trName) || 0) + 1);
      }
    }
    const coreTraits = Array.from(traitCount.entries())
      .filter(([, cnt]) => cnt >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name, cnt]) => {
        const metaTr = (gameData?.traits || []).find((t) => t.name === name);
        return {
          apiName: metaTr?.apiName || name,
          name,
          avgUnits: cnt,
          iconPath: metaTr?.iconPath || '',
        };
      });

    const topItems = existingGuide?.bisItems?.length
      ? existingGuide.bisItems
          .map((id) => maps.resolveItem(id))
          .filter(Boolean)
          .slice(0, 5)
          .map((it) => ({ apiName: it.apiName, name: it.name, iconPath: it.iconPath || '' }))
      : parseMetaTftBuildItems(cl, maps);

    const baseTitle = existingGuide?.name || `${buildClusterTitle(cl, maps)}${levVi ? ` (${levVi})` : ''}`;

    topComps.push({
      key: `meta_comp_${cid}`,
      compId: existingGuide ? existingGuide.id : null,
      clusterId: cid,
      name: baseTitle,
      levellingVi: levVi,
      count: st.count,
      avp: st.avp,
      top4Rate: st.top4Rate,
      winRate: st.winRate,
      coreUnits,
      coreTraits,
      topItems,
    });
  }

  topComps.sort((a, b) => a.avp - b.avp || b.count - a.count);

  const itemRows = Array.isArray(itemsStatsJson?.results) ? itemsStatsJson.results : [];
  const minItemCount = totalBoards >= 3000 ? 40 : totalBoards >= 1000 ? 20 : 8;
  const topItems = [];
  for (const row of itemRows) {
    const it = maps.resolveItem(row?.itemName);
    if (!it || maps.componentSet.has(it.apiName)) continue;
    const st = computeStatsFromPlaces(row.places);
    if (st.count < minItemCount) continue;
    topItems.push({
      apiName: it.apiName,
      name: it.name,
      iconPath: it.iconPath || '',
      count: st.count,
      avp: st.avp,
      top4Rate: st.top4Rate,
      winRate: st.winRate,
    });
  }
  topItems.sort((a, b) => a.avp - b.avp || b.count - a.count);

  return {
    region: normRegion,
    source: 'MetaTFT Public API',
    leaderboardSource: lbRes.source,
    scannedAt: new Date().toISOString(),
    windowHours: clampedDays * 24,
    playersScanned: lbRes.players.length,
    matchesAnalyzed,
    boardsAnalyzed: totalBoards,
    topPlayers: lbRes.players,
    topComps: topComps.slice(0, 16),
    topItems: topItems.slice(0, 24),
  };
}

async function fetchAllRegionsRadar({ regions = RADAR_REGIONS, days = 2, topLimit = 20, gameData, comps = [] }) {
  const sharedCompsData = await fetchJsonWithTimeout('https://api-hc.metatft.com/tft-comps-api/comps_data?queue=1100');
  const [augmentTiers, ...regionResults] = await Promise.all([
    fetchAugmentTierList(gameData),
    ...regions.map((reg) =>
      fetchChallengerRadar({ region: reg, days, topLimit, gameData, comps, sharedCompsData }).catch((err) => {
        console.warn(`[Challenger Radar] ${reg} failed:`, err?.message || err);
        return null;
      })
    ),
  ]);

  const radarByRegion = {};
  regions.forEach((reg, idx) => {
    if (regionResults[idx]) radarByRegion[normalizeRegion(reg)] = regionResults[idx];
  });

  return {
    updatedAt: new Date().toISOString(),
    patch: gameData?.patch || '',
    source: 'MetaTFT Public API',
    radarByRegion,
    augmentTiers,
  };
}

function parseMetaTftMatchToRecent(rawMatch, maps, comps, currentSetMutator) {
  if (!rawMatch || typeof rawMatch !== 'object') return null;
  const s = rawMatch.summary || {};
  const units = (Array.isArray(s.units) ? s.units : [])
    .map((u) => {
      const ch = maps.resolveChamp(u.character_id);
      const items = (Array.isArray(u.itemNames) ? u.itemNames : [])
        .filter((id) => !isPlaceholderItem(id))
        .slice(0, 3)
        .map((id) => {
          const it = maps.resolveItem(id);
          return {
            apiName: it?.apiName || id,
            name: it?.name || String(id).replace(/^(DA_|TFT\d*_Item_|TFT_Item_)/i, ''),
            iconPath: it?.iconPath || '',
          };
        });
      return {
        characterId: u.character_id,
        apiName: ch?.apiName || u.character_id,
        name: ch?.name || String(u.character_id || '').replace(/^(DA_|TFT\d*_)/i, ''),
        cost: Number(ch?.cost) || 1,
        tier: Number(u.tier) || 1,
        iconPath: ch?.iconPath || '',
        items,
      };
    })
    .sort((a, b) => b.items.length - a.items.length || b.cost - a.cost || b.tier - a.tier);

  const activeTraits = (Array.isArray(s.traits) ? s.traits : [])
    .map((raw) => {
      const str = String(raw || '').trim();
      const m = str.match(/^(.*)_(\d+)$/);
      const baseApi = m ? m[1] : str;
      const tierNum = m ? Number(m[2]) : 1;
      if (tierNum <= 0) return null;
      const tr = maps.resolveTrait(baseApi);
      return {
        apiName: tr?.apiName || baseApi,
        name: tr?.name || baseApi.replace(/^(DA_|TFT\d*_)/i, ''),
        numUnits: 0,
        tierCurrent: tierNum,
        style: tierNum,
        tierKey: styleNumToTierKey(tierNum),
        iconPath: tr?.iconPath || '',
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.style - a.style);

  const augments = (Array.isArray(s.augments) ? s.augments : [])
    .filter((id) => !isPlaceholderItem(id))
    .map((id) => {
      const aug = maps.resolveAugment(id);
      return {
        apiName: aug?.apiName || id,
        name: aug?.name || String(id).replace(/^(DA_|TFT\d*_Augment_)/i, ''),
        rarityVi: aug?.rarityVi || '',
        iconPath: aug?.iconPath || '',
      };
    });

  const { matchedComp, compName } = detectComp(units, activeTraits, comps);
  const tsMs = Number(rawMatch.match_timestamp) || 0;
  const lastRound = Number(s.last_round) || 0;

  return {
    matchId: String(rawMatch.riot_match_id || ''),
    gameDatetime: tsMs,
    createdAt: tsMs > 0 ? new Date(tsMs).toISOString() : '',
    patch: String(rawMatch.patch || ''),
    tftSet: String(rawMatch.tft_set || currentSetMutator || ''),
    queueId: Number(rawMatch.queue_id) || 1100,
    placement: Number(rawMatch.placement) || 8,
    level: Number(s.level) || 8,
    lastRound,
    lastRoundLabel: roundNumberToStage(lastRound),
    avgLobbyRating: rawMatch.avg_rating ? translateRankText(rawMatch.avg_rating) : '',
    matchedCompId: matchedComp?.id || null,
    compName,
    units,
    activeTraits,
    augments,
  };
}

function summarizeWatchlistStats(recentMatches) {
  const list = Array.isArray(recentMatches) ? recentMatches : [];
  if (!list.length) {
    return {
      games: 0,
      avp: 0,
      top4Rate: 0,
      winRate: 0,
      topComps: [],
      signatureItems: [],
    };
  }
  const sumPlace = list.reduce((sum, m) => sum + (Number(m.placement) || 8), 0);
  const top4 = list.filter((m) => Number(m.placement) <= 4).length;
  const wins = list.filter((m) => Number(m.placement) === 1).length;

  const compFreq = new Map();
  const itemFreq = new Map();
  for (const m of list) {
    const key = m.compName || 'Linh hoạt';
    compFreq.set(key, (compFreq.get(key) || 0) + 1);
    for (const u of m.units || []) {
      for (const it of u.items || []) {
        if (!it?.apiName || isPlaceholderItem(it.apiName)) continue;
        const cur = itemFreq.get(it.apiName) || { apiName: it.apiName, name: it.name, iconPath: it.iconPath || '', count: 0 };
        cur.count += 1;
        itemFreq.set(it.apiName, cur);
      }
    }
  }

  return {
    games: list.length,
    avp: Number((sumPlace / list.length).toFixed(2)),
    top4Rate: Number(((top4 / list.length) * 100).toFixed(1)),
    winRate: Number(((wins / list.length) * 100).toFixed(1)),
    topComps: Array.from(compFreq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name, count]) => ({ name, count })),
    signatureItems: Array.from(itemFreq.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
  };
}

function parseTacticsPlayerHtml(html, { riotId, region, count, maps, comps }) {
  const m = String(html || '').match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  const parsed = JSON.parse(m[1]);
  const initial = parsed?.props?.pageProps?.initialData;
  const matches = Array.isArray(initial?.matches) ? initial.matches : [];
  if (!matches.length) return null;

  const ranked = matches.filter((x) => Number(x?.queueId) === 1100);
  const chosen = (ranked.length ? ranked : matches).slice(0, count);
  const recentMatches = chosen.map((raw) => {
    const info = raw.info || {};
    const units = (Array.isArray(info.units) ? info.units : [])
      .map((u) => {
        const ch = maps.resolveChamp(u.id);
        const itemIds = Array.isArray(u.items2) && u.items2.length ? u.items2 : (Array.isArray(u.items) ? u.items : []);
        const items = itemIds
          .filter((id) => !isPlaceholderItem(id))
          .slice(0, 3)
          .map((id) => {
            const it = maps.resolveItem(id);
            return {
              apiName: it?.apiName || id,
              name: it?.name || String(id).replace(/^(DA_|TFT\d*_Item_|TFT_Item_)/i, ''),
              iconPath: it?.iconPath || '',
            };
          });
        return {
          characterId: u.id,
          apiName: ch?.apiName || u.id,
          name: ch?.name || String(u.id || '').replace(/^(DA_|TFT\d*_)/i, ''),
          cost: Number(ch?.cost) || Math.max(1, (Number(u.rarity) || 0) + 1),
          tier: Number(u.tier) || 1,
          iconPath: ch?.iconPath || '',
          items,
        };
      })
      .sort((a, b) => b.items.length - a.items.length || b.cost - a.cost || b.tier - a.tier);

    const activeTraits = (Array.isArray(info.traits) ? info.traits : [])
      .filter((t) => Number(t.tierCurrent || t.tier_current) > 0)
      .map((t) => {
        const tr = maps.resolveTrait(t.id || t.name);
        const st = Number(t.style || t.tierCurrent || 1);
        return {
          apiName: tr?.apiName || t.id || t.name,
          name: tr?.name || String(t.id || t.name || '').replace(/^(DA_|TFT\d*_)/i, ''),
          numUnits: Number(t.numUnits || t.num_units) || 0,
          tierCurrent: st,
          style: st,
          tierKey: styleNumToTierKey(st),
          iconPath: tr?.iconPath || '',
        };
      });

    const { matchedComp, compName } = detectComp(units, activeTraits, comps);
    const tsMs = Number(raw.dateTime) || 0;
    const lastRound = Number(info.lastRound) || 0;
    return {
      matchId: String(raw.id || ''),
      gameDatetime: tsMs,
      createdAt: tsMs > 0 ? new Date(tsMs).toISOString() : '',
      patch: '',
      queueId: Number(raw.queueId) || 1100,
      placement: Number(info.placement) || 8,
      level: Number(info.level) || 8,
      lastRound,
      lastRoundLabel: roundNumberToStage(lastRound),
      avgLobbyRating: '',
      matchedCompId: matchedComp?.id || null,
      compName,
      units,
      activeTraits,
      augments: [],
    };
  });

  const stats = summarizeWatchlistStats(recentMatches);
  return {
    id: `${region}:${riotId.toLowerCase()}`,
    puuid: '',
    riotId,
    region,
    source: 'Tactics.tools',
    rankText: initial?.queue?.tier ? translateRankText(`${initial.queue.tier} ${initial.queue.lp || 0} LP`) : 'Đang theo dõi',
    tier: String(initial?.queue?.tier || '').toUpperCase(),
    lp: Number(initial?.queue?.lp) || 0,
    peakRankText: '',
    profileUrl: `https://tactics.tools/player/${TACTICS_REGION_MAP[region] || 'vn'}/${encodeURIComponent(riotId.split('#')[0])}/${encodeURIComponent(riotId.split('#')[1] || '')}`,
    lastSyncedAt: new Date().toISOString(),
    ...stats,
    recentMatches,
  };
}

async function fetchPublicPlayerProfile({ riotId, region = 'VN2', count = 15, gameData, comps = [] }) {
  const normRegion = normalizeRegion(region);
  const { gameName, tagLine, riotId: normalizedId } = parseRiotId(riotId);
  const clampedCount = Math.min(25, Math.max(5, Number(count) || 15));
  const maps = buildLookupMaps(gameData);
  const setMutator = gameData?.setMutator || `TFTSet${gameData?.setNumber || 19}`;

  let metaError = null;
  try {
    const url = `https://api.metatft.com/public/profile/lookup_by_riotid/${normRegion}/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`;
    const json = await fetchJsonWithTimeout(url, 18000);
    const summ = json?.summoner;
    if (summ?.riot_id || Array.isArray(json?.matches)) {
      const allMatches = Array.isArray(json.matches) ? json.matches : [];
      const currentSet = allMatches.filter((m) => !m.tft_set || m.tft_set === setMutator);
      const rankedOnly = currentSet.filter((m) => Number(m.queue_id) === 1100);
      const pool = rankedOnly.length ? rankedOnly : currentSet.length ? currentSet : allMatches;
      const recentMatches = pool
        .slice(0, clampedCount)
        .map((raw) => parseMetaTftMatchToRecent(raw, maps, comps, setMutator))
        .filter(Boolean);

      const { tier, lp, rankText } = extractTierAndLp(json?.ranked?.rating_text || '');
      const peakRankText = json?.ranked?.peak_rating ? translateRankText(json.ranked.peak_rating) : '';
      const stats = summarizeWatchlistStats(recentMatches);

      return {
        id: summ?.puuid || `${normRegion}:${normalizedId.toLowerCase()}`,
        puuid: String(summ?.puuid || ''),
        riotId: String(summ?.riot_id || normalizedId),
        region: normRegion,
        source: 'MetaTFT',
        rankText: json?.ranked?.rating_text ? rankText : 'Chưa xếp hạng',
        tier,
        lp,
        peakRankText,
        totalSeasonGames: Number(json?.ranked?.num_games) || 0,
        profileUrl: `https://www.metatft.com/player/${normRegion.toLowerCase()}/${encodeURIComponent(`${gameName}-${tagLine}`)}`,
        lastSyncedAt: new Date().toISOString(),
        ...stats,
        recentMatches,
      };
    }
  } catch (err) {
    metaError = err;
  }

  const ttRegion = TACTICS_REGION_MAP[normRegion];
  if (ttRegion) {
    try {
      const html = await fetchTextWithTimeout(
        `https://tactics.tools/player/${ttRegion}/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`,
        18000
      );
      const fallback = parseTacticsPlayerHtml(html, {
        riotId: normalizedId,
        region: normRegion,
        count: clampedCount,
        maps,
        comps,
      });
      if (fallback) return fallback;
    } catch {}
  }

  if (metaError?.status === 404) {
    throw new Error(
      `Không tìm thấy "${normalizedId}" tại máy chủ ${normRegion} trên MetaTFT (đã thử đưa vào hàng đợi làm mới — hãy kiểm tra đúng Tên#Tag/máy chủ hoặc thử lại sau 1–2 phút).`
    );
  }
  throw new Error(metaError?.message || `Không thể tải hồ sơ "${normalizedId}" (${normRegion}) lúc này.`);
}

async function syncWatchlistPlayer({ riotId, region = 'VN2', count = 15, gameData, comps = [], persist = true }) {
  const player = await fetchPublicPlayerProfile({ riotId, region, count, gameData, comps });
  if (!persist) {
    return { ok: true, player };
  }
  const track = storage.getChallengerTrack();
  const list = Array.isArray(track.watchlist) ? [...track.watchlist] : [];
  const keyLower = player.riotId.toLowerCase();
  const idx = list.findIndex(
    (w) =>
      (player.puuid && w.puuid && w.puuid === player.puuid) ||
      (String(w.riotId || '').toLowerCase() === keyLower && normalizeRegion(w.region) === player.region)
  );
  if (idx >= 0) list[idx] = player;
  else list.unshift(player);

  track.watchlist = list;
  track.updatedAt = new Date().toISOString();
  storage.saveChallengerTrack(track);
  return { ok: true, player, watchlist: list };
}

async function syncAllWatchlist({ count = 15, gameData, comps = [] }) {
  const track = storage.getChallengerTrack();
  const list = Array.isArray(track.watchlist) ? [...track.watchlist] : [];
  const updated = [];
  const errors = [];

  for (const w of list) {
    try {
      const p = await fetchPublicPlayerProfile({
        riotId: w.riotId,
        region: w.region || 'VN2',
        count,
        gameData,
        comps,
      });
      updated.push(p);
    } catch (err) {
      updated.push(w);
      errors.push(`${w.riotId}: ${err.message}`);
    }
  }

  track.watchlist = updated;
  track.updatedAt = new Date().toISOString();
  storage.saveChallengerTrack(track);
  return { ok: true, watchlist: updated, errors };
}

function removeWatchlistPlayer(targetId) {
  const clean = String(targetId || '').trim().toLowerCase();
  const track = storage.getChallengerTrack();
  const next = (track.watchlist || []).filter((w) => {
    const idMatch = String(w.id || '').toLowerCase() === clean;
    const puuidMatch = String(w.puuid || '').toLowerCase() === clean;
    const riotIdMatch = String(w.riotId || '').toLowerCase() === clean;
    return !idMatch && !puuidMatch && !riotIdMatch;
  });
  track.watchlist = next;
  track.updatedAt = new Date().toISOString();
  storage.saveChallengerTrack(track);
  return { ok: true, watchlist: next };
}

module.exports = {
  RADAR_REGIONS,
  WATCHLIST_REGIONS,
  normalizeRegion,
  parseRiotId,
  translateRankText,
  roundNumberToStage,
  fetchLeaderboard,
  fetchAugmentTierList,
  fetchChallengerRadar,
  fetchAllRegionsRadar,
  fetchPublicPlayerProfile,
  syncWatchlistPlayer,
  syncAllWatchlist,
  removeWatchlistPlayer,
};
