const { getMetaTftRankInfo } = require('./metaFilter');

function calcPlacementStats(places) {
  if (!Array.isArray(places) || places.length < 8) return null;
  const counts = places.slice(0, 8).map((v) => Number(v) || 0);
  const count = counts.reduce((a, b) => a + b, 0);
  if (count <= 0) return null;
  const weighted = counts.reduce((sum, c, idx) => sum + c * (idx + 1), 0);
  const top4Count = counts[0] + counts[1] + counts[2] + counts[3];
  return {
    count,
    avp: Number((weighted / count).toFixed(2)),
    top4Rate: Number(((top4Count / count) * 100).toFixed(1)),
    winRate: Number(((counts[0] / count) * 100).toFixed(1)),
  };
}

function resolveChampion(apiName, gameData) {
  const champs = gameData?.champions || [];
  if (!apiName || !champs.length) return null;
  const exact = champs.find((c) => c.apiName === apiName);
  if (exact) return exact;
  const lower = String(apiName).toLowerCase();
  return champs.find((c) => String(c.apiName || '').toLowerCase() === lower) || null;
}

function assignUnitTiers(units) {
  const sorted = [...units].sort((a, b) => a.avp - b.avp || b.winRate - a.winRate);
  const n = sorted.length;
  if (!n) return;
  sorted.forEach((u, idx) => {
    const pct = (idx + 1) / n;
    if (pct <= 0.16) u.tier = 'S';
    else if (pct <= 0.42) u.tier = 'A';
    else if (pct <= 0.72) u.tier = 'B';
    else if (pct <= 0.90) u.tier = 'C';
    else u.tier = 'D';
  });
}

function buildEquipLookup(gameData) {
  const lookup = new Map();
  const registerList = (list, category) => {
    for (const it of list || []) {
      if (!it?.apiName) continue;
      lookup.set(it.apiName, { meta: it, category });
    }
  };
  registerList(gameData?.completedItems, 'items');
  registerList(gameData?.radiantItems, 'radiant');
  registerList(gameData?.artifacts, 'artifacts');
  registerList(gameData?.emblems, 'emblems');

  const lowerLookup = new Map();
  for (const [k, v] of lookup.entries()) {
    lowerLookup.set(k.toLowerCase(), v);
  }
  return { lookup, lowerLookup };
}

function resolveEquip(itemId, lookup, lowerLookup) {
  if (!itemId) return null;
  return lookup.get(itemId) || lowerLookup.get(String(itemId).toLowerCase()) || null;
}

async function fetchJsonWithTimeout(url, errMsg) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`${errMsg} (HTTP ${res.status}).`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveUnitStats(gameData) {
  if (!gameData?.champions?.length) {
    throw new Error('Chưa có dữ liệu tướng để tải thống kê.');
  }

  const setMutator = gameData.setMutator || `TFTSet${gameData.setNumber || 19}`;
  const rankInfo = getMetaTftRankInfo(gameData);
  const url = `https://api-hc.metatft.com/tft-stat-api/units?queue=1100&days=2${rankInfo.query}`;
  const json = await fetchJsonWithTimeout(url, 'Không thể tải chỉ số tướng thực tế');

  const totalGames = (Array.isArray(json.games) ? json.games : []).reduce(
    (sum, g) => sum + (Number(g.count) || 0),
    0
  );
  const totalBoards = Math.max(1, totalGames * 8);

  const byExact = new Map(gameData.champions.map((c) => [c.apiName, c]));
  const byLower = new Map(gameData.champions.map((c) => [String(c.apiName || '').toLowerCase(), c]));

  const units = [];
  for (const row of json.results || []) {
    const champ = byExact.get(row.unit) || byLower.get(String(row.unit || '').toLowerCase());
    if (!champ) continue;
    const stats = calcPlacementStats(row.places);
    if (!stats) continue;

    const pickRate = Number(((stats.count / totalBoards) * 100).toFixed(2));
    const perGame = Number((stats.count / Math.max(1, totalGames)).toFixed(2));

    units.push({
      apiName: champ.apiName,
      name: champ.name,
      cost: Number(champ.cost) || 1,
      traits: Array.isArray(champ.traits) ? champ.traits : [],
      role: champ.roleLabel || champ.role || '',
      iconPath: champ.iconPath || '',
      count: stats.count,
      avp: stats.avp,
      top4Rate: stats.top4Rate,
      winRate: stats.winRate,
      pickRate,
      perGame,
      tier: 'B',
    });
  }

  assignUnitTiers(units);
  units.sort((a, b) => a.avp - b.avp || b.winRate - a.winRate);

  return {
    synced: true,
    setMutator,
    setName: gameData.setName || 'TFT',
    patch: gameData.patch || '',
    totalGames,
    updatedAt: json.updated ? new Date(json.updated).toISOString() : new Date().toISOString(),
    fetchedAt: new Date().toISOString(),
    units,
  };
}

async function fetchLiveUnitDetail(gameData, unitApiName) {
  if (!gameData?.champions?.length) {
    throw new Error('Chưa có dữ liệu tướng để tải chi tiết.');
  }
  const champ = resolveChampion(unitApiName, gameData);
  if (!champ) {
    throw new Error('Không tìm thấy tướng yêu cầu trong dữ liệu mùa hiện tại.');
  }

  const setMutator = gameData.setMutator || `TFTSet${gameData.setNumber || 19}`;
  const rankInfo = getMetaTftRankInfo(gameData);
  const url = `https://api-hc.metatft.com/tft-stat-api/unit_detail?queue=1100&days=2&unit=${encodeURIComponent(champ.apiName)}${rankInfo.query}`;
  const json = await fetchJsonWithTimeout(url, `Không thể tải chi tiết đồ cho tướng ${champ.name}`);

  const totalPlaces = new Array(8).fill(0);
  const equippedPlaces = new Array(8).fill(0);
  const starBuckets = new Map([
    [1, new Array(8).fill(0)],
    [2, new Array(8).fill(0)],
    [3, new Array(8).fill(0)],
  ]);

  for (const row of json.levels || []) {
    if (!Array.isArray(row?.places) || row.places.length < 8) continue;
    const starNum = Number(row.lvl_items?.[0]) || 0;
    const itemNum = Number(row.lvl_items?.[1]) || 0;
    const bucket = starBuckets.get(starNum);

    for (let i = 0; i < 8; i++) {
      const cnt = Number(row.places[i]) || 0;
      totalPlaces[i] += cnt;
      if (itemNum >= 1) equippedPlaces[i] += cnt;
      if (bucket) bucket[i] += cnt;
    }
  }

  const summary = calcPlacementStats(totalPlaces) || {
    count: 0,
    avp: 4.5,
    top4Rate: 50,
    winRate: 12.5,
  };
  const equippedStats = calcPlacementStats(equippedPlaces);
  const equippedCount = equippedStats?.count || 0;
  const equippedBaseAvp = equippedStats?.avp || summary.avp;

  const starStats = [];
  for (const star of [1, 2, 3]) {
    const st = calcPlacementStats(starBuckets.get(star));
    if (st && st.count > 0) {
      starStats.push({ star, ...st });
    }
  }

  const { lookup, lowerLookup } = buildEquipLookup(gameData);
  const rawCategories = {
    items: [],
    radiant: [],
    artifacts: [],
    emblems: [],
  };

  for (const row of json.items || []) {
    const itemKey = row.itemName || row.item || row.name;
    const entry = resolveEquip(itemKey, lookup, lowerLookup);
    if (!entry) continue;
    const stats = calcPlacementStats(row.places);
    if (!stats || stats.count <= 0) continue;

    rawCategories[entry.category].push({
      apiName: entry.meta.apiName,
      name: entry.meta.name,
      iconPath: entry.meta.iconPath || '',
      category: entry.category,
      traitName: entry.meta.traitName || '',
      composition: Array.isArray(entry.meta.composition) ? entry.meta.composition : [],
      count: stats.count,
      avp: stats.avp,
      delta: Number((stats.avp - equippedBaseAvp).toFixed(2)),
      top4Rate: stats.top4Rate,
      winRate: stats.winRate,
      isReliable: false,
    });
  }

  const categories = { items: [], radiant: [], artifacts: [], emblems: [] };
  const suggested = { items: [], radiant: [], artifacts: [], emblems: [] };

  for (const cat of Object.keys(rawCategories)) {
    const allRows = rawCategories[cat];
    let filtered = allRows.filter((r) => r.count >= 2);
    if (!filtered.length && allRows.length) {
      filtered = allRows;
    }

    const baseMin = cat === 'items' ? Math.max(15, Math.round(equippedCount * 0.004)) : 5;
    const relaxedMin = cat === 'items' ? 5 : 2;
    const primaryHits = filtered.filter((r) => r.count >= baseMin).length;
    const minReliable = primaryHits >= (cat === 'items' ? 4 : 3) ? baseMin : relaxedMin;
    const maxCatCount = filtered.reduce((mx, r) => Math.max(mx, r.count), 0);

    for (const r of filtered) {
      r.isReliable = r.count >= minReliable;
      r.pickShare = equippedCount > 0 ? Number(((r.count / equippedCount) * 100).toFixed(1)) : 0;
      const isTg = cat === 'items' && /ThiefsGloves/i.test(r.apiName || '') && r.count < maxCatCount;
      const penalty = (r.isReliable ? 0 : 2.0) + (isTg ? 0.45 : 0);
      const weight = cat === 'items' ? 0.14 : 0.08;
      r.suggestScore = Number((r.avp - weight * Math.log10(Math.max(5, r.count)) + penalty).toFixed(4));
    }

    filtered.sort((a, b) => {
      if (a.isReliable !== b.isReliable) return a.isReliable ? -1 : 1;
      if (a.suggestScore !== b.suggestScore) return a.suggestScore - b.suggestScore;
      return a.avp - b.avp;
    });
    categories[cat] = filtered;

    const minSuggestCount =
      cat === 'items'
        ? Math.max(30, Math.round(equippedCount * 0.025))
        : Math.max(10, Math.round(maxCatCount * 0.08));
    let suggestPool = filtered.filter((r) => r.isReliable && r.count >= minSuggestCount);
    if (!suggestPool.length) {
      suggestPool = filtered.filter((r) => r.isReliable);
    }
    if (!suggestPool.length) {
      suggestPool = filtered;
    }
    suggested[cat] = [...suggestPool]
      .sort((a, b) => a.suggestScore - b.suggestScore || a.avp - b.avp)
      .slice(0, cat === 'items' ? 5 : 4);
  }

  const parsedBuilds = [];
  for (const b of json.builds || []) {
    const rawNames = String(b.buildNames || '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawNames.length !== 3) continue;

    const resolvedItems = rawNames
      .map((id) => resolveEquip(id, lookup, lowerLookup))
      .filter(Boolean)
      .map((e) => ({
        apiName: e.meta.apiName,
        name: e.meta.name,
        iconPath: e.meta.iconPath || '',
        category: e.category,
      }));
    if (resolvedItems.length !== 3) continue;

    const stats = calcPlacementStats(b.places);
    if (!stats || stats.count <= 0) continue;

    parsedBuilds.push({
      items: resolvedItems,
      count: stats.count,
      avp: stats.avp,
      delta: Number((stats.avp - equippedBaseAvp).toFixed(2)),
      top4Rate: stats.top4Rate,
      winRate: stats.winRate,
    });
  }

  const strongBuilds = parsedBuilds.filter((b) => b.count >= 20);
  const fallbackBuilds = strongBuilds.length >= 4 ? strongBuilds : parsedBuilds.filter((b) => b.count >= 5);
  const buildPool = fallbackBuilds.length ? fallbackBuilds : parsedBuilds;
  buildPool.sort((a, b) => a.avp - b.avp || b.count - a.count);
  const topBuilds = buildPool.slice(0, 6);

  return {
    synced: true,
    setMutator,
    unitApiName: champ.apiName,
    name: champ.name,
    cost: Number(champ.cost) || 1,
    traits: Array.isArray(champ.traits) ? champ.traits : [],
    role: champ.roleLabel || champ.role || '',
    iconPath: champ.iconPath || '',
    summary: {
      ...summary,
      equippedCount,
      equippedBaseAvp,
    },
    starStats,
    suggested,
    categories,
    topBuilds,
    updatedAt: json.updated ? new Date(json.updated).toISOString() : new Date().toISOString(),
    fetchedAt: new Date().toISOString(),
  };
}

module.exports = {
  fetchLiveUnitStats,
  fetchLiveUnitDetail,
};
