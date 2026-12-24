const { getMetaTftRankInfo } = require('./metaFilter');

function assignCategoryTiers(items, category) {
  const subset = items.filter((it) => it.category === category).sort((a, b) => a.avp - b.avp);
  const n = subset.length;
  if (!n) return;
  subset.forEach((it, idx) => {
    const pct = (idx + 1) / n;
    if (pct <= 0.18) it.tier = 'S';
    else if (pct <= 0.45) it.tier = 'A';
    else if (pct <= 0.75) it.tier = 'B';
    else if (pct <= 0.92) it.tier = 'C';
    else it.tier = 'D';
  });
}

async function fetchLiveItemStats(gameData) {
  if (!gameData?.completedItems?.length) {
    throw new Error('Chưa có dữ liệu trang bị để tải thống kê.');
  }

  const setMutator = gameData.setMutator || `TFTSet${gameData.setNumber || 19}`;
  const rankInfo = getMetaTftRankInfo(gameData);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  let json;
  try {
    const url = `https://api-hc.metatft.com/tft-stat-api/items?queue=1100&days=2${rankInfo.query}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Không thể tải chỉ số trang bị thực tế (HTTP ${res.status}).`);
    }
    json = await res.json();
  } finally {
    clearTimeout(timer);
  }

  const totalGames = (Array.isArray(json.games) ? json.games : []).reduce(
    (sum, g) => sum + (Number(g.count) || 0),
    0
  );
  const totalBoards = Math.max(1, totalGames * 8);

  const lookup = new Map();
  for (const it of gameData.completedItems || []) {
    lookup.set(it.apiName, { meta: it, category: 'items' });
  }
  for (const it of gameData.emblems || []) {
    lookup.set(it.apiName, { meta: it, category: 'emblems' });
  }
  for (const it of gameData.artifacts || []) {
    lookup.set(it.apiName, { meta: it, category: 'artifacts' });
  }
  for (const it of gameData.radiantItems || []) {
    lookup.set(it.apiName, { meta: it, category: 'radiant' });
  }

  const items = [];
  for (const row of json.results || []) {
    if (!row?.itemName || /CHANGEME/i.test(row.itemName)) continue;
    const entry = lookup.get(row.itemName);
    if (!entry || !Array.isArray(row.places)) continue;
    const p = row.places;
    const count = p.slice(0, 8).reduce((a, b) => a + (Number(b) || 0), 0);
    if (count <= 0) continue;

    const avp = Number((p.slice(0, 8).reduce((a, c, i) => a + (Number(c) || 0) * (i + 1), 0) / count).toFixed(2));
    const top4Count = p.slice(0, 4).reduce((a, b) => a + (Number(b) || 0), 0);
    const top4Rate = Number(((top4Count / count) * 100).toFixed(1));
    const winRate = Number((((Number(p[0]) || 0) / count) * 100).toFixed(1));
    const pickRate = Number(((count / totalBoards) * 100).toFixed(2));
    const perGame = Number((count / Math.max(1, totalGames)).toFixed(2));

    const { meta, category } = entry;
    items.push({
      apiName: meta.apiName,
      name: meta.name,
      iconPath: meta.iconPath || '',
      category,
      traitName: meta.traitName || '',
      composition: Array.isArray(meta.composition) ? meta.composition : [],
      count,
      avp,
      top4Rate,
      winRate,
      pickRate,
      perGame,
      tier: 'B',
    });
  }

  assignCategoryTiers(items, 'items');
  assignCategoryTiers(items, 'emblems');
  assignCategoryTiers(items, 'artifacts');
  assignCategoryTiers(items, 'radiant');

  items.sort((a, b) => a.avp - b.avp);

  return {
    synced: true,
    setMutator,
    setName: gameData.setName || 'TFT',
    patch: gameData.patch || '',
    totalGames,
    updatedAt: json.updated ? new Date(json.updated).toISOString() : new Date().toISOString(),
    fetchedAt: new Date().toISOString(),
    items,
  };
}

module.exports = {
  fetchLiveItemStats,
};
