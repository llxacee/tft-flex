const { getMetaTftRankInfo } = require('./metaFilter');

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, num) => {
      const n = Number(num);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    });
}

function stripHtmlToText(html) {
  const clean = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(clean)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

async function fetchTextWithTimeout(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
      },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLatestRiotPatchNotes() {
  const newsIndexUrl = 'https://teamfighttactics.leagueoflegends.com/vi-vn/news/game-updates/';
  const indexHtml = await fetchTextWithTimeout(newsIndexUrl, 15000);
  const matches = indexHtml.match(/\/vi-vn\/news\/game-updates\/teamfight-tactics-patch-[a-z0-9-]+/gi) || [];
  const uniqueLinks = Array.from(new Set(matches));
  if (!uniqueLinks.length) return null;

  const articleUrl = `https://teamfighttactics.leagueoflegends.com${uniqueLinks[0]}`;
  const articleHtml = await fetchTextWithTimeout(articleUrl, 15000);
  const rawTitle = (articleHtml.match(/<title[^>]*>([^<]+)<\/title>/i) || [])[1] || 'Bản cập nhật ĐTCL mới nhất';
  const title = decodeHtmlEntities(rawTitle).trim();
  const publishedMatch = articleHtml.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/);
  const publishedAt = publishedMatch ? publishedMatch[0] : '';

  const text = stripHtmlToText(articleHtml);
  const idx = text.indexOf(title);
  const body = idx >= 0 ? text.slice(idx) : text;
  const fullText = body.slice(0, 16000);
  const previewText = body.slice(0, 480).replace(/\n+/g, ' ').trim();

  return {
    title,
    url: articleUrl,
    publishedAt,
    previewText,
    fullText,
  };
}

function resolveChampion(apiName, champByApi, champByLower) {
  if (!apiName) return null;
  if (champByApi.has(apiName)) return champByApi.get(apiName);
  const lower = String(apiName).toLowerCase();
  return champByLower.get(lower) || null;
}

function classifyLevellingStyle(rawLevelling) {
  const s = String(rawLevelling || '').trim();
  if (/Fast 9/i.test(s)) return { key: 'fast9', label: 'Fast 9' };
  if (/Fast 8/i.test(s)) return { key: 'fast8', label: 'Fast 8' };
  const m = s.match(/lvl\s*(\d+)/i);
  if (m) return { key: 'reroll', label: `Reroll Cấp ${m[1]}` };
  return { key: 'standard', label: 'Chuẩn / Linh hoạt' };
}

function encodeTeamPlannerCode(unitApiNames, champByApi, setMutator = 'TFTSet19') {
  const slots = [];
  const seen = new Set();
  for (const api of unitApiNames || []) {
    if (seen.has(api)) continue;
    seen.add(api);
    const ch = champByApi.get(api);
    const hex = String(ch?.plannerCode || '').trim().toLowerCase();
    if (/^[0-9a-f]{3}$/.test(hex)) {
      slots.push(hex);
      if (slots.length >= 10) break;
    }
  }
  if (!slots.length) return '';
  while (slots.length < 10) slots.push('000');
  return `02${slots.join('')}${setMutator || 'TFTSet19'}`;
}

function buildPaceVerdict(styles) {
  const r = styles.reroll;
  const f8 = styles.fast8;
  const f9 = styles.fast9;
  const highCostShare = Number((f8.sharePct + f9.sharePct).toFixed(1));
  const highCostCount = f8.games + f9.games;
  const highCostAvp =
    highCostCount > 0
      ? Number((((f8.avgAvp || 0) * f8.games + (f9.avgAvp || 0) * f9.games) / highCostCount).toFixed(2))
      : 4.5;
  const rerollAvp = r.avgAvp ?? 4.5;
  const fmtAvp = (v) => (v != null ? `${v} AVP` : 'chưa đủ mẫu');

  if (r.games > 0 && r.sharePct >= 52 && rerollAvp <= highCostAvp) {
    return {
      badge: '🎲 Reroll đang chiếm ưu thế',
      tone: 'gold',
      headline: `Meta nghiêng mạnh về Reroll (${r.sharePct}% trận đấu • Hạng TB ${rerollAvp})`,
      summary: `Nhiều bài 1–3 vàng 3 sao lên khung rất khỏe ở giữa trận (${r.strongCount} bài đạt AVP ≤ 4.25). Nếu mở đầu ra nhiều bản sao tướng 1–2 vàng sớm thì cứ tự tin slow-roll giữ top.`,
    };
  }
  if (highCostCount > 0 && (highCostShare >= 55 || (highCostAvp + 0.08 < rerollAvp && highCostShare >= 42))) {
    return {
      badge: '⚡ Fast 8 & Fast 9 đang dẫn nhịp',
      tone: 'cyan',
      headline: `Meta ưu tiên Đẩy Cấp 8–9 (${highCostShare}% trận đấu • Hạng TB ${highCostAvp})`,
      summary: `Các bài chủ lực 4–5 vàng đạt trần sức mạnh rất cao về cuối trận (Fast 8: ${fmtAvp(f8.avgAvp)} • Fast 9: ${fmtAvp(f9.avgAvp)}). Nên giữ máu gọn đầu game, giữ lợi tức 50v để lên cấp 8 ở 4-2 hoặc kẹp lên 9.`,
    };
  }
  return {
    badge: '⚖️ Meta Cân Bằng — Chơi Flex đa dạng',
    tone: 'good',
    headline: `Cả Reroll (${r.sharePct}%) lẫn Fast 8/9 (${highCostShare}%) đều đánh được`,
    summary: `Bản hiện tại rất thoáng bài: ra nhiều bản sao 1–3 vàng hoặc có Lõi Anh Hùng thì đánh Reroll (${fmtAvp(r.avgAvp)}), còn giữ máu tốt + nhiều mảnh đồ chuẩn thì đẩy Fast 8/9 (${highCostCount > 0 ? `${highCostAvp} AVP` : 'chưa đủ mẫu'}).`,
  };
}

async function buildLivePatchReport(gameData, comps = []) {
  if (!gameData?.champions?.length) {
    throw new Error('Chưa có dữ liệu tướng để phân tích phiên bản.');
  }

  const setMutator = gameData.setMutator || `TFTSet${gameData.setNumber || 19}`;
  const rankInfo = getMetaTftRankInfo(gameData);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);

  let unitsJson;
  let compsJson;
  let statsJson;
  let patchNotes = null;

  try {
    const [uRes, cdRes, stRes, notesRes] = await Promise.all([
      fetch(`https://api-hc.metatft.com/tft-stat-api/units?queue=1100&days=2${rankInfo.query}`, {
        signal: controller.signal,
      }),
      fetch(`https://api-hc.metatft.com/tft-comps-api/comps_data?queue=1100`, {
        signal: controller.signal,
      }),
      fetch(`https://api-hc.metatft.com/tft-comps-api/comps_stats?queue=1100&days=2${rankInfo.query}`, {
        signal: controller.signal,
      }),
      fetchLatestRiotPatchNotes().catch(() => null),
    ]);

    if (!uRes.ok || !cdRes.ok || !stRes.ok) {
      throw new Error(`Không thể tải dữ liệu thống kê phiên bản (HTTP ${uRes.status}/${cdRes.status}/${stRes.status}).`);
    }
    [unitsJson, compsJson, statsJson] = await Promise.all([uRes.json(), cdRes.json(), stRes.json()]);
    patchNotes = notesRes;
  } finally {
    clearTimeout(timer);
  }

  const champByApi = new Map(gameData.champions.map((c) => [c.apiName, c]));
  const champByLower = new Map(gameData.champions.map((c) => [String(c.apiName).toLowerCase(), c]));
  const traitByApi = new Map((gameData.traits || []).map((t) => [t.apiName, t]));
  const augByApi = new Map((gameData.augments || []).map((a) => [a.apiName, a]));
  const existingCompIdSet = new Set((comps || []).map((c) => c.id));

  const totalGames = (Array.isArray(unitsJson.games) ? unitsJson.games : []).reduce(
    (sum, g) => sum + (Number(g.count) || 0),
    0
  );
  const totalBoards = Math.max(1, totalGames * 8);
  const patchList = (Array.isArray(unitsJson.games) ? unitsJson.games : [])
    .slice()
    .sort((a, b) => (Number(b.count) || 0) - (Number(a.count) || 0))
    .map((g) => `${g.patch}${g.b_patch_version || ''}`)
    .filter(Boolean);
  const activePatchLabel = patchList.slice(0, 2).join(' & ') || gameData.patch || 'Mới nhất';

  // 1. Stats by cluster + Meta Pace breakdown + Rising comps
  const statsByCluster = new Map();
  for (const row of statsJson?.results || []) {
    if (!row?.cluster || !Array.isArray(row.places)) continue;
    const p = row.places;
    const total = Number(p[8]) || p.slice(0, 8).reduce((a, b) => a + Number(b || 0), 0);
    if (!total) continue;
    const avg = p.slice(0, 8).reduce((a, cnt, idx) => a + Number(cnt || 0) * (idx + 1), 0) / total;
    const top4 = ((Number(p[0] || 0) + Number(p[1] || 0) + Number(p[2] || 0) + Number(p[3] || 0)) / total) * 100;
    const winrate = (Number(p[0] || 0) / total) * 100;
    statsByCluster.set(String(row.cluster), {
      avp: Number(avg.toFixed(2)),
      top4Rate: Number(top4.toFixed(1)),
      winRate: Number(winrate.toFixed(1)),
      count: total,
    });
  }

  const styleAgg = {
    reroll: { games: 0, avpSum: 0, top4Sum: 0, compCount: 0, strongCount: 0 },
    fast8: { games: 0, avpSum: 0, top4Sum: 0, compCount: 0, strongCount: 0 },
    fast9: { games: 0, avpSum: 0, top4Sum: 0, compCount: 0, strongCount: 0 },
    standard: { games: 0, avpSum: 0, top4Sum: 0, compCount: 0, strongCount: 0 },
  };

  const buildCompBaseTitle = (cl) => {
    const parts = [];
    for (const n of cl.name || []) {
      const label =
        n.type === 'trait'
          ? traitByApi.get(n.name)?.name
          : n.type === 'augment'
            ? augByApi.get(n.name)?.name
            : resolveChampion(n.name, champByApi, champByLower)?.name;
      if (label && parts[parts.length - 1] !== label) parts.push(label);
    }
    return parts.join(' ') || 'Đội hình Meta';
  };

  const rawClusters = Object.values(compsJson?.results?.data?.cluster_details || {});
  const clusterStatsCounts = rawClusters
    .map((cl) => statsByCluster.get(String(cl.Cluster))?.count || 0)
    .filter((c) => c >= 50);
  let minPaceCount = 50;
  for (const threshold of [1500, 500, 200, 100, 50]) {
    if (clusterStatsCounts.filter((c) => c >= threshold).length >= 15) {
      minPaceCount = threshold;
      break;
    }
  }
  const minRisingCount = Math.min(3000, Math.max(200, minPaceCount * 2));

  const risingCandidates = [];
  for (const cl of rawClusters) {
    const cid = String(cl.Cluster);
    const st = statsByCluster.get(cid);
    if (!st || st.count < minPaceCount) continue;

    const style = classifyLevellingStyle(cl.levelling);
    const bucket = styleAgg[style.key];
    bucket.games += st.count;
    bucket.avpSum += st.avp * st.count;
    bucket.top4Sum += st.top4Rate * st.count;
    bucket.compCount += 1;
    if (st.avp <= 4.25) bucket.strongCount += 1;

    const units = String(cl.units_string || '')
      .split(',')
      .map((s) => resolveChampion(s.trim(), champByApi, champByLower))
      .filter(Boolean);
    if (units.length < 5 || st.count < minRisingCount || st.avp > 4.45) continue;

    const diffPlace = Number(cl.diff_place) || 0;
    const diffPick = Number(cl.diff_pick) || 0;
    const momentum = diffPlace * 18 + Math.max(0, diffPick) * 35 + (4.45 - st.avp) * 6;
    const baseTitle = buildCompBaseTitle(cl);
    const fullName = `${baseTitle} (${style.label})`;
    const compId = `meta_comp_${cid}`;

    risingCandidates.push({
      clusterId: cid,
      name: fullName,
      levellingVi: style.label,
      styleKey: style.key,
      avp: st.avp,
      top4Rate: st.top4Rate,
      winRate: st.winRate,
      count: st.count,
      diffPlace: Number(diffPlace.toFixed(2)),
      diffPickPct: Number((diffPick * 100).toFixed(2)),
      momentum,
      units: units
        .slice(0, 9)
        .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'vi'))
        .map((u) => ({ apiName: u.apiName, name: u.name, cost: u.cost, iconPath: u.iconPath })),
      teamPlannerCode: encodeTeamPlannerCode(
        units.map((u) => u.apiName),
        champByApi,
        setMutator
      ),
      existingCompId: existingCompIdSet.has(compId) ? compId : null,
    });
  }

  const totalClusterGames = Math.max(
    1,
    Object.values(styleAgg).reduce((sum, b) => sum + b.games, 0)
  );
  const finalizeBucket = (b) => ({
    games: b.games,
    sharePct: Number(((b.games / totalClusterGames) * 100).toFixed(1)),
    avgAvp: b.games > 0 ? Number((b.avpSum / b.games).toFixed(2)) : null,
    top4Rate: b.games > 0 ? Number((b.top4Sum / b.games).toFixed(1)) : null,
    compCount: b.compCount,
    strongCount: b.strongCount,
  });

  const paceStyles = {
    reroll: finalizeBucket(styleAgg.reroll),
    fast8: finalizeBucket(styleAgg.fast8),
    fast9: finalizeBucket(styleAgg.fast9),
    standard: finalizeBucket(styleAgg.standard),
  };

  risingCandidates.sort((a, b) => b.momentum - a.momentum || a.avp - b.avp);
  const risingComps = [];
  const seenRising = new Set();
  for (const rc of risingCandidates) {
    if (risingComps.length >= 8) break;
    if (seenRising.has(rc.name)) continue;
    seenRising.add(rc.name);
    risingComps.push(rc);
  }

  // 2. Standout champions by cost group
  const minChampSample = Math.max(1000, Math.round(totalBoards * 0.004));
  const parsedChamps = [];
  for (const row of unitsJson.results || []) {
    const ch = resolveChampion(row.unit, champByApi, champByLower);
    if (!ch || !Array.isArray(row.places)) continue;
    const p = row.places;
    const count = p.slice(0, 8).reduce((a, b) => a + (Number(b) || 0), 0);
    if (count < minChampSample) continue;
    const avp = Number((p.slice(0, 8).reduce((a, c, i) => a + (Number(c) || 0) * (i + 1), 0) / count).toFixed(2));
    const top4Rate = Number(
      ((p.slice(0, 4).reduce((a, b) => a + (Number(b) || 0), 0) / count) * 100).toFixed(1)
    );
    const winRate = Number((((Number(p[0]) || 0) / count) * 100).toFixed(1));
    const pickRate = Number(((count / totalBoards) * 100).toFixed(1));
    parsedChamps.push({
      apiName: ch.apiName,
      name: ch.name,
      cost: ch.cost,
      traits: ch.traits || [],
      iconPath: ch.iconPath || '',
      count,
      avp,
      top4Rate,
      winRate,
      pickRate,
    });
  }

  const pickBestChamps = (list, limit = 6) =>
    list
      .slice()
      .sort((a, b) => a.avp - b.avp || b.pickRate - a.pickRate)
      .slice(0, limit);

  const topChampions = {
    rerollStars: pickBestChamps(parsedChamps.filter((c) => c.cost <= 3), 6),
    fourCostStars: pickBestChamps(parsedChamps.filter((c) => c.cost === 4), 6),
    fiveCostStars: pickBestChamps(parsedChamps.filter((c) => c.cost >= 5), 6),
  };

  return {
    synced: true,
    setMutator,
    setName: gameData.setName || 'Mùa 19',
    patch: activePatchLabel,
    totalGames,
    fetchedAt: new Date().toISOString(),
    patchNotes,
    metaPace: {
      styles: paceStyles,
      verdict: buildPaceVerdict(paceStyles),
    },
    topChampions,
    risingComps,
    aiSummary: null,
    aiUpdatedAt: null,
  };
}

module.exports = {
  fetchLatestRiotPatchNotes,
  buildLivePatchReport,
};
