'use strict';

// Trọng số toàn cục = 100: Ấn > Đồ hoàn chỉnh/Tạo tác/Ánh sáng > Mảnh đồ > Tướng đang giữ
const SCORE_WEIGHTS = {
  emblems: 35,
  majorItems: 28,
  components: 22,
  champions: 15,
};

const TIER_ORDER = { S: 5, X: 4.5, A: 4, B: 3, C: 2, D: 1 };
const TIER_LABELS = ['S', 'A', 'B', 'C'];

function toUniqueStringArray(val) {
  if (!val) return [];
  const list = Array.isArray(val) ? val : [val];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const s = String(item || '').trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

function normalizeVi(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function normalizeOwnedItems(input) {
  const src = input && typeof input === 'object' ? input : {};
  return {
    components: toUniqueStringArray(src.components),
    completed: toUniqueStringArray(src.completed),
    emblems: toUniqueStringArray(src.emblems),
    artifacts: toUniqueStringArray(src.artifacts),
    radiant: toUniqueStringArray(src.radiant),
  };
}

function buildLookupMaps(gameData) {
  const gd = gameData && typeof gameData === 'object' ? gameData : {};
  const champMap = new Map();
  const compMap = new Map();
  const completedMap = new Map();
  const emblemMap = new Map();
  const artifactMap = new Map();
  const radiantMap = new Map();
  const augMap = new Map();
  const traitMap = new Map();
  const allItemsMap = new Map();
  const radiantToBase = new Map();
  const completedByNormName = new Map();

  for (const c of gd.champions || []) {
    if (c?.apiName) champMap.set(c.apiName, c);
  }
  for (const t of gd.traits || []) {
    if (t?.apiName) traitMap.set(t.apiName, t);
  }
  for (const it of gd.components || []) {
    if (!it?.apiName) continue;
    compMap.set(it.apiName, it);
    allItemsMap.set(it.apiName, { ...it, _cat: 'components' });
  }
  for (const it of gd.completedItems || []) {
    if (!it?.apiName) continue;
    completedMap.set(it.apiName, it);
    allItemsMap.set(it.apiName, { ...it, _cat: 'completed' });
    if (it.name) completedByNormName.set(normalizeVi(it.name), it.apiName);
  }
  for (const it of gd.emblems || []) {
    if (!it?.apiName) continue;
    emblemMap.set(it.apiName, it);
    allItemsMap.set(it.apiName, { ...it, _cat: 'emblems' });
  }
  for (const it of gd.artifacts || []) {
    if (!it?.apiName) continue;
    artifactMap.set(it.apiName, it);
    allItemsMap.set(it.apiName, { ...it, _cat: 'artifacts' });
  }
  for (const it of gd.radiantItems || []) {
    if (!it?.apiName) continue;
    radiantMap.set(it.apiName, it);
    allItemsMap.set(it.apiName, { ...it, _cat: 'radiant' });
    const strippedApi = String(it.apiName).replace(/_?Radiant$/i, '');
    if (completedMap.has(strippedApi)) {
      radiantToBase.set(it.apiName, strippedApi);
    } else if (it.name) {
      const baseName = normalizeVi(String(it.name).replace(/\s*ánh sáng\s*/gi, ' '));
      if (completedByNormName.has(baseName)) {
        radiantToBase.set(it.apiName, completedByNormName.get(baseName));
      }
    }
  }
  for (const aug of gd.augments || []) {
    if (aug?.apiName) augMap.set(aug.apiName, aug);
  }

  return {
    champMap,
    compMap,
    completedMap,
    emblemMap,
    artifactMap,
    radiantMap,
    augMap,
    traitMap,
    allItemsMap,
    radiantToBase,
  };
}

function buildItemStatsMap(itemStats) {
  const map = new Map();
  const list = Array.isArray(itemStats?.items) ? itemStats.items : Array.isArray(itemStats) ? itemStats : [];
  for (const entry of list) {
    if (entry?.apiName) map.set(entry.apiName, entry);
  }
  return map;
}

function getCompMetaInfo(comp) {
  const ms = comp?.metaStats || null;
  const hasRealStats = Boolean(ms && ms.avp != null && Number(ms.count || 0) > 0);
  const rawTier = String(comp?.tier || comp?.academyTier || ms?.tier || '').toUpperCase();
  let tier = rawTier;
  if (!tier && hasRealStats) {
    tier = ms.avp <= 4.1 ? 'S' : ms.avp <= 4.35 ? 'A' : ms.avp <= 4.55 ? 'B' : 'C';
  }
  return {
    source: comp?.source || (hasRealStats ? 'MetaTFT' : 'TFTAcademy'),
    tier: tier || (hasRealStats ? 'B' : 'A'),
    hasRealStats,
    avp: hasRealStats ? Number(ms.avp) : null,
    top4: hasRealStats && ms.top4 != null ? Number(ms.top4) : null,
    winrate: hasRealStats && ms.winrate != null ? Number(ms.winrate) : null,
    count: hasRealStats ? Number(ms.count) : 0,
    rankScore: Number(comp?.rankScore ?? ms?.rankScore ?? 0),
    levelling: ms?.levelling || '',
  };
}

function resolveToBaseCompleted(itemApi, maps) {
  if (!itemApi) return '';
  if (maps.completedMap.has(itemApi)) return itemApi;
  if (maps.radiantToBase.has(itemApi)) return maps.radiantToBase.get(itemApi);
  return '';
}

function inferCompNeeds(comp, maps) {
  const emblems = new Set(toUniqueStringArray(comp?.angleTriggers?.emblems));
  const artifacts = new Set(toUniqueStringArray(comp?.angleTriggers?.artifacts));
  const augments = new Set(toUniqueStringArray(comp?.angleTriggers?.augments));
  const components = new Set(toUniqueStringArray(comp?.angleTriggers?.components));
  const completed = new Set();
  const radiant = new Set();
  const champions = new Set();
  const carries = new Set(toUniqueStringArray(comp?.carries));
  const rerollTargets = new Set(toUniqueStringArray(comp?.rerollTargets));
  const traits = new Set();
  const craftNeeds = [];
  const seenCraftKey = new Set();

  const pushCraftNeed = (itemApi, carryApi, priority) => {
    const baseApi = resolveToBaseCompleted(itemApi, maps);
    if (!baseApi) return;
    const item = maps.completedMap.get(baseApi);
    if (!item || !Array.isArray(item.composition) || item.composition.length < 2) return;
    const key = `${baseApi}:${carryApi || ''}`;
    if (seenCraftKey.has(key)) return;
    seenCraftKey.add(key);
    const carry = carryApi ? maps.champMap.get(carryApi) : null;
    craftNeeds.push({
      itemApi: baseApi,
      itemName: item.name || baseApi,
      composition: item.composition.slice(0, 2),
      carryApi: carryApi || '',
      carryName: carry?.name || '',
      priority,
    });
  };

  for (const id of toUniqueStringArray(comp?.bisItems)) {
    if (maps.emblemMap.has(id)) emblems.add(id);
    else if (maps.artifactMap.has(id)) artifacts.add(id);
    else if (maps.radiantMap.has(id)) {
      radiant.add(id);
      const base = maps.radiantToBase.get(id);
      if (base) completed.add(base);
    } else if (maps.completedMap.has(id)) {
      completed.add(id);
    }
    pushCraftNeed(id, comp?.carries?.[0] || '', 3);
  }

  for (const id of toUniqueStringArray(comp?.slamItems)) {
    if (maps.emblemMap.has(id)) emblems.add(id);
    else if (maps.artifactMap.has(id)) artifacts.add(id);
    else if (maps.radiantMap.has(id)) {
      radiant.add(id);
      const base = maps.radiantToBase.get(id);
      if (base) completed.add(base);
    } else if (maps.completedMap.has(id)) {
      completed.add(id);
    }
    pushCraftNeed(id, comp?.carries?.[1] || comp?.carries?.[0] || '', 2);
  }

  for (const u of comp?.board || []) {
    if (!u?.championApiName) continue;
    champions.add(u.championApiName);
    if (u.isCarry) carries.add(u.championApiName);
    if (u.isThreeStar) rerollTargets.add(u.championApiName);
    const ch = maps.champMap.get(u.championApiName);
    for (const tr of ch?.traits || []) traits.add(tr);
    const prio = u.isCarry ? 4 : u.isThreeStar ? 3 : 2;
    for (const id of toUniqueStringArray(u.items)) {
      if (maps.emblemMap.has(id)) emblems.add(id);
      else if (maps.artifactMap.has(id)) artifacts.add(id);
      else if (maps.radiantMap.has(id)) {
        radiant.add(id);
        const base = maps.radiantToBase.get(id);
        if (base) completed.add(base);
      } else if (maps.completedMap.has(id)) {
        completed.add(id);
      }
      pushCraftNeed(id, u.championApiName, prio);
    }
  }

  for (const cId of carries) {
    champions.add(cId);
    const ch = maps.champMap.get(cId);
    for (const tr of ch?.traits || []) traits.add(tr);
  }
  for (const rId of rerollTargets) champions.add(rId);

  for (const itemApi of completed) {
    const it = maps.completedMap.get(itemApi);
    if (it && Array.isArray(it.composition)) {
      for (const cApi of it.composition) components.add(cApi);
    }
  }

  // Fallback component extraction for emblems if recipe exists
  for (const embApi of emblems) {
    const it = maps.emblemMap.get(embApi);
    if (it && Array.isArray(it.composition)) {
      for (const cApi of it.composition) components.add(cApi);
    }
  }

  craftNeeds.sort((a, b) => b.priority - a.priority);

  return {
    emblems,
    completed,
    artifacts,
    radiant,
    components,
    champions,
    carries,
    rerollTargets,
    augments,
    traits,
    craftNeeds,
  };
}

function compareCompsByMeta(a, b) {
  const ma = a.metaInfo;
  const mb = b.metaInfo;
  const ta = TIER_ORDER[ma.tier] || 0;
  const tb = TIER_ORDER[mb.tier] || 0;
  if (tb !== ta) return tb - ta;
  if (ma.hasRealStats && mb.hasRealStats && ma.avp !== mb.avp) {
    return ma.avp - mb.avp;
  }
  if (ma.hasRealStats !== mb.hasRealStats) return ma.hasRealStats ? -1 : 1;
  return (mb.rankScore || 0) - (ma.rankScore || 0);
}

function scoreComp(comp, ownedItems, ownedChamps, maps) {
  const owned = normalizeOwnedItems(ownedItems);
  const champs = toUniqueStringArray(ownedChamps);
  const needs = inferCompNeeds(comp, maps);
  const metaInfo = getCompMetaInfo(comp);

  const selEmblems = owned.emblems.length;
  const selMajor = owned.completed.length + owned.artifacts.length + owned.radiant.length;
  const selComponents = owned.components.length;
  const selChamps = champs.length;
  const totalSelected = selEmblems + selMajor + selComponents + selChamps;

  const matched = {
    emblems: [],
    completed: [],
    artifacts: [],
    radiant: [],
    components: [],
    champions: [],
  };

  for (const id of owned.emblems) {
    if (needs.emblems.has(id)) matched.emblems.push(id);
  }
  for (const id of owned.completed) {
    if (needs.completed.has(id)) matched.completed.push(id);
  }
  for (const id of owned.artifacts) {
    if (needs.artifacts.has(id)) matched.artifacts.push(id);
  }
  for (const id of owned.radiant) {
    const base = maps.radiantToBase.get(id);
    if (needs.radiant.has(id) || (base && needs.completed.has(base))) {
      matched.radiant.push(id);
    }
  }
  for (const id of owned.components) {
    if (needs.components.has(id)) matched.components.push(id);
  }
  for (const id of champs) {
    if (needs.champions.has(id)) matched.champions.push(id);
  }

  const hitEmblems = matched.emblems.length;
  const hitMajor = matched.completed.length + matched.artifacts.length + matched.radiant.length;
  const hitComponents = matched.components.length;
  const hitChamps = matched.champions.length;
  const matchedTotal = hitEmblems + hitMajor + hitComponents + hitChamps;

  let rawWeighted = 0;
  let activeMax = 0;

  if (selEmblems > 0) {
    activeMax += SCORE_WEIGHTS.emblems;
    rawWeighted += SCORE_WEIGHTS.emblems * (hitEmblems / selEmblems);
  }
  if (selMajor > 0) {
    activeMax += SCORE_WEIGHTS.majorItems;
    rawWeighted += SCORE_WEIGHTS.majorItems * (hitMajor / selMajor);
  }
  if (selComponents > 0) {
    activeMax += SCORE_WEIGHTS.components;
    rawWeighted += SCORE_WEIGHTS.components * (hitComponents / selComponents);
  }
  if (selChamps > 0) {
    activeMax += SCORE_WEIGHTS.champions;
    rawWeighted += SCORE_WEIGHTS.champions * (hitChamps / selChamps);
  }

  let matchPct = 0;
  if (totalSelected > 0 && activeMax > 0 && matchedTotal > 0) {
    const normalizedByActive = (rawWeighted / activeMax) * 100;
    // Giữ thứ tự Ấn > Đồ hoàn chỉnh/Tạo tác/Ánh sáng > Mảnh > Tướng kể cả khi chỉ chọn 1 nhóm
    matchPct = Math.min(100, Math.round(rawWeighted * 0.4 + normalizedByActive * 0.6));
  }

  const reasonParts = [];
  if (hitEmblems > 0) reasonParts.push(`${hitEmblems} Ấn chuẩn`);
  if (hitMajor > 0) reasonParts.push(`${hitMajor} Đồ lớn/Tạo tác/Ánh sáng`);
  if (hitComponents > 0) reasonParts.push(`${hitComponents} Mảnh ghép`);
  if (hitChamps > 0) reasonParts.push(`${hitChamps} Tướng khung`);

  return {
    id: comp.id,
    name: comp.name,
    source: metaInfo.source,
    tier: metaInfo.tier,
    avp: metaInfo.avp,
    top4: metaInfo.top4,
    winrate: metaInfo.winrate,
    count: metaInfo.count,
    hasRealStats: metaInfo.hasRealStats,
    levelling: metaInfo.levelling,
    matchPct,
    rawWeighted: Math.round(rawWeighted * 10) / 10,
    matchedTotal,
    matched,
    reason: reasonParts.length ? reasonParts.join(' • ') : totalSelected > 0 ? 'Chưa khớp yếu tố đã chọn' : 'Gợi ý theo Meta hiện tại',
    carries: toUniqueStringArray(comp.carries),
    bisItems: toUniqueStringArray(comp.bisItems),
    metaInfo,
  };
}

function rankComps(comps, ownedItems, ownedChamps, maps) {
  const owned = normalizeOwnedItems(ownedItems);
  const champs = toUniqueStringArray(ownedChamps);
  const totalSelected =
    owned.emblems.length +
    owned.completed.length +
    owned.artifacts.length +
    owned.radiant.length +
    owned.components.length +
    champs.length;

  const list = (Array.isArray(comps) ? comps : []).map((c) => scoreComp(c, owned, champs, maps));

  if (totalSelected === 0) {
    list.sort(compareCompsByMeta);
  } else {
    list.sort((a, b) => {
      if (b.matchPct !== a.matchPct) return b.matchPct - a.matchPct;
      if (b.rawWeighted !== a.rawWeighted) return b.rawWeighted - a.rawWeighted;
      if (b.matchedTotal !== a.matchedTotal) return b.matchedTotal - a.matchedTotal;
      return compareCompsByMeta(a, b);
    });
  }

  return list.map(({ metaInfo, ...rest }) => rest);
}

function buildOwnedComponentCount(owned) {
  const counts = new Map();
  for (const cApi of owned.components || []) {
    counts.set(cApi, (counts.get(cApi) || 0) + 1);
  }
  return counts;
}

function buildOwnedCompletedSet(owned, maps) {
  const set = new Set(owned.completed || []);
  for (const rad of owned.radiant || []) {
    const base = maps.radiantToBase.get(rad);
    if (base) set.add(base);
  }
  return set;
}

function buildCarouselPriority(pinnedComp, ownedItems, maps, itemStatsMap) {
  const owned = normalizeOwnedItems(ownedItems);
  const ownedCompCounts = buildOwnedComponentCount(owned);
  const ownedCompleted = buildOwnedCompletedSet(owned, maps);
  const allComponents = Array.from(maps.compMap.values());

  if (!pinnedComp) {
    // Fallback chung dựa trên itemStats nếu chưa ghim bài
    return allComponents
      .map((c) => ({
        componentApi: c.apiName,
        name: c.name,
        iconPath: c.iconPath || '',
        tier: /Spatula|FryingPan/i.test(c.apiName) ? 'A' : 'B',
        score: /BFSword|RecurveBow|NeedlesslyLargeRod|ChainVest|GiantsBelt/i.test(c.apiName) ? 2 : 1,
        canCraftNow: false,
        craftTargetApi: '',
        craftTarget: '',
        carryApi: '',
        carryName: '',
        missingCount: 0,
        reason: 'Chưa ghim đội hình — ưu tiên mảnh đa dụng',
      }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'vi'));
  }

  const needs = inferCompNeeds(pinnedComp, maps);
  const compStats = new Map();

  for (const c of allComponents) {
    compStats.set(c.apiName, {
      componentApi: c.apiName,
      name: c.name,
      iconPath: c.iconPath || '',
      score: 0,
      missingCount: 0,
      canCraftNow: false,
      bestCraft: null,
      emblemHint: '',
    });
  }

  // Đánh dấu Xẻng / Chảo nếu bài cần Ấn (game-data không ghi công thức Ấn rời)
  const missingEmblems = Array.from(needs.emblems)
    .filter((embApi) => !owned.emblems.includes(embApi))
    .map((embApi) => maps.emblemMap.get(embApi))
    .filter(Boolean);

  for (const emb of missingEmblems) {
    const recipe = Array.isArray(emb.composition) ? emb.composition : [];
    for (const cApi of recipe) {
      const slot = compStats.get(cApi);
      if (!slot) continue;
      slot.score += 5;
      slot.missingCount += 1;
      slot.emblemHint = emb.name;
      if (!slot.bestCraft) {
        slot.bestCraft = {
          priority: 5,
          itemApi: emb.apiName,
          itemName: emb.name,
          carryApi: pinnedComp.carries?.[0] || '',
          carryName: maps.champMap.get(pinnedComp.carries?.[0])?.name || '',
          canCraftNow: false,
        };
      }
    }
  }
  if (missingEmblems.length > 0 && missingEmblems.every((e) => !Array.isArray(e.composition) || e.composition.length === 0)) {
    const firstEmb = missingEmblems[0];
    for (const slot of compStats.values()) {
      if (/Spatula|FryingPan/i.test(slot.componentApi)) {
        slot.score += 5;
        slot.missingCount += 1;
        slot.emblemHint = `Cơ hội ghép ${firstEmb.name}`;
      }
    }
  }

  // Quét các món đồ cần ghép trong bài (ưu tiên chủ lực & món chưa có)
  for (const need of needs.craftNeeds) {
    if (ownedCompleted.has(need.itemApi)) continue;
    const [a, b] = need.composition;
    const hasA = (ownedCompCounts.get(a) || 0) > 0;
    const hasB = (ownedCompCounts.get(b) || 0) > 0;
    const pairBonus = need.priority >= 3 ? 2 : 1;

    const handleSide = (pickApi, otherApi, hasOther) => {
      const slot = compStats.get(pickApi);
      if (!slot) return;
      const isDouble = pickApi === otherApi;
      const canFinishNow = isDouble ? (ownedCompCounts.get(pickApi) || 0) >= 1 : hasOther;
      const itemStat = itemStatsMap?.get(need.itemApi);
      const statBoost = itemStat && itemStat.avp != null && itemStat.avp <= 4.15 ? 0.6 : 0;
      const addScore = need.priority + (canFinishNow ? 4 : 0) + pairBonus + statBoost;

      slot.score += addScore;
      slot.missingCount += 1;
      if (canFinishNow) slot.canCraftNow = true;

      const curBest = slot.bestCraft;
      const candRank = (canFinishNow ? 10 : 0) + need.priority;
      const curRank = curBest ? (curBest.canCraftNow ? 10 : 0) + curBest.priority : -1;
      if (candRank > curRank) {
        slot.bestCraft = {
          priority: need.priority,
          itemApi: need.itemApi,
          itemName: need.itemName,
          carryApi: need.carryApi,
          carryName: need.carryName,
          canCraftNow: canFinishNow,
        };
      }
    };

    handleSide(a, b, hasB);
    if (b !== a) handleSide(b, a, hasA);
  }

  // Cộng điểm nhẹ cho mảnh xuất hiện trong angleTriggers.components nhưng chưa có công thức
  for (const cApi of needs.components) {
    const slot = compStats.get(cApi);
    if (slot && slot.score === 0) {
      slot.score = 1.5;
      slot.missingCount = 1;
    }
  }

  // Chuyển sang Tier S/A/B/C tương đối rõ ràng
  const ranked = Array.from(compStats.values()).sort(
    (a, b) =>
      b.score - a.score ||
      (b.canCraftNow ? 1 : 0) - (a.canCraftNow ? 1 : 0) ||
      a.name.localeCompare(b.name, 'vi')
  );

  return ranked.map((r, idx) => {
    let tier = 'C';
    const hasExactEmblemRecipe = Boolean(r.emblemHint && !r.emblemHint.startsWith('Cơ hội ghép '));
    if (r.score > 0) {
      if (r.canCraftNow || hasExactEmblemRecipe || (idx < 2 && r.score >= 7)) tier = 'S';
      else if (r.emblemHint || r.score >= 5 || idx < 4) tier = 'A';
      else tier = 'B';
    }
    const carryText = r.bestCraft?.carryName ? ` cho ${r.bestCraft.carryName}` : '';
    let reason = 'Ít dùng trong bài đã ghim';
    if (r.emblemHint) reason = hasExactEmblemRecipe ? `Ghép ${r.emblemHint}` : r.emblemHint;
    else if (r.canCraftNow && r.bestCraft) reason = `Ghép ngay ${r.bestCraft.itemName}${carryText}`;
    else if (r.bestCraft) reason = `Hướng tới ${r.bestCraft.itemName}${carryText}`;
    else if (r.score > 0) reason = 'Mảnh phụ của bài đang ghim';

    return {
      componentApi: r.componentApi,
      name: r.name,
      iconPath: r.iconPath,
      tier,
      score: Math.round(r.score * 10) / 10,
      canCraftNow: r.canCraftNow,
      craftTargetApi: r.bestCraft?.itemApi || '',
      craftTarget: r.bestCraft?.itemName || '',
      carryApi: r.bestCraft?.carryApi || '',
      carryName: r.bestCraft?.carryName || '',
      missingCount: r.missingCount,
      reason,
    };
  });
}

function rankArmoryItems(armoryItems, pinnedComp, ownedItems, maps, carouselPriority, itemStatsMap) {
  const carouselMap = new Map((carouselPriority || []).map((c) => [c.componentApi, c]));
  const needs = pinnedComp ? inferCompNeeds(pinnedComp, maps) : null;
  const primaryCarry = pinnedComp?.carries?.[0] ? maps.champMap.get(pinnedComp.carries[0])?.name || '' : '';

  return (Array.isArray(armoryItems) ? armoryItems : []).map((slot, i) => {
    const idx = Number.isInteger(slot?.idx) ? slot.idx : i;
    const itemApi = String(slot?.itemApi || '').trim();
    const itemObj = maps.allItemsMap.get(itemApi) || null;
    const statObj = itemStatsMap?.get(itemApi) || null;

    let tier = 'B';
    let craftHint = '';
    let targetCarry = primaryCarry;
    let reason = 'Trang bị đa dụng';

    if (maps.compMap.has(itemApi)) {
      const cRank = carouselMap.get(itemApi);
      if (cRank) {
        tier = cRank.tier;
        craftHint = cRank.craftTarget ? `${cRank.craftTarget}${cRank.carryName ? ` -> ${cRank.carryName}` : ''}` : '';
        targetCarry = cRank.carryName || primaryCarry;
        reason = cRank.reason;
      }
    } else if (needs) {
      const baseApi = resolveToBaseCompleted(itemApi, maps);
      if (maps.emblemMap.has(itemApi)) {
        if (needs.emblems.has(itemApi)) {
          tier = 'S';
          reason = 'Ấn chuẩn của bài đang ghim';
        } else {
          tier = 'C';
          reason = 'Không thuộc tộc/hệ chính của bài';
        }
      } else if (maps.artifactMap.has(itemApi)) {
        if (needs.artifacts.has(itemApi)) {
          tier = 'S';
          reason = 'Tạo tác trấn phái của bài';
        } else if (statObj?.tier === 'S' || statObj?.tier === 'A') {
          tier = 'A';
          reason = 'Tạo tác mạnh theo meta';
        } else {
          tier = 'B';
          reason = 'Tạo tác tình huống';
        }
      } else if (maps.radiantMap.has(itemApi)) {
        if (needs.radiant.has(itemApi) || (baseApi && needs.completed.has(baseApi))) {
          tier = 'S';
          reason = 'Ánh Sáng nâng cấp đồ chuẩn';
        } else if (statObj?.tier === 'S') {
          tier = 'A';
          reason = 'Ánh Sáng chỉ số cao';
        } else {
          tier = 'B';
          reason = 'Ánh Sáng thay thế';
        }
      } else if (baseApi) {
        const hitNeed = needs.craftNeeds.find((n) => n.itemApi === baseApi);
        if (hitNeed) {
          tier = hitNeed.priority >= 3 ? 'S' : 'A';
          targetCarry = hitNeed.carryName || primaryCarry;
          craftHint = `${hitNeed.itemName}${targetCarry ? ` -> ${targetCarry}` : ''}`;
          reason = hitNeed.priority >= 3 ? 'Đồ chuẩn (BiS) của bài' : 'Đồ giữ máu / phụ trợ';
        } else if (statObj?.tier === 'S' || statObj?.tier === 'A') {
          tier = 'B';
          reason = 'Đồ meta nhưng không ưu tiên bài này';
        } else {
          tier = 'C';
          reason = 'Ít phù hợp bài đang ghim';
        }
      }
    } else if (statObj && TIER_LABELS.includes(statObj.tier)) {
      tier = statObj.tier;
      reason = `Xếp hạng Meta chung (${statObj.tier})`;
    }

    return {
      idx,
      itemApi,
      name: itemObj?.name || itemApi,
      iconPath: itemObj?.iconPath || '',
      tier,
      craftHint,
      targetCarry,
      reason,
    };
  });
}

function classifyAugmentKeywords(augObj) {
  const raw = `${augObj?.name || ''} ${augObj?.desc || ''}`.toLowerCase();
  const txt = normalizeVi(raw);
  const hasEmblemWord = /(^|[^\p{L}])ấn([^\p{L}]|$)/u.test(raw) || /\bemblem\b/i.test(raw);
  return {
    isReroll: /lam moi|doi cua hang|\broll\b|sao chep|2 sao|3 sao|duplicator|reroll/.test(txt),
    isEcon: /\bvang\b|kinh nghiem|\bxp\b|cap do|lai suat|thuong|nang cap/.test(txt),
    isItem: hasEmblemWord || /trang bi|manh trang bi|tao tac|anh sang|bua ren|lo ren|\bitem\b/.test(txt),
    isCombat: /sat thuong|giap|khang phep|\bmau\b|toc do danh|hoi phuc|chi mang|cong kich|phep/.test(txt),
  };
}

function rankAugments(augmentCards, pinnedComp, maps) {
  const needs = pinnedComp ? inferCompNeeds(pinnedComp, maps) : null;
  const levelling = String(pinnedComp?.metaStats?.levelling || '').toLowerCase();
  const isRerollComp = /reroll|cham|roll/.test(levelling) || Boolean(pinnedComp?.rerollTargets?.length);
  const isFastComp = /fast\s*[89]|cap\s*[89]/.test(levelling);

  return (Array.isArray(augmentCards) ? augmentCards : []).map((card, i) => {
    const idx = Number.isInteger(card?.idx) ? card.idx : i;
    const augApi = String(card?.augApi || '').trim();
    const augObj = maps.augMap.get(augApi) || null;
    const tierHint = String(card?.rarity || augObj?.rarity || '').trim();

    let tier = 'B';
    let reason = pinnedComp ? 'Lõi trung tính với bài đang ghim' : 'Chưa ghim bài — đánh giá chung';

    if (augObj) {
      const kw = classifyAugmentKeywords(augObj);
      const augTraits = (augObj.associatedTraits || []).map((t) => {
        const obj = maps.traitMap.get(t);
        return obj ? obj.name : t;
      });
      const overlapsTrait = needs ? augTraits.some((t) => needs.traits.has(t)) : false;

      if (needs && needs.augments.has(augApi)) {
        tier = 'S';
        reason = 'Lõi khuyên dùng cho bài đang ghim';
      } else if (overlapsTrait) {
        tier = 'S';
        reason = 'Trùng tộc/hệ chủ lực bài đang ghim';
      } else if (pinnedComp && isRerollComp && kw.isReroll) {
        tier = 'A';
        reason = 'Hỗ trợ lối chơi Reroll của bài';
      } else if (pinnedComp && isFastComp && kw.isEcon) {
        tier = 'A';
        reason = 'Hỗ trợ đẩy cấp Fast 8/9';
      } else if (kw.isItem || kw.isCombat) {
        tier = 'A';
        reason = kw.isItem ? 'Bổ sung tài nguyên trang bị' : 'Tăng sức mạnh giao tranh trực tiếp';
      } else if (kw.isEcon) {
        tier = 'B';
        reason = 'Bổ sung kinh tế linh hoạt';
      } else {
        tier = 'C';
        reason = 'Ít tối ưu cho đội hình hiện tại';
      }
    }

    return {
      idx,
      augApi,
      name: augObj?.name || augApi,
      iconPath: augObj?.iconPath || '',
      rarity: tierHint,
      rarityVi: augObj?.rarityVi || '',
      tier,
      reason,
    };
  });
}

function annotateShopSlots(shopSlots, pinnedComp, ownedChamps, maps) {
  const needs = pinnedComp ? inferCompNeeds(pinnedComp, maps) : null;
  const ownedSet = new Set(toUniqueStringArray(ownedChamps));

  return (Array.isArray(shopSlots) ? shopSlots : []).map((slot, i) => {
    const idx = Number.isInteger(slot?.idx) ? slot.idx : i;
    const champApi = String(slot?.champApi || '').trim();
    const champObj = maps.champMap.get(champApi) || null;
    const cost = Number(slot?.cost ?? champObj?.cost ?? 1);
    const inPinnedComp = Boolean(needs && champApi && needs.champions.has(champApi));
    const isCarry = Boolean(needs && champApi && needs.carries.has(champApi));
    const isRerollTarget = Boolean(needs && champApi && needs.rerollTargets.has(champApi));
    const starCue = Boolean(slot?.starCue);

    let highlightRole = null;
    if (isCarry) highlightRole = 'carry';
    else if (isRerollTarget) highlightRole = 'reroll';
    else if (inPinnedComp) highlightRole = 'core';

    return {
      idx,
      champApi,
      name: champObj?.name || champApi,
      iconPath: champObj?.iconPath || '',
      cost: Number.isFinite(cost) ? cost : 1,
      inPinnedComp,
      isCarry,
      isRerollTarget,
      highlightRole,
      owned: ownedSet.has(champApi),
      starCue,
    };
  });
}

function evaluateLiveState(rawState, comps, gameData, itemStats) {
  const maps = buildLookupMaps(gameData);
  const itemStatsMap = buildItemStatsMap(itemStats);
  const compList = Array.isArray(comps) ? comps : [];
  const ownedItems = normalizeOwnedItems(rawState?.ownedItems);
  const ownedChamps = toUniqueStringArray(rawState?.ownedChamps);
  const pinnedComp = rawState?.pinnedCompId
    ? compList.find((c) => c && c.id === rawState.pinnedCompId) || null
    : null;

  const rankedComps = rankComps(compList, ownedItems, ownedChamps, maps);
  const carouselPriority = buildCarouselPriority(pinnedComp, ownedItems, maps, itemStatsMap);

  const cvIn = rawState?.cvEvents || {};
  const shopSlots = annotateShopSlots(cvIn.shop?.slots, pinnedComp, ownedChamps, maps);
  const armoryItems = rankArmoryItems(cvIn.armory?.items, pinnedComp, ownedItems, maps, carouselPriority, itemStatsMap);
  const augmentCards = rankAugments(cvIn.augments?.cards, pinnedComp, maps);

  const pinnedSummary = pinnedComp
    ? (() => {
        const metaInfo = getCompMetaInfo(pinnedComp);
        return {
          id: pinnedComp.id,
          name: pinnedComp.name,
          source: metaInfo.source,
          tier: metaInfo.tier,
          avp: metaInfo.avp,
          top4: metaInfo.top4,
          count: metaInfo.count,
          hasRealStats: metaInfo.hasRealStats,
          levelling: metaInfo.levelling,
          carries: toUniqueStringArray(pinnedComp.carries).map((id) => {
            const ch = maps.champMap.get(id);
            return ch ? { apiName: ch.apiName, name: ch.name, cost: ch.cost, iconPath: ch.iconPath } : { apiName: id, name: id, cost: 1, iconPath: '' };
          }),
          board: (pinnedComp.board || []).map((u) => {
            const ch = maps.champMap.get(u.championApiName);
            return {
              championApiName: u.championApiName,
              name: ch?.name || u.championApiName,
              cost: ch?.cost || 1,
              iconPath: ch?.iconPath || '',
              isCarry: Boolean(u.isCarry),
              isThreeStar: Boolean(u.isThreeStar),
              items: (u.items || []).map((itId) => {
                const it = maps.allItemsMap.get(itId);
                return it ? { apiName: it.apiName, name: it.name, iconPath: it.iconPath } : { apiName: itId, name: itId, iconPath: '' };
              }),
            };
          }),
          bisItems: toUniqueStringArray(pinnedComp.bisItems).map((id) => {
            const it = maps.allItemsMap.get(id);
            return it ? { apiName: it.apiName, name: it.name, iconPath: it.iconPath } : { apiName: id, name: id, iconPath: '' };
          }),
        };
      })()
    : null;

  return {
    cvEvents: {
      shop: {
        visible: Boolean(cvIn.shop?.visible),
        updatedAt: cvIn.shop?.updatedAt || null,
        slots: shopSlots,
      },
      armory: {
        visible: Boolean(cvIn.armory?.visible),
        updatedAt: cvIn.armory?.updatedAt || null,
        items: armoryItems,
      },
      augments: {
        visible: Boolean(cvIn.augments?.visible),
        updatedAt: cvIn.augments?.updatedAt || null,
        cards: augmentCards,
      },
    },
    derived: {
      topComps: rankedComps.slice(0, 5),
      rankedCount: rankedComps.length,
      carouselPriority,
      pinnedCompSummary: pinnedSummary,
    },
  };
}

module.exports = {
  SCORE_WEIGHTS,
  normalizeVi,
  normalizeOwnedItems,
  buildLookupMaps,
  buildItemStatsMap,
  inferCompNeeds,
  scoreComp,
  rankComps,
  buildCarouselPriority,
  rankArmoryItems,
  rankAugments,
  annotateShopSlots,
  evaluateLiveState,
};
