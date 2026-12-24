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
  const baseToRadiant = new Map();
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
      if (!baseToRadiant.has(strippedApi)) baseToRadiant.set(strippedApi, it.apiName);
    } else if (it.name) {
      const baseName = normalizeVi(String(it.name).replace(/\s*ánh sáng\s*/gi, ' '));
      if (completedByNormName.has(baseName)) {
        const bApi = completedByNormName.get(baseName);
        radiantToBase.set(it.apiName, bApi);
        if (!baseToRadiant.has(bApi)) baseToRadiant.set(bApi, it.apiName);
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
    baseToRadiant,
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

function normalizeItemToKey(itemApi, maps) {
  if (!itemApi) return '';
  if (maps.emblemMap.has(itemApi) || maps.artifactMap.has(itemApi)) return itemApi;
  if (maps.radiantMap.has(itemApi)) return maps.radiantToBase.get(itemApi) || itemApi;
  if (maps.completedMap.has(itemApi)) return itemApi;
  return '';
}

/**
 * Phân bổ đồ đã lắp trên từng thanh máu (equippedUnits) và đồ đang có (ownedItems / benchSlots)
 * vào từng tướng trong đội hình đang ghim.
 * Khi 1 tướng đã đủ 3 đồ (kể cả ghép đồ linh hoạt/flex trên cùng 1 thanh máu), tướng đó bị đánh dấu
 * isFull = true -> ngừng gợi ý thêm đồ cho tướng đó và đẩy ưu tiên sang tướng khác chưa đủ 3 đồ.
 */
function buildItemAllocation(pinnedComp, ownedItems, maps, equippedUnits, benchSlots) {
  if (!pinnedComp) return { unitProgress: [], activeNeeds: [], fullUnits: [], allUnitsFull: false, fullItemApis: new Set() };
  const owned = normalizeOwnedItems(ownedItems);
  const carriesArr = toUniqueStringArray(pinnedComp.carries);
  const primaryCarryApi = carriesArr[0] || '';
  const carrySet = new Set(carriesArr);

  const unitMap = new Map();
  const ensureTargetUnit = (champApi, priority, nameOverride) => {
    if (!champApi) return null;
    if (!unitMap.has(champApi)) {
      const ch = maps.champMap.get(champApi);
      unitMap.set(champApi, {
        champApi,
        name: nameOverride || ch?.name || champApi,
        iconPath: ch?.iconPath || '',
        isCarry: carrySet.has(champApi),
        priority,
        wantedItems: [],
        assignedBarCount: 0,
        assignedBarItems: [],
      });
    } else if (priority > unitMap.get(champApi).priority) {
      unitMap.get(champApi).priority = priority;
    }
    return unitMap.get(champApi);
  };

  for (const u of pinnedComp.board || []) {
    if (!u?.championApiName || !Array.isArray(u.items) || !u.items.length) continue;
    const isMain = u.championApiName === primaryCarryApi || Boolean(u.isCarry);
    const prio = isMain ? 4 : carrySet.has(u.championApiName) || u.isThreeStar ? 3 : 2;
    const tgt = ensureTargetUnit(u.championApiName, prio);
    if (isMain) tgt.isCarry = true;
    for (const rawId of u.items) {
      const k = normalizeItemToKey(rawId, maps);
      if (k && tgt.wantedItems.length < 3) tgt.wantedItems.push(k);
    }
  }

  // Fallback bisItems nếu chủ lực chính chưa có đủ món trên board
  const bisList = toUniqueStringArray(pinnedComp.bisItems);
  if (primaryCarryApi && bisList.length) {
    const existingMain = unitMap.get(primaryCarryApi);
    if (!existingMain || existingMain.wantedItems.length === 0) {
      const tgt = ensureTargetUnit(primaryCarryApi, 4);
      for (const rawId of bisList) {
        const k = normalizeItemToKey(rawId, maps);
        if (k && tgt.wantedItems.length < 3) tgt.wantedItems.push(k);
      }
    }
  }

  // Fallback slamItems: chỉ bổ sung món chưa có ở bất kỳ tướng nào (gắn cho tướng phụ / giữ máu)
  const existingWantedSet = new Set();
  for (const t of unitMap.values()) for (const k of t.wantedItems) existingWantedSet.add(k);
  const missingSlam = toUniqueStringArray(pinnedComp.slamItems)
    .map((id) => normalizeItemToKey(id, maps))
    .filter((k) => k && !existingWantedSet.has(k));
  if (missingSlam.length) {
    const secondaryCarry = carriesArr.find((id) => id !== primaryCarryApi);
    const tgt = secondaryCarry && unitMap.has(secondaryCarry) && unitMap.get(secondaryCarry).wantedItems.length < 3
      ? unitMap.get(secondaryCarry)
      : ensureTargetUnit('__slam__', 2, 'Tướng phụ / giữ máu');
    for (const k of missingSlam) {
      if (tgt.wantedItems.length < 3) tgt.wantedItems.push(k);
    }
  }

  const targetUnits = Array.from(unitMap.values()).sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    if (a.champApi === primaryCarryApi) return -1;
    if (b.champApi === primaryCarryApi) return 1;
    return 0;
  });

  // Step 1: Ghép các thanh máu thực tế (có item) vào tướng khớp đồ nhất (ưu tiên bar đã 3 đồ trước)
  const bars = (Array.isArray(equippedUnits) ? equippedUnits : [])
    .map((b, idx) => ({
      idx,
      items: (Array.isArray(b?.items) ? b.items : []).map((x) => normalizeItemToKey(x, maps) || x).filter(Boolean).slice(0, 3),
    }))
    .filter((b) => b.items.length > 0)
    .sort((a, b) => b.items.length - a.items.length);

  const matchedBarByUnit = new Map();
  const usedBars = new Set();
  const barEquippedCounts = new Map();
  for (const b of bars) {
    for (const k of b.items) barEquippedCounts.set(k, (barEquippedCounts.get(k) || 0) + 1);
  }

  if (bars.length > 0) {
    const pairs = [];
    for (const b of bars) {
      for (const u of targetUnits) {
        if (u.champApi === '__slam__') continue;
        const avail = [...u.wantedItems];
        let overlap = 0;
        for (const k of b.items) {
          const pos = avail.indexOf(k);
          if (pos >= 0) { overlap += 1; avail.splice(pos, 1); }
        }
        if (overlap > 0) {
          pairs.push({ b, u, overlap, score: overlap * 100 + b.items.length * 10 + u.priority });
        }
      }
    }
    pairs.sort((x, y) => y.score - x.score);
    for (const p of pairs) {
      if (usedBars.has(p.b.idx) || matchedBarByUnit.has(p.u.champApi)) continue;
      usedBars.add(p.b.idx);
      matchedBarByUnit.set(p.u.champApi, p.b);
      p.u.assignedBarCount = Math.min(3, p.b.items.length);
      p.u.assignedBarItems = p.b.items;
    }
  }

  // Step 2: Tính số lượng đồ hoàn chỉnh CHƯA lắp trên thanh máu.
  // Khi đã đọc trực tiếp được thanh máu thật (bars.length > 0), chỉ dùng bars + đồ hoàn chỉnh trên tủ đồ 2D hiện tại
  // để tránh dính đồ cũ tích lũy từ các ván trước trong ownedItems.
  const ownedCounts = new Map();
  const addPool = (api) => {
    const k = normalizeItemToKey(api, maps);
    if (!k) return;
    ownedCounts.set(k, (ownedCounts.get(k) || 0) + 1);
  };
  if (bars.length > 0) {
    for (const [k, cnt] of barEquippedCounts.entries()) ownedCounts.set(k, cnt);
  } else {
    for (const api of owned.completed) addPool(api);
    for (const api of owned.radiant) addPool(api);
    for (const api of owned.emblems) addPool(api);
    for (const api of owned.artifacts) addPool(api);
  }

  // Cộng thêm đồ hoàn chỉnh đang nằm trên Tủ đồ 2D hiện tại
  const benchCompletedCounts = new Map();
  for (const s of Array.isArray(benchSlots) ? benchSlots : []) {
    const api = String(s?.itemApi || '').trim();
    if (!api || /^DA_Component_/i.test(api)) continue;
    const k = normalizeItemToKey(api, maps);
    if (k) benchCompletedCounts.set(k, (benchCompletedCounts.get(k) || 0) + 1);
  }
  for (const [k, cnt] of benchCompletedCounts.entries()) {
    if (bars.length > 0) ownedCounts.set(k, (ownedCounts.get(k) || 0) + cnt);
    else if (cnt > (ownedCounts.get(k) || 0)) ownedCounts.set(k, cnt);
  }

  const unequippedCounts = new Map();
  for (const [k, cnt] of ownedCounts.entries()) {
    const onBars = barEquippedCounts.get(k) || 0;
    const rem = Math.max(0, cnt - onBars);
    if (rem > 0) unequippedCounts.set(k, rem);
  }

  // Step 3: Tính activeNeeds & unitProgress theo từng tướng
  const unitProgress = [];
  const activeNeeds = [];
  const activeItemApis = new Set();
  const fullItemApis = new Set();

  for (const u of targetUnits) {
    const hasBar = matchedBarByUnit.has(u.champApi);
    const barCount = u.assignedBarCount;
    const remainingWanted = [...u.wantedItems];

    // Trừ các món đã gắn trực tiếp trên thanh máu của tướng này
    if (hasBar) {
      for (const k of u.assignedBarItems) {
        const pos = remainingWanted.indexOf(k);
        if (pos >= 0) remainingWanted.splice(pos, 1);
      }
    }

    // Nếu thanh máu đã có >= 3 đồ (kể cả flex), tướng ĐẦY 3/3 -> dừng gợi ý toàn bộ món còn lại của tướng này!
    let equippedCount = barCount;
    let isFull = hasBar && barCount >= 3;

    if (!isFull) {
      // Trừ tiếp các món khớp đang có sẵn ở tủ đồ / nhập tay (chưa nằm trên thanh máu khác)
      const stillMissing = [];
      for (const k of remainingWanted) {
        if (equippedCount >= 3) break;
        const poolAvail = unequippedCounts.get(k) || 0;
        if (poolAvail > 0) {
          unequippedCounts.set(k, poolAvail - 1);
          equippedCount += 1;
        } else {
          stillMissing.push(k);
        }
      }
      if (equippedCount >= 3 || (u.wantedItems.length > 0 && stillMissing.length === 0)) {
        isFull = true;
      } else {
        const maxTake = Math.max(0, 3 - equippedCount);
        const takeList = stillMissing.slice(0, maxTake);
        for (const k of takeList) {
          activeItemApis.add(k);
          const itemObj = maps.completedMap.get(k);
          if (itemObj && Array.isArray(itemObj.composition) && itemObj.composition.length >= 2) {
            activeNeeds.push({
              itemApi: k,
              itemName: itemObj.name || k,
              composition: itemObj.composition.slice(0, 2),
              carryApi: u.champApi === '__slam__' ? '' : u.champApi,
              carryName: u.champApi === '__slam__' ? '' : u.name,
              priority: u.priority,
              holderCount: equippedCount,
              holderMax: 3,
              holderFull: false,
              isEmblem: false,
            });
          } else if (maps.emblemMap.has(k) || maps.artifactMap.has(k)) {
            activeNeeds.push({
              itemApi: k,
              itemName: maps.allItemsMap.get(k)?.name || k,
              composition: (maps.allItemsMap.get(k)?.composition || []).slice(0, 2),
              carryApi: u.champApi === '__slam__' ? '' : u.champApi,
              carryName: u.champApi === '__slam__' ? '' : u.name,
              priority: u.priority,
              holderCount: equippedCount,
              holderMax: 3,
              holderFull: false,
              isEmblem: maps.emblemMap.has(k),
            });
          }
        }
      }
    }

    if (isFull) {
      for (const k of u.wantedItems) fullItemApis.add(k);
    }

    if (u.champApi !== '__slam__') {
      unitProgress.push({
        champApi: u.champApi,
        name: u.name,
        iconPath: u.iconPath,
        isCarry: u.isCarry,
        priority: u.priority,
        targetCount: Math.min(3, u.wantedItems.length),
        equippedCount: Math.min(3, equippedCount),
        isFull,
        missingCount: isFull ? 0 : Math.max(0, Math.min(3, u.wantedItems.length) - equippedCount),
      });
    }
  }

  // Giữ chỉ những món chỉ thuộc tướng đã đủ 3 đồ (không còn tướng nào khác cần)
  for (const k of activeItemApis) fullItemApis.delete(k);

  activeNeeds.sort((a, b) => b.priority - a.priority || a.holderCount - b.holderCount);
  const fullUnits = unitProgress.filter((u) => u.isFull);
  return {
    unitProgress,
    fullUnits,
    activeNeeds,
    activeItemApis,
    fullItemApis,
    allUnitsFull: unitProgress.length > 0 && activeNeeds.length === 0,
  };
}

function rankEmblemByActiveTraits(embList, pinnedComp, activeTraits, maps) {
  const tierRank = { prismatic: 4, gold: 3, silver: 2, bronze: 1, inactive: 0 };
  const traitTierMap = new Map();
  for (const tr of Array.isArray(activeTraits) ? activeTraits : []) {
    const api = String(tr?.traitApi || '').trim();
    if (!api) continue;
    traitTierMap.set(api, {
      active: Boolean(tr?.active),
      rank: tierRank[String(tr?.tier || 'inactive').toLowerCase()] || 0,
    });
  }
  const compNameNorm = normalizeVi(pinnedComp?.name || '');
  return [...embList].sort((a, b) => {
    const aApi = String(a.apiName || a.itemApi || '').replace(/_Emblem$/i, '');
    const bApi = String(b.apiName || b.itemApi || '').replace(/_Emblem$/i, '');
    const aT = traitTierMap.get(aApi) || { active: false, rank: 0 };
    const bT = traitTierMap.get(bApi) || { active: false, rank: 0 };
    if (aT.rank !== bT.rank) return bT.rank - aT.rank;
    if (aT.active !== bT.active) return Number(bT.active) - Number(aT.active);
    const aTraitName = normalizeVi(maps.traitMap.get(aApi)?.name || String(a.name || '').replace(/^Ấn\s+/i, ''));
    const bTraitName = normalizeVi(maps.traitMap.get(bApi)?.name || String(b.name || '').replace(/^Ấn\s+/i, ''));
    const aInName = aTraitName && compNameNorm.includes(aTraitName) ? 1 : 0;
    const bInName = bTraitName && compNameNorm.includes(bTraitName) ? 1 : 0;
    return bInName - aInName;
  });
}

function buildCarouselPriority(pinnedComp, ownedItems, maps, itemStatsMap, equippedUnits, benchSlots, activeTraits) {
  const owned = normalizeOwnedItems(ownedItems);
  const ownedCompCounts = buildOwnedComponentCount(owned);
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
  const alloc = buildItemAllocation(pinnedComp, ownedItems, maps, equippedUnits, benchSlots);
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

  // Đánh dấu Xẻng / Chảo nếu bài cần Ấn — ưu tiên tộc/hệ đang active bậc cao (vd: 5/6 Vệ Sĩ bạc > 1/3 Heartsteel đồng)
  const missingEmblems = rankEmblemByActiveTraits(
    Array.from(needs.emblems)
      .filter((embApi) => !owned.emblems.includes(embApi) && !alloc.fullItemApis.has(embApi))
      .map((embApi) => maps.emblemMap.get(embApi))
      .filter(Boolean),
    pinnedComp,
    activeTraits,
    maps
  );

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

  // Chỉ quét các món còn thiếu trên những tướng CHƯA đủ 3 đồ (đã đủ 3 đồ sẽ tự đẩy sang tướng khác!)
  const craftTargets = alloc.activeNeeds.filter((n) => Array.isArray(n.composition) && n.composition.length >= 2 && !n.isEmblem);
  for (const need of craftTargets) {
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
          holderCount: need.holderCount,
          canCraftNow: canFinishNow,
        };
      }
    };

    handleSide(a, b, hasB);
    if (b !== a) handleSide(b, a, hasA);
  }

  // Fallback nhẹ nếu tất cả tướng trong giáo án đã đủ 3 đồ
  if (alloc.allUnitsFull) {
    for (const c of allComponents) {
      const slot = compStats.get(c.apiName);
      if (slot && slot.score === 0) {
        slot.score = /Spatula|FryingPan/i.test(c.apiName) ? 2.5 : /BFSword|RecurveBow|NeedlesslyLargeRod|ChainVest|GiantsBelt/i.test(c.apiName) ? 1.5 : 1;
      }
    }
  } else {
    // Cộng điểm nhẹ cho mảnh thuộc đồ chưa full nhưng chưa có công thức
    for (const need of craftTargets) {
      for (const cApi of need.composition) {
        const slot = compStats.get(cApi);
        if (slot && slot.score === 0) { slot.score = 1.5; slot.missingCount = 1; }
      }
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
    if (alloc.allUnitsFull) {
      tier = r.score >= 2 ? 'B' : 'C';
    } else if (r.score > 0) {
      if (r.canCraftNow || hasExactEmblemRecipe || (idx < 2 && r.score >= 7)) tier = 'S';
      else if (r.emblemHint || r.score >= 5 || idx < 4) tier = 'A';
      else tier = 'B';
    }
    const slotNote = r.bestCraft && r.bestCraft.holderCount > 0 ? ` (${r.bestCraft.holderCount}/3)` : '';
    const carryText = r.bestCraft?.carryName ? ` cho ${r.bestCraft.carryName}${slotNote}` : '';
    let reason = alloc.allUnitsFull ? 'Đã đủ đồ chủ lực — lấy mảnh linh hoạt' : 'Ít dùng trong bài đã ghim';
    if (r.emblemHint) reason = hasExactEmblemRecipe ? `Ghép ${r.emblemHint}` : r.emblemHint;
    else if (r.canCraftNow && r.bestCraft) reason = `Ghép ngay ${r.bestCraft.itemName}${carryText}`;
    else if (r.bestCraft) reason = `Hướng tới ${r.bestCraft.itemName}${carryText}`;
    else if (r.score > 0 && !alloc.allUnitsFull) reason = 'Mảnh phụ của bài đang ghim';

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

// Ánh xạ chính xác 33 Tạo tác Mùa 19 theo nhóm vai trò (dựa trên mô tả CDragon tiếng Việt)
const ARTIFACT_ROLE_MAP = {
  ad: [
    'DA_Artifact_NavoriFlickerblade', 'DA_Artifact_GoldCollector', 'DA_Artifact_SnipersFocus',
    'DA_Artifact_RapidFireCannon', 'DA_Artifact_GamblersBlade', 'DA_Artifact_Fishbones',
    'DA_Artifact_WitsEnd', 'DA_Artifact_CappaJuice', 'DA_Artifact_InfinityForce', 'DA_Artifact_StatikkShiv',
  ],
  ap: [
    'DA_Artifact_Manazane', 'DA_Artifact_Dawncore', 'DA_Artifact_LichBane',
    'DA_Artifact_LudensTempest', 'DA_Artifact_BlightingJewel', 'DA_Artifact_HorizonFocus',
    'DA_Artifact_ZhonyasParadox', 'DA_Artifact_StatikkShiv', 'DA_Artifact_EternalPact',
    'DA_Artifact_CappaJuice', 'DA_Artifact_NavoriFlickerblade', 'DA_Artifact_InfinityForce',
  ],
  fighter: [
    'DA_Artifact_DeathsDefiance', 'DA_Artifact_TitanicHydra', 'DA_Artifact_HellfireHatchet',
    'DA_Artifact_SilvermereDawn', 'DA_Artifact_Hullcrusher', 'DA_Artifact_SeekersArmguard',
    'DA_Artifact_Mittens', 'DA_Artifact_InfinityForce', 'DA_Artifact_ZhonyasParadox',
    'DA_Item_Artifact_TalismanOfAscension',
  ],
  tank: [
    'DA_Artifact_TheIndomitable', 'DA_Artifact_MogulsMail', 'DA_Artifact_LightshieldCrest',
    'DA_Artifact_ForbiddenIdol', 'DA_Artifact_AegisOfDusk', 'DA_Artifact_AegisOfDawn',
    'DA_Artifact_VoidGauntlet', 'DA_Artifact_Hullcrusher', 'DA_Item_Artifact_TalismanOfAscension',
  ],
};

function getChampRoleBuckets(champ) {
  const role = String(champ?.role || '');
  if (/Tank/i.test(role)) return ['tank'];
  if (/Fighter|Assassin/i.test(role)) return ['fighter'];
  if (/MagicMarksman/i.test(role)) return ['ad', 'ap'];
  if (/Marksman|AttackCaster|AttackSpecialist/i.test(role)) return ['ad'];
  if (/MagicCaster|MagicSpecialist|Hybrid/i.test(role)) return ['ap'];
  return ['ad', 'ap'];
}

function findBestUnitForArtifact(itemApi, alloc, maps) {
  if (!alloc || !Array.isArray(alloc.unitProgress) || !alloc.unitProgress.length) return null;
  const openUnits = alloc.unitProgress.filter((u) => !u.isFull);
  const fullUnits = alloc.unitProgress.filter((u) => u.isFull);
  const rankInBucket = (u) => {
    const buckets = getChampRoleBuckets(maps.champMap.get(u.champApi));
    let bestPos = 999;
    for (const b of buckets) {
      const idx = (ARTIFACT_ROLE_MAP[b] || []).indexOf(itemApi);
      if (idx >= 0 && idx < bestPos) bestPos = idx;
    }
    return bestPos;
  };
  let bestOpen = null;
  for (const u of openUnits) {
    const pos = rankInBucket(u);
    if (pos === 999) continue;
    const score = (u.isCarry ? 100 : 0) + u.priority * 12 - pos * 2;
    if (!bestOpen || score > bestOpen.score) bestOpen = { unit: u, pos, isFull: false, score };
  }
  if (bestOpen) return bestOpen;
  let bestFull = null;
  for (const u of fullUnits) {
    const pos = rankInBucket(u);
    if (pos === 999) continue;
    const score = (u.isCarry ? 100 : 0) + u.priority * 12 - pos * 2;
    if (!bestFull || score > bestFull.score) bestFull = { unit: u, pos, isFull: true, score };
  }
  return bestFull;
}

function buildSpecialSuggestions(pinnedComp, ownedItems, maps, allocInput, itemStatsMap, equippedUnits, benchSlots, activeTraits) {
  if (!pinnedComp) return { emblems: [], artifacts: [], radiant: [] };
  const owned = normalizeOwnedItems(ownedItems);
  const needs = inferCompNeeds(pinnedComp, maps);
  const alloc = allocInput || buildItemAllocation(pinnedComp, ownedItems, maps, equippedUnits, benchSlots);

  // 1. Ấn chuẩn của bài (ưu tiên Ấn chưa có và tộc/hệ đang kích mốc cao nhất trên sân)
  const emblems = rankEmblemByActiveTraits(
    Array.from(needs.emblems)
      .map((api) => {
        const it = maps.emblemMap.get(api);
        if (!it) return null;
        const isOwned = owned.emblems.includes(api);
        return {
          apiName: api,
          itemApi: api,
          name: it.name || api,
          iconPath: it.iconPath || '',
          tier: isOwned ? 'B' : 'S',
          owned: isOwned,
          targetCarry: '',
          reason: isOwned ? 'Đã có Ấn này' : 'Ấn chuẩn nên ưu tiên nhất của bài',
        };
      })
      .filter(Boolean),
    pinnedComp,
    activeTraits,
    maps
  )
    .sort((a, b) => Number(a.owned) - Number(b.owned))
    .map(({ apiName, ...rest }) => rest);

  // 2. Tạo tác gợi ý theo role các tướng CHƯA đủ 3 đồ (tự đổi tướng khi carry đủ 3/3)
  const openUnits = alloc.unitProgress.filter((u) => !u.isFull);
  const candidateArtUnits = openUnits.length ? openUnits : alloc.unitProgress;
  const artOut = [];
  const usedArt = new Set();
  for (const u of candidateArtUnits) {
    if (artOut.length >= 4) break;
    const buckets = getChampRoleBuckets(maps.champMap.get(u.champApi));
    const list = [];
    for (const b of buckets) for (const a of ARTIFACT_ROLE_MAP[b] || []) if (!list.includes(a)) list.push(a);
    const rankedList = list
      .filter((api) => maps.artifactMap.has(api) && !owned.artifacts.includes(api) && !usedArt.has(api))
      .map((api, idx) => {
        const st = itemStatsMap?.get(api);
        const reliable = st && Number(st.count || 0) >= 15 && st.avp != null;
        const boost = reliable ? Math.max(0, 4.5 - Number(st.avp)) * 4 : 0;
        return { api, idx, score: 100 - idx * 3 + boost };
      })
      .sort((a, b) => b.score - a.score);
    const limitForUnit = u.isCarry ? 2 : 1;
    let added = 0;
    for (const pick of rankedList) {
      if (added >= limitForUnit || artOut.length >= 4) break;
      const it = maps.artifactMap.get(pick.api);
      usedArt.add(pick.api);
      const slotNote = !u.isFull && u.equippedCount > 0 ? ` (${u.equippedCount}/3)` : '';
      artOut.push({
        itemApi: pick.api,
        name: it.name || pick.api,
        iconPath: it.iconPath || '',
        tier: u.isFull ? 'B' : u.isCarry ? 'S' : 'A',
        owned: false,
        targetCarry: u.name,
        reason: u.isFull
          ? `Hợp ${u.name} (đã đủ 3/3 đồ)`
          : `Hợp ${u.name}${slotNote}`,
      });
      added += 1;
    }
  }

  // 3. Đồ Ánh Sáng nâng cấp (ưu tiên bản Ánh Sáng của đồ còn thiếu trên tướng CHƯA đủ 3 đồ!)
  const radOut = [];
  const usedRad = new Set();
  for (const n of alloc.activeNeeds) {
    if (radOut.length >= 4) break;
    const radApi = maps.baseToRadiant.get(n.itemApi);
    if (!radApi || usedRad.has(radApi) || owned.radiant.includes(radApi)) continue;
    const it = maps.radiantMap.get(radApi);
    if (!it) continue;
    usedRad.add(radApi);
    const slotNote = n.holderCount > 0 ? ` (${n.holderCount}/3)` : '';
    radOut.push({
      itemApi: radApi,
      name: it.name || radApi,
      iconPath: it.iconPath || '',
      tier: n.priority >= 3 ? 'S' : 'A',
      owned: false,
      targetCarry: n.carryName || '',
      reason: n.carryName ? `Ánh Sáng chuẩn cho ${n.carryName}${slotNote}` : 'Ánh Sáng chuẩn cho bài',
    });
  }
  // Nếu chưa đủ 4 hoặc tất cả tướng đã full -> thêm nâng cấp thay đồ thường (cần Nam Châm)
  if (radOut.length < 3) {
    for (const fullBase of alloc.fullItemApis) {
      if (radOut.length >= 3) break;
      const radApi = maps.baseToRadiant.get(fullBase);
      if (!radApi || usedRad.has(radApi) || owned.radiant.includes(radApi)) continue;
      const it = maps.radiantMap.get(radApi);
      if (!it) continue;
      usedRad.add(radApi);
      radOut.push({
        itemApi: radApi,
        name: it.name || radApi,
        iconPath: it.iconPath || '',
        tier: 'A',
        owned: false,
        targetCarry: '',
        reason: 'Nâng cấp thay đồ thường (cần Nam Châm)',
      });
    }
  }

  return { emblems, artifacts: artOut, radiant: radOut };
}

function rankArmoryItems(armoryItems, pinnedComp, ownedItems, maps, carouselPriority, itemStatsMap, equippedUnits, benchSlots) {
  const owned = normalizeOwnedItems(ownedItems);
  const carouselMap = new Map((carouselPriority || []).map((c) => [c.componentApi, c]));
  const needs = pinnedComp ? inferCompNeeds(pinnedComp, maps) : null;
  const alloc = pinnedComp ? buildItemAllocation(pinnedComp, ownedItems, maps, equippedUnits, benchSlots) : null;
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
        if (owned.emblems.includes(itemApi)) {
          tier = 'B';
          reason = 'Đã có Ấn này — chỉ lấy nếu cần mốc cao hơn';
        } else if (needs.emblems.has(itemApi)) {
          tier = 'S';
          reason = 'Ấn chuẩn của bài đang ghim';
        } else {
          tier = 'C';
          reason = 'Không thuộc tộc/hệ chính của bài';
        }
      } else if (maps.artifactMap.has(itemApi)) {
        const reliableStat = statObj && Number(statObj.count || 0) >= 15;
        if (owned.artifacts.includes(itemApi)) {
          tier = 'B';
          targetCarry = '';
          reason = 'Đã có Tạo tác này';
        } else if (needs.artifacts.has(itemApi) && !alloc?.fullItemApis.has(itemApi)) {
          tier = 'S';
          reason = 'Tạo tác trấn phái của bài';
        } else {
          const hitUnit = findBestUnitForArtifact(itemApi, alloc, maps);
          if (hitUnit && !hitUnit.isFull) {
            const u = hitUnit.unit;
            const slotNote = u.equippedCount > 0 ? ` (${u.equippedCount}/3)` : '';
            tier = u.isCarry ? 'S' : 'A';
            targetCarry = u.name;
            craftHint = `${itemObj?.name || itemApi} -> ${u.name}${slotNote}`;
            reason = `Hợp ${u.name}${slotNote}`;
          } else if (hitUnit && hitUnit.isFull) {
            tier = 'B';
            targetCarry = '';
            reason = `Hợp ${hitUnit.unit.name} nhưng đã đủ 3 đồ`;
          } else if (reliableStat && (statObj.tier === 'S' || statObj.tier === 'A')) {
            tier = 'A';
            reason = `Tạo tác mạnh theo meta (AVP ${Number(statObj.avp).toFixed(2)})`;
          } else {
            tier = 'B';
            reason = 'Tạo tác tình huống';
          }
        }
      } else if (maps.radiantMap.has(itemApi)) {
        const reliableStat = statObj && Number(statObj.count || 0) >= 15;
        const hitActive = baseApi ? alloc?.activeNeeds.find((n) => n.itemApi === baseApi) : null;
        const isFullUpgrade = Boolean(baseApi && alloc?.fullItemApis.has(baseApi));
        if (owned.radiant.includes(itemApi)) {
          tier = 'B';
          targetCarry = '';
          reason = 'Đã có bản Ánh Sáng này';
        } else if (needs.radiant.has(itemApi) || hitActive) {
          tier = hitActive && hitActive.priority < 3 ? 'A' : 'S';
          targetCarry = hitActive?.carryName || primaryCarry;
          const slotNote = hitActive && hitActive.holderCount > 0 ? ` (${hitActive.holderCount}/3)` : '';
          craftHint = `${itemObj?.name || itemApi}${targetCarry ? ` -> ${targetCarry}${slotNote}` : ''}`;
          reason = hitActive
            ? `Ánh Sáng chuẩn cho ${targetCarry || 'tướng chưa đủ 3 đồ'}${slotNote}`
            : 'Ánh Sáng nâng cấp đồ chuẩn';
        } else if (isFullUpgrade) {
          tier = 'A';
          targetCarry = '';
          reason = 'Nâng cấp thay đồ thường (cần Nam Châm)';
        } else if (reliableStat && statObj.tier === 'S') {
          tier = 'A';
          reason = `Ánh Sáng chỉ số cao (AVP ${Number(statObj.avp).toFixed(2)})`;
        } else {
          tier = 'B';
          reason = 'Ánh Sáng thay thế';
        }
      } else if (baseApi) {
        const hitActive = alloc?.activeNeeds.find((n) => n.itemApi === baseApi);
        const alreadyFullOnly = Boolean(alloc?.fullItemApis.has(baseApi));
        if (hitActive) {
          tier = hitActive.priority >= 3 ? 'S' : 'A';
          targetCarry = hitActive.carryName || primaryCarry;
          const slotNote = hitActive.holderCount > 0 ? ` (${hitActive.holderCount}/3)` : '';
          craftHint = `${hitActive.itemName}${targetCarry ? ` -> ${targetCarry}${slotNote}` : ''}`;
          reason = hitActive.priority >= 3
            ? `Đồ chuẩn cho ${targetCarry || 'chủ lực chưa đủ 3 đồ'}${slotNote}`
            : `Ưu tiên cho ${targetCarry || 'tướng phụ'}${slotNote}`;
        } else if (alreadyFullOnly) {
          tier = 'B';
          targetCarry = '';
          reason = 'Tướng cầm món này đã đủ 3 đồ — ưu tiên đồ khác';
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
    isHighValueItem: hasEmblemWord || /tao tac|anh sang|vuong mien|xeng vang|chao vang/.test(txt),
    isItem: hasEmblemWord || /trang bi|manh trang bi|tao tac|anh sang|bua ren|lo ren|\bitem\b/.test(txt),
    isCombat: /sat thuong|giap|khang phep|\bmau\b|toc do danh|hoi phuc|chi mang|cong kich|phep/.test(txt),
    isLateLevel: /cap 8|cap 9|cap 10|len cap/.test(txt),
  };
}

function rankAugments(augmentCards, pinnedComp, maps) {
  const needs = pinnedComp ? inferCompNeeds(pinnedComp, maps) : null;
  const levelling = String(pinnedComp?.metaStats?.levelling || pinnedComp?.name || '').toLowerCase();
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
      } else if (pinnedComp && isRerollComp && kw.isReroll && !kw.isLateLevel) {
        tier = 'A';
        reason = 'Hỗ trợ lối chơi Reroll của bài';
      } else if (pinnedComp && isFastComp && kw.isEcon) {
        tier = 'A';
        reason = 'Hỗ trợ đẩy cấp Fast 8/9';
      } else if (kw.isHighValueItem) {
        tier = 'A';
        reason = 'Tài nguyên đặc biệt (Ấn / Tạo tác / Ánh Sáng)';
      } else if (pinnedComp && isRerollComp && kw.isLateLevel) {
        tier = 'C';
        reason = 'Thiên về lên cấp muộn (ít hợp bài Reroll)';
      } else if (kw.isItem || kw.isCombat || kw.isEcon) {
        tier = 'B';
        reason = kw.isItem ? 'Bổ sung trang bị chung' : kw.isCombat ? 'Tăng sức mạnh giao tranh chung' : 'Bổ sung kinh tế linh hoạt';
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

function isFastLevelComp(pinnedComp) {
  if (!pinnedComp) return false;
  const txt = `${pinnedComp?.metaStats?.levelling || ''} ${pinnedComp?.name || ''}`.toLowerCase();
  if (/reroll|cham|slow\s*roll/.test(txt)) return false;
  return /fast\s*[89]|cap\s*[89]/.test(txt);
}

function getChampHighlightTargetStar(champApi, pinnedComp, needs) {
  if (!needs || !champApi || !needs.champions.has(champApi)) return 0;
  const isRerollTarget = needs.rerollTargets.has(champApi);
  const isCarry = needs.carries.has(champApi);
  if (isRerollTarget) return 3;
  // Bài fast cấp: chủ lực lên 2★ là tắt highlight; các bài khác chủ lực giữ đến 3★
  if (isCarry) return isFastLevelComp(pinnedComp) ? 2 : 3;
  // Tướng kích hệ trong khung: với TẤT CẢ các bài cứ lên 2★ là tắt highlight
  return 2;
}

function annotateShopSlots(shopSlots, pinnedComp, ownedChamps, maps, champStars) {
  const needs = pinnedComp ? inferCompNeeds(pinnedComp, maps) : null;
  const ownedSet = new Set(toUniqueStringArray(ownedChamps));
  const starsMap = champStars && typeof champStars === 'object' ? champStars : {};

  return (Array.isArray(shopSlots) ? shopSlots : []).map((slot, i) => {
    const idx = Number.isInteger(slot?.idx) ? slot.idx : i;
    const champApi = String(slot?.champApi || '').trim();
    const champObj = maps.champMap.get(champApi) || null;
    const cost = Number(slot?.cost ?? champObj?.cost ?? 1);
    const inCompRaw = Boolean(needs && champApi && needs.champions.has(champApi));
    const isCarry = Boolean(needs && champApi && needs.carries.has(champApi));
    const isRerollTarget = Boolean(needs && champApi && needs.rerollTargets.has(champApi));
    const targetStar = getChampHighlightTargetStar(champApi, pinnedComp, needs);
    const starLevel = Number(starsMap[champApi] || 0);
    const completedStar = Boolean(inCompRaw && targetStar > 0 && starLevel >= targetStar);
    const inPinnedComp = inCompRaw && !completedStar;
    const starCue = Boolean(slot?.starCue);

    let highlightRole = null;
    if (inPinnedComp) {
      if (isCarry) highlightRole = 'carry';
      else if (isRerollTarget) highlightRole = 'reroll';
      else highlightRole = 'core';
    }

    return {
      idx,
      champApi,
      name: champObj?.name || champApi,
      iconPath: champObj?.iconPath || '',
      cost: Number.isFinite(cost) ? cost : 1,
      inPinnedComp,
      inCompRaw,
      completedStar,
      starLevel,
      targetStar,
      isCarry,
      isRerollTarget,
      highlightRole,
      owned: ownedSet.has(champApi),
      starCue,
    };
  });
}

function buildComponentCounts(ownedItems, benchSlots) {
  const counts = {};
  if (Array.isArray(benchSlots) && benchSlots.length > 0) {
    for (const s of benchSlots) {
      const api = String(s?.itemApi || '').trim();
      if (!api || !/^DA_Component_/i.test(api)) continue;
      counts[api] = (counts[api] || 0) + 1;
    }
  }
  // Đảm bảo mọi mảnh người chơi tích tay (không nằm trong benchSlots) vẫn được tính tối thiểu = 1
  for (const api of ownedItems?.components || []) {
    if (!api) continue;
    if (!counts[api]) counts[api] = 1;
  }
  return counts;
}

function buildCraftableNow(ownedItems, benchSlots, pinnedComp, maps, itemStatsMap, equippedUnits) {
  const counts = buildComponentCounts(ownedItems, benchSlots);
  const compKeys = Object.keys(counts);
  if (!compKeys.length) return [];

  const alloc = pinnedComp ? buildItemAllocation(pinnedComp, ownedItems, maps, equippedUnits, benchSlots) : null;
  const activeMap = new Map();
  if (alloc) {
    for (const n of alloc.activeNeeds) {
      if (!activeMap.has(n.itemApi) || n.priority > activeMap.get(n.itemApi).priority) {
        activeMap.set(n.itemApi, n);
      }
    }
  }

  const out = [];
  for (const [, it] of maps.completedMap.entries()) {
    const rec = Array.isArray(it.composition) ? it.composition : [];
    if (rec.length !== 2) continue;
    const [a, b] = rec;
    if (a === b) {
      if ((counts[a] || 0) < 2) continue;
    } else {
      if ((counts[a] || 0) < 1 || (counts[b] || 0) < 1) continue;
    }

    const stat = itemStatsMap?.get(it.apiName);
    const avp = Number.isFinite(Number(stat?.avp)) ? Number(stat.avp) : null;
    const hitActive = activeMap.get(it.apiName) || null;
    const alreadyFullOnly = Boolean(alloc?.fullItemApis.has(it.apiName));

    let tag = 'flex';
    let tier = avp != null && avp <= 4.35 ? 'A' : 'B';
    let priority = 10 + (avp != null ? Math.max(0, 5.0 - avp) * 10 : 0);
    let reason = avp != null ? `Đồ linh hoạt đầu game (AVP ${avp.toFixed(2)})` : 'Có thể ghép giữ máu ngay';

    if (hitActive) {
      const slotNote = hitActive.holderCount > 0 ? ` (${hitActive.holderCount}/3)` : '';
      const who = hitActive.carryName ? `cho ${hitActive.carryName}${slotNote}` : 'của bài đang ghim';
      if (hitActive.priority >= 3) {
        tag = 'bis';
        tier = 'S';
        priority = 100 + hitActive.priority * 5 + (avp != null ? Math.max(0, 5.0 - avp) * 10 : 0);
        reason = `Đồ chuẩn ghép ngay ${who}`;
      } else {
        tag = 'slam';
        tier = 'A';
        priority = 65 + hitActive.priority * 5 + (avp != null ? Math.max(0, 5.0 - avp) * 10 : 0);
        reason = hitActive.carryName ? `Ghép tiếp ${who}` : 'Đồ giữ máu / phụ trợ của bài đang ghim';
      }
    } else if (alreadyFullOnly) {
      tag = 'flex';
      tier = 'B';
      priority = 3 + (avp != null ? Math.max(0, 5.0 - avp) * 2 : 0);
      reason = 'Tướng cầm món này đã đủ 3 đồ — ưu tiên ghép đồ khác';
    }

    const objA = maps.compMap.get(a);
    const objB = maps.compMap.get(b);
    out.push({
      itemApi: it.apiName,
      name: it.name || it.apiName,
      iconPath: it.iconPath || '',
      tag,
      tier,
      priority,
      reason,
      pair: [
        { apiName: a, name: objA?.name || a, iconPath: objA?.iconPath || '' },
        { apiName: b, name: objB?.name || b, iconPath: objB?.iconPath || '' },
      ],
    });
  }

  out.sort((x, y) => y.priority - x.priority || x.name.localeCompare(y.name, 'vi'));
  return out.slice(0, 8);
}

function evaluateLiveState(rawState, comps, gameData, itemStats) {
  const maps = buildLookupMaps(gameData);
  const itemStatsMap = buildItemStatsMap(itemStats);
  const compList = Array.isArray(comps) ? comps : [];
  const ownedItems = normalizeOwnedItems(rawState?.ownedItems);
  const ownedChamps = toUniqueStringArray(rawState?.ownedChamps);
  const champStars = rawState?.champStars && typeof rawState.champStars === 'object' ? rawState.champStars : {};
  const pinnedComp = rawState?.pinnedCompId
    ? compList.find((c) => c && c.id === rawState.pinnedCompId) || null
    : null;

  const cvIn = rawState?.cvEvents || {};
  const benchSlotsIn = Array.isArray(cvIn.itemBench?.slots) ? cvIn.itemBench.slots : [];
  const equippedUnitsIn = Array.isArray(cvIn.equipped?.units) ? cvIn.equipped.units : [];
  const activeTraitsIn = Array.isArray(cvIn.activeTraits?.traits) ? cvIn.activeTraits.traits : [];
  const rankedComps = rankComps(compList, ownedItems, ownedChamps, maps);
  const allocation = buildItemAllocation(pinnedComp, ownedItems, maps, equippedUnitsIn, benchSlotsIn);
  const carouselPriority = buildCarouselPriority(pinnedComp, ownedItems, maps, itemStatsMap, equippedUnitsIn, benchSlotsIn, activeTraitsIn);
  const componentCounts = buildComponentCounts(ownedItems, benchSlotsIn);
  const craftableNow = buildCraftableNow(ownedItems, benchSlotsIn, pinnedComp, maps, itemStatsMap, equippedUnitsIn);
  const specialSuggestions = buildSpecialSuggestions(pinnedComp, ownedItems, maps, allocation, itemStatsMap, equippedUnitsIn, benchSlotsIn, activeTraitsIn);
  const shopSlots = annotateShopSlots(cvIn.shop?.slots, pinnedComp, ownedChamps, maps, champStars);
  const armoryItems = rankArmoryItems(cvIn.armory?.items, pinnedComp, ownedItems, maps, carouselPriority, itemStatsMap, equippedUnitsIn, benchSlotsIn);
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
            const needsPinned = inferCompNeeds(pinnedComp, maps);
            const targetStar = getChampHighlightTargetStar(u.championApiName, pinnedComp, needsPinned);
            const starLevel = Number(champStars[u.championApiName] || 0);
            return {
              championApiName: u.championApiName,
              name: ch?.name || u.championApiName,
              cost: ch?.cost || 1,
              iconPath: ch?.iconPath || '',
              isCarry: Boolean(u.isCarry),
              isThreeStar: Boolean(u.isThreeStar),
              targetStar,
              starLevel,
              stopHighlight: Boolean(targetStar > 0 && starLevel >= targetStar),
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
      itemBench: {
        visible: Boolean(cvIn.itemBench?.visible),
        updatedAt: cvIn.itemBench?.updatedAt || null,
        occupiedCol0: Number(cvIn.itemBench?.occupiedCol0 || 0),
        items: Array.isArray(cvIn.itemBench?.items) ? cvIn.itemBench.items : [],
        slots: (Array.isArray(cvIn.itemBench?.slots) ? cvIn.itemBench.slots : []).map((s) => {
          const it = maps.allItemsMap.get(s.itemApi);
          return {
            col: Number(s.col || 0),
            row: Number(s.row || 0),
            itemApi: s.itemApi,
            name: it?.name || s.itemApi,
            category: it?._cat || 'completed',
            iconPath: it?.iconPath || '',
            score: s.score,
          };
        }),
      },
      activeTraits: {
        visible: Boolean(cvIn.activeTraits?.visible),
        updatedAt: cvIn.activeTraits?.updatedAt || null,
        traits: (Array.isArray(cvIn.activeTraits?.traits) ? cvIn.activeTraits.traits : []).map((tr) => {
          const obj = maps.traitMap.get(tr.traitApi);
          return {
            row: Number(tr.row || 0),
            traitApi: tr.traitApi,
            name: obj?.name || tr.traitApi,
            iconPath: obj?.iconPath || '',
            tier: tr.tier || 'inactive',
            active: Boolean(tr.active),
            score: tr.score,
          };
        }),
      },
      equipped: {
        visible: Boolean(cvIn.equipped?.visible),
        updatedAt: cvIn.equipped?.updatedAt || null,
        bars: Number(cvIn.equipped?.bars || 0),
        units: equippedUnitsIn,
        items: (Array.isArray(cvIn.equipped?.items) ? cvIn.equipped.items : []).map((api) => {
          const it = maps.allItemsMap.get(api);
          return it ? { itemApi: api, name: it.name, iconPath: it.iconPath, category: it._cat } : { itemApi: api, name: api, iconPath: '', category: 'completed' };
        }),
      },
    },
    derived: {
      topComps: rankedComps.slice(0, 5),
      rankedCount: rankedComps.length,
      carouselPriority,
      componentCounts,
      craftableNow,
      unitProgress: allocation.unitProgress,
      allUnitsFull: allocation.allUnitsFull,
      specialSuggestions,
      isFastComp: isFastLevelComp(pinnedComp),
      suggestedLootTableId: rawState?.suggestedLootTableId || null,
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
  isFastLevelComp,
  getChampHighlightTargetStar,
  buildItemAllocation,
  buildSpecialSuggestions,
  scoreComp,
  rankComps,
  buildCarouselPriority,
  rankArmoryItems,
  rankAugments,
  annotateShopSlots,
  buildCraftableNow,
  evaluateLiveState,
};
