const { getMetaTftRankInfo } = require('./metaFilter');

const TANK_ITEM_REGEX =
  /Warmog|Gargoyle|Crownguard|Bramble|DragonsClaw|Sunfire|Evenshroud|ProtectorsVow|Steadfast|Redemption|SpiritVisage|IonicSpark|GargoyleStoneplate/i;

function formatLevellingVi(levelling) {
  const s = String(levelling || '').trim();
  if (/Fast 9/i.test(s)) return 'Fast 9';
  if (/Fast 8/i.test(s)) return 'Fast 8';
  const m = s.match(/lvl\s*(\d+)/i);
  if (m) return `Reroll Cấp ${m[1]}`;
  return s || 'Chuẩn';
}

function resolveChampion(apiName, champByApi, champByLower) {
  if (!apiName) return null;
  if (champByApi.has(apiName)) return champByApi.get(apiName);
  const lower = String(apiName).toLowerCase();
  if (champByLower.has(lower)) return champByLower.get(lower);
  return null;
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

function isTankBuild(unit, buildItems) {
  if (!unit) return false;
  if (/Tank/i.test(unit.role || '')) return true;
  if (Array.isArray(buildItems) && buildItems.some((id) => TANK_ITEM_REGEX.test(id || ''))) {
    if (!/Carry|Caster|Marksman|Specialist|Assassin/i.test(unit.role || '')) return true;
  }
  return false;
}

async function fetchLiveMetaComps(gameData) {
  if (!gameData?.champions?.length) {
    throw new Error('Chưa có dữ liệu tướng để đồng bộ Meta.');
  }

  const setMutator = gameData.setMutator || `TFTSet${gameData.setNumber || 19}`;
  const rankInfo = getMetaTftRankInfo(gameData);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);

  let compsJson;
  let statsJson;
  try {
    const [cdRes, stRes] = await Promise.all([
      fetch(`https://api-hc.metatft.com/tft-comps-api/comps_data?queue=1100`, {
        signal: controller.signal,
      }),
      fetch(`https://api-hc.metatft.com/tft-comps-api/comps_stats?queue=1100&days=2${rankInfo.query}`, {
        signal: controller.signal,
      }),
    ]);

    if (!cdRes.ok || !stRes.ok) {
      throw new Error(`Không thể tải dữ liệu Meta thực tế (HTTP ${cdRes.status}/${stRes.status}).`);
    }
    compsJson = await cdRes.json();
    statsJson = await stRes.json();
  } finally {
    clearTimeout(timer);
  }

  const champByApi = new Map(gameData.champions.map((c) => [c.apiName, c]));
  const champByLower = new Map(gameData.champions.map((c) => [String(c.apiName).toLowerCase(), c]));
  const traitByApi = new Map((gameData.traits || []).map((t) => [t.apiName, t]));
  const augByApi = new Map((gameData.augments || []).map((a) => [a.apiName, a]));
  const completedMap = new Map((gameData.completedItems || []).filter((i) => i && !/CHANGEME/i.test(i.apiName || '')).map((i) => [i.apiName, i]));
  const artifactMap = new Map((gameData.artifacts || []).filter((i) => i && !/CHANGEME/i.test(i.apiName || '')).map((i) => [i.apiName, i]));
  const emblemMap = new Map((gameData.emblems || []).filter((i) => i && !/CHANGEME/i.test(i.apiName || '')).map((i) => [i.apiName, i]));
  const compMap = new Map((gameData.components || []).map((i) => [i.apiName, i]));
  const allEquipMap = new Map([...completedMap, ...artifactMap, ...emblemMap]);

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
      top4: Number(top4.toFixed(1)),
      winrate: Number(winrate.toFixed(1)),
      count: total,
    });
  }

  const clusterId = compsJson?.results?.data?.cluster_id || '';
  const traitByName = new Map((gameData.traits || []).map((t) => [t.name, t]));
  const rawClusters = Object.values(compsJson?.results?.data?.cluster_details || {});
  const candidates = [];

  for (const cl of rawClusters) {
    const idStr = String(cl.Cluster);
    const st = statsByCluster.get(idStr) || {
      avp: Number((cl.overall?.avg || 4.5).toFixed(2)),
      top4: 50.0,
      winrate: 12.0,
      count: Number(cl.overall?.count || 0),
    };
    if (st.count < 50) continue;

    const units = String(cl.units_string || '')
      .split(',')
      .map((s) => resolveChampion(s.trim(), champByApi, champByLower))
      .filter(Boolean);
    if (units.length < 5) continue;

    candidates.push({ cl, st, units });
  }

  // Adaptive sample threshold: keep 3000 when patch is mature, lower early in a new patch
  let minSampleCount = 50;
  for (const threshold of [3000, 1500, 500, 200, 100, 50]) {
    const n = candidates.filter((e) => e.st.count >= threshold).length;
    if (n >= 20) {
      minSampleCount = threshold;
      break;
    }
  }
  const enriched = candidates.filter((e) => e.st.count >= minSampleCount);
  enriched.sort((a, b) => a.st.avp - b.st.avp);

  const countsDesc = enriched.map((e) => e.st.count).sort((a, b) => b - a);
  const matureHotCount = countsDesc.filter((c) => c >= 25000).length;
  const hotCountThreshold =
    matureHotCount >= 10
      ? 25000
      : countsDesc[Math.min(countsDesc.length - 1, Math.max(0, Math.floor(countsDesc.length * 0.45)))] || 500;
  const antiMaxThreshold = matureHotCount >= 10 ? 35000 : Math.max(hotCountThreshold * 1.4, hotCountThreshold + 1);

  const buildCompBaseTitle = (cl, idxFallback = 0) => {
    const parts = [];
    for (const n of cl.name || []) {
      const label =
        n.type === 'trait'
          ? traitByApi.get(n.name)?.name
          : n.type === 'augment'
            ? augByApi.get(n.name)?.name
            : resolveChampion(n.name, champByApi, champByLower)?.name;
      if (label && parts[parts.length - 1] !== label) {
        parts.push(label);
      }
    }
    return parts.join(' ') || `Đội hình Meta #${idxFallback + 1}`;
  };

  const picked = [];
  const usedIds = new Set();
  const usedTitles = new Set();

  // 16 Hot Meta: high playrate + best AVP
  for (const entry of enriched) {
    if (picked.length >= 16) break;
    if (entry.st.count >= hotCountThreshold) {
      const key = `${buildCompBaseTitle(entry.cl)}|${formatLevellingVi(entry.cl.levelling)}`;
      if (usedTitles.has(key)) continue;
      picked.push({ ...entry, tag: 'Hot Meta' });
      usedIds.add(String(entry.cl.Cluster));
      usedTitles.add(key);
    }
  }

  // 8 Anti-Meta: lower playrate (uncontested) + strong AVP
  for (const entry of enriched) {
    if (picked.length >= 24) break;
    const cid = String(entry.cl.Cluster);
    if (!usedIds.has(cid) && entry.st.count < antiMaxThreshold) {
      const key = `${buildCompBaseTitle(entry.cl)}|${formatLevellingVi(entry.cl.levelling)}`;
      if (usedTitles.has(key)) continue;
      picked.push({ ...entry, tag: 'Anti-Meta' });
      usedIds.add(cid);
      usedTitles.add(key);
    }
  }

  // Fill remaining slots up to 24 if needed
  for (const entry of enriched) {
    if (picked.length >= 24) break;
    const cid = String(entry.cl.Cluster);
    if (!usedIds.has(cid)) {
      const key = `${buildCompBaseTitle(entry.cl)}|${formatLevellingVi(entry.cl.levelling)}`;
      if (usedTitles.has(key)) continue;
      picked.push({ ...entry, tag: entry.st.count >= hotCountThreshold ? 'Hot Meta' : 'Anti-Meta' });
      usedIds.add(cid);
      usedTitles.add(key);
    }
  }

  // Fetch real early-game HP-saving boards (Level 4, 5, 6) from comp_details
  const earlyBoardsByCluster = new Map();
  async function fetchEarlyForCluster(clId) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15000);
    try {
      const qs = clusterId
        ? `comp=${encodeURIComponent(clId)}&cluster_id=${encodeURIComponent(clusterId)}&queue=1100${rankInfo.query}`
        : `comp=${encodeURIComponent(clId)}&queue=1100${rankInfo.query}`;
      const res = await fetch(`https://api-hc.metatft.com/tft-comps-api/comp_details?${qs}`, {
        signal: ctrl.signal,
      });
      if (!res.ok) return [];
      const json = await res.json();
      const earlyOpts = json?.results?.early_options || {};
      const out = [];

      for (const lv of [4, 5, 6]) {
        const list = Array.isArray(earlyOpts[String(lv)]) ? earlyOpts[String(lv)] : [];
        if (!list.length) continue;

        const valid = list
          .map((opt) => {
            const unitObjs = String(opt.unit_list || '')
              .split('&')
              .map((u) => resolveChampion(u.trim(), champByApi, champByLower))
              .filter(Boolean);
            return { opt, unitObjs };
          })
          .filter((x) => x.unitObjs.length >= Math.max(2, lv - 1));

        if (!valid.length) continue;
        const reliable = valid.filter((x) => Number(x.opt.count || 0) >= 30);
        const pool = reliable.length ? reliable : valid;

        // Stability score: prioritize round winrate (HP saving) and strong AVP
        pool.sort((a, b) => {
          const sa = (Number(a.opt.win || 0) * 100) - (Number(a.opt.avg || 4.5) - 4.0) * 8;
          const sb = (Number(b.opt.win || 0) * 100) - (Number(b.opt.avg || 4.5) - 4.0) * 8;
          return sb - sa;
        });

        const best = pool[0];
        const tCounts = new Map();
        for (const u of best.unitObjs) {
          for (const tr of u.traits || []) {
            tCounts.set(tr, (tCounts.get(tr) || 0) + 1);
          }
        }
        const activeTraits = [];
        for (const [tName, cnt] of tCounts.entries()) {
          const tr = traitByName.get(tName);
          if (!tr || tr.isUnique) continue;
          let reached = null;
          for (const eff of tr.effects || []) {
            if (cnt >= eff.minUnits) reached = eff;
            else break;
          }
          if (reached) {
            activeTraits.push({
              name: tr.name,
              iconPath: tr.iconPath,
              count: cnt,
              minUnits: reached.minUnits,
              tier: reached.tier,
            });
          }
        }
        activeTraits.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));

        out.push({
          level: lv,
          units: best.unitObjs.sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'vi')).map((u) => u.apiName),
          winRate: Math.round(Number(best.opt.win || 0) * 1000) / 10,
          avp: Number(Number(best.opt.avg || 4.5).toFixed(2)),
          count: Number(best.opt.count || 0),
          activeTraits,
        });
      }
      earlyBoardsByCluster.set(String(clId), out);
    } catch {
      // Ignore individual cluster detail timeout cleanly
    } finally {
      clearTimeout(t);
    }
  }

  for (let i = 0; i < picked.length; i += 6) {
    await Promise.all(picked.slice(i, i + 6).map((p) => fetchEarlyForCluster(p.cl.Cluster)));
  }

  const metaTftComps = picked.map(({ cl, st, units, tag }, idx) => {
    const levellingVi = formatLevellingVi(cl.levelling);

    const baseTitle = buildCompBaseTitle(cl, idx);
    const name = `${baseTitle} (${levellingVi})`;

    // Map per-unit statistical BIS builds
    const rawBuilds = Array.isArray(cl.builds) ? cl.builds : [];
    const unitBuilds = [];
    const buildItemsByChamp = new Map();

    for (const b of rawBuilds) {
      const champ = resolveChampion(b.unit, champByApi, champByLower);
      if (!champ || buildItemsByChamp.has(champ.apiName)) continue;
      const validItems = (b.buildName || []).filter((itId) => allEquipMap.has(itId)).slice(0, 3);
      if (!validItems.length) continue;
      buildItemsByChamp.set(champ.apiName, validItems);
      unitBuilds.push({
        championApiName: champ.apiName,
        items: validItems,
        avg: b.avg ? Number(Number(b.avg).toFixed(2)) : null,
        isTank: isTankBuild(champ, validItems),
      });
    }

    // Identify Primary Carry & Main Tank from actual statistical builds
    const primaryCarryBuild = unitBuilds.find((b) => !b.isTank) || unitBuilds[0];
    const mainTankBuild = unitBuilds.find((b) => b.isTank && b.championApiName !== primaryCarryBuild?.championApiName) || unitBuilds[1];

    const carries = [];
    if (primaryCarryBuild) carries.push(primaryCarryBuild.championApiName);
    if (mainTankBuild) carries.push(mainTankBuild.championApiName);
    if (!carries.length) {
      const fallbackCarry = [...units].sort((a, b) => b.cost - a.cost)[0];
      if (fallbackCarry) carries.push(fallbackCarry.apiName);
    }

    const bisItems = primaryCarryBuild ? [...primaryCarryBuild.items] : [];

    // Slam items: top tank items + versatile early components from cluster build_items
    const slamSet = new Set();
    if (mainTankBuild) {
      for (const itId of mainTankBuild.items) {
        if (!bisItems.includes(itId)) slamSet.add(itId);
      }
    }
    for (const [itId] of Object.entries(cl.build_items || {})) {
      if (slamSet.size >= 3) break;
      if (completedMap.has(itId) && !bisItems.includes(itId)) slamSet.add(itId);
    }
    const slamItems = Array.from(slamSet).slice(0, 3);

    // Smart 4x7 positioning (frontline rows 0-1, backline rows 3-2)
    const isReroll = /Reroll/i.test(levellingVi);
    const boardChampByApi = new Map(units.map((u) => [u.apiName, u]));
    let rerollTargets = [];
    if (isReroll) {
      const seenStars = new Set();
      for (const id of cl.stars || []) {
        const ch = resolveChampion(id, champByApi, champByLower);
        if (!ch || seenStars.has(ch.apiName) || !boardChampByApi.has(ch.apiName)) continue;
        if (Number(ch.cost) <= 3) {
          seenStars.add(ch.apiName);
          rerollTargets.push(ch.apiName);
          if (rerollTargets.length >= 4) break;
        }
      }
      if (!rerollTargets.length) {
        const priorityPool = [];
        for (const id of [...carries, ...unitBuilds.map((b) => b.championApiName)]) {
          const ch = boardChampByApi.get(id);
          if (ch && Number(ch.cost) <= 3 && !seenStars.has(ch.apiName)) {
            seenStars.add(ch.apiName);
            priorityPool.push(ch.apiName);
          }
        }
        for (const ch of units) {
          if (priorityPool.length >= 3) break;
          if (Number(ch.cost) <= 3 && !seenStars.has(ch.apiName)) {
            seenStars.add(ch.apiName);
            priorityPool.push(ch.apiName);
          }
        }
        rerollTargets = priorityPool.slice(0, 3);
      }
    }
    const rerollSet = new Set(rerollTargets);

    const frontline = [];
    const backline = [];
    for (const u of units) {
      const r = u.stats?.range || 1;
      const uItems = buildItemsByChamp.get(u.apiName) || [];
      if (r <= 2 || isTankBuild(u, uItems)) {
        frontline.push(u);
      } else {
        backline.push(u);
      }
    }

    const fCols = [2, 4, 1, 5, 3, 0, 6];
    const bCols = [0, 6, 3, 1, 5, 2, 4];
    const board = [];
    const primaryCarryApi = primaryCarryBuild?.championApiName;

    frontline.forEach((u, i) => {
      board.push({
        row: i < 4 ? 0 : 1,
        col: fCols[i % fCols.length],
        championApiName: u.apiName,
        items: buildItemsByChamp.get(u.apiName) || [],
        isCarry: u.apiName === primaryCarryApi,
        isThreeStar: rerollSet.has(u.apiName),
      });
    });
    backline.forEach((u, i) => {
      board.push({
        row: i < 4 ? 3 : 2,
        col: bCols[i % bCols.length],
        championApiName: u.apiName,
        items: buildItemsByChamp.get(u.apiName) || [],
        isCarry: u.apiName === primaryCarryApi,
        isThreeStar: rerollSet.has(u.apiName),
      });
    });

    // Angle triggers for Tab 1 (components from BIS + matching emblems + matching augments)
    const triggerComps = new Set();
    for (const itId of [...bisItems, ...slamItems.slice(0, 1)]) {
      const it = completedMap.get(itId);
      for (const cid of it?.composition || []) {
        if (compMap.has(cid)) triggerComps.add(cid);
      }
    }

    const clusterTraitApis = String(cl.traits_string || '')
      .split(',')
      .map((s) => s.trim().replace(/_\d+$/, ''))
      .filter(Boolean);
    const clusterTraitSet = new Set(clusterTraitApis);

    const triggerEmblems = [];
    for (const em of emblemMap.values()) {
      if ((em.associatedTraits || []).some((tid) => clusterTraitSet.has(tid))) {
        triggerEmblems.push(em.apiName);
      }
    }

    const triggerAugs = [];
    for (const n of cl.name || []) {
      if (n.type === 'augment' && augByApi.has(n.name) && !triggerAugs.includes(n.name)) {
        triggerAugs.push(n.name);
      }
    }
    for (const apiName of pickRelevantTraitAugments({
      augments: gameData.augments || [],
      board: board.map((b) => ({
        championApiName: b.championApiName,
        items: b.items,
      })),
      carries: [primaryCarryApi],
      champByApi,
      traitByName,
      exclude: triggerAugs,
      limit: 3 - triggerAugs.length,
    })) {
      triggerAugs.push(apiName);
    }

    const starNames = (cl.stars || [])
      .map((id) => resolveChampion(id, champByApi, champByLower)?.name)
      .filter(Boolean)
      .slice(0, 3);

    const bisNames = bisItems.map((id) => allEquipMap.get(id)?.name).filter(Boolean).join(' + ');
    const compNames = Array.from(triggerComps).map((id) => compMap.get(id)?.name).filter(Boolean).slice(0, 3).join(', ');
    const primaryCarryName = resolveChampion(primaryCarryApi, champByApi, champByLower)?.name || 'chủ lực';
    const mainTankName = resolveChampion(mainTankBuild?.championApiName, champByApi, champByLower)?.name || 'tướng chống chịu';

    const condition =
      tag === 'Anti-Meta'
        ? `Ít nhà tranh bài (${st.count.toLocaleString('vi-VN')} trận thống kê • AVP ${st.avp}). Chốt khi có mảnh ${compNames || 'phù hợp'}${starNames.length ? ` hoặc ra sớm ${starNames.join(', ')}` : ''}, hướng tới ${levellingVi}.`
        : `Đang rất mạnh trong Meta (AVP ${st.avp} • Top 4: ${st.top4}%). Chốt khi mở được mảnh ${compNames || 'chuẩn'} cho ${primaryCarryName} (${bisNames || 'đồ chuẩn'}) và đánh theo nhịp ${levellingVi}.`;

    const earlyMidFrame = /Reroll/i.test(levellingVi)
      ? `Giữ tiền đánh theo nhịp ${levellingVi}, slow-roll tìm 3 sao cho ${starNames.join(', ') || primaryCarryName}; lắp sớm đồ phòng thủ cho ${mainTankName} để giữ máu.`
      : `Dùng khung rẻ tiền kích hệ giữ máu đầu game, ghép tạm đồ cho tướng cầm hộ rồi lên cấp theo nhịp ${levellingVi} để tìm ${primaryCarryName} và hoàn thiện khung.`;

    const primaryCarryObj = resolveChampion(primaryCarryApi, champByApi, champByLower);
    const isMeleeCarry = (primaryCarryObj?.stats?.range || 1) <= 2;
    const positioningTips = isMeleeCarry
      ? `\u0110\u1eb7t ${mainTankName} \u1edf h\u00e0ng \u0111\u1ea7u ch\u00ednh di\u1ec7n \u0111\u1ec3 h\u00fat s\u00e1t th\u01b0\u01a1ng, x\u1ebfp ${primaryCarryName} \u1edf c\u1ea1nh s\u01b0\u1eddn h\u00e0ng 1-2 tr\u00e1nh b\u1ecb d\u1ed3n s\u00e1t th\u01b0\u01a1ng s\u1edbm v\u00e0 soi lobby \u1edf 5 gi\u00e2y cu\u1ed1i.`
      : `\u0110\u1eb7t ${mainTankName} \u1edf h\u00e0ng \u0111\u1ea7u ch\u00ednh di\u1ec7n \u0111\u1ec3 h\u00fat s\u00e1t th\u01b0\u01a1ng, b\u1ea3o v\u1ec7 ${primaryCarryName} \u1edf g\u00f3c an to\u00e0n h\u00e0ng sau v\u00e0 soi lobby \u1edf 5 gi\u00e2y cu\u1ed1i \u0111\u1ec3 n\u00e9 S\u00e1t Th\u1ee7 / kh\u1ed1ng ch\u1ebf.`;

    const overallAvg = Number(cl.overall?.avg || st.avp || 4.5);
    const carryBuildAvg = primaryCarryBuild?.avg ? Number(primaryCarryBuild.avg) : overallAvg;
    const itemDelta = Number((overallAvg - carryBuildAvg).toFixed(2));
    const hasEmblemInBis = unitBuilds.slice(0, 2).some((b) => (b.items || []).some((id) => emblemMap.has(id)));
    const hasAugmentInTitle = (cl.name || []).some((n) => n.type === 'augment');
    const rerollNames = rerollTargets.map((id) => champByApi.get(id)?.name).filter(Boolean);
    const rerollListText = rerollNames.join(', ') || primaryCarryName;
    const highCostCount = units.filter((u) => Number(u.cost) >= 4).length;

    let powerType = 'both';
    let powerNote = '';
    if (hasEmblemInBis || hasAugmentInTitle) {
      powerType = 'emblem';
      powerNote = isReroll
        ? `Cần có Ấn hoặc Lõi phù hợp để kích sức mạnh; kết hợp roll ${rerollListText} 3★ và ưu tiên đồ lõi (${bisNames || 'BIS'}) cho ${primaryCarryName}.`
        : `Phụ thuộc lớn vào Ấn hoặc Lõi đặc thù kích mốc tộc/hệ cao; kết hợp ${bisNames || 'đồ phù hợp'} cho ${primaryCarryName} để bùng nổ cuối trận.`;
    } else if (isReroll) {
      if (itemDelta >= 0.65) {
        powerType = 'items';
        powerNote = `Đồ phải chuẩn cho ${primaryCarryName} (${bisNames || 'BIS'}); thiếu đồ lõi dễ hụt sát thương dù đã roll ${rerollListText} 3★.`;
      } else if (itemDelta >= 0.35) {
        powerType = 'both';
        powerNote = `Cần vừa roll được ${rerollListText} 3★ đúng nhịp ${levellingVi}, vừa có đủ khung đồ chuẩn (${bisNames || 'BIS'}) cho ${primaryCarryName}.`;
      } else {
        powerType = 'units';
        powerNote = `Mạnh chủ yếu nhờ roll ra ${rerollListText} 3★ sớm ở ${levellingVi}; đồ có thể ghép linh hoạt giữ máu, ưu tiên ${bisNames || 'đồ phù hợp'}.`;
      }
    } else if (itemDelta >= 0.60) {
      powerType = 'items';
      powerNote = `Phụ thuộc mạnh vào đồ chuẩn cho ${primaryCarryName} (${bisNames || 'BIS'}); chỉ nên chốt khi có sẵn mảnh đẹp, tránh ép bài khi thiếu đồ lõi.`;
    } else if (/Fast 9/i.test(levellingVi) || (highCostCount >= 4 && itemDelta < 0.38)) {
      powerType = 'units';
      powerNote = `Mạnh ở khung tướng đắt tiền 2★ (${primaryCarryName}, ${mainTankName} và dàn 4–5 vàng); đồ có thể slam linh hoạt theo mảnh để giữ máu lên cấp.`;
    } else if (itemDelta >= 0.35) {
      powerType = 'both';
      powerNote = `Cần cả khung tướng chuẩn 2★ (${primaryCarryName}, ${mainTankName}) ở ${levellingVi} lẫn bộ đồ lõi (${bisNames || 'BIS'}) để đủ sát thương vào Top 4.`;
    } else {
      powerType = 'units';
      powerNote = `Mạnh nhờ lên sớm khung tướng ${primaryCarryName} & ${mainTankName} 2★ đúng nhịp ${levellingVi}; đồ không quá gắt, ưu tiên slam giữ máu.`;
    }

    return {
      id: `meta_comp_${cl.Cluster}`,
      name,
      tag,
      isSample: true,
      isMetaSynced: true,
      source: 'MetaTFT',
      tier: tierFromAvp(st.avp),
      rankScore: calcRankScore({ avp: st.avp }),
      condition,
      powerCondition: {
        type: powerType,
        note: powerNote,
      },
      rerollTargets,
      angleTriggers: {
        emblems: triggerEmblems.slice(0, 3),
        artifacts: [],
        augments: triggerAugs,
        components: Array.from(triggerComps),
      },
      carries,
      earlyMidFrame,
      earlyBoards: earlyBoardsByCluster.get(String(cl.Cluster)) || [],
      board,
      bisItems,
      slamItems,
      positioningTips,
      teamPlannerCode: encodeTeamPlannerCode(
        board.map((b) => b.championApiName),
        champByApi,
        setMutator
      ),
      metaStats: {
        avp: st.avp,
        top4: st.top4,
        winrate: st.winrate,
        count: st.count,
        tier: tierFromAvp(st.avp),
        rankScore: calcRankScore({ avp: st.avp }),
        hasRealStats: true,
        levelling: levellingVi,
        starUnits: starNames,
        unitBuilds: unitBuilds.slice(0, 4),
      },
      updatedAt: new Date().toISOString(),
    };
  });

  const academyComps = await fetchTftAcademyComps(gameData, champByApi, setMutator);
  const questAugs = new Set(
    (gameData.augments || []).filter((a) => isTraitQuestAugment(a)).map((a) => a.apiName)
  );
  return dedupeComps([...metaTftComps, ...academyComps])
    .map((c) => applyVietnameseGuides({
    ...c,
    angleTriggers: {
      ...(c.angleTriggers || {}),
      augments: (c.angleTriggers?.augments || []).filter((id) => !questAugs.has(id)),
    },
  }, gameData, champByApi))
    .sort((a, b) => {
      const sA = a.rankScore ?? a.metaStats?.rankScore ?? 0;
      const sB = b.rankScore ?? b.metaStats?.rankScore ?? 0;
      if (sB !== sA) return sB - sA;
      return (a.metaStats?.avp ?? 99) - (b.metaStats?.avp ?? 99);
    });
}

// Lõi nhiệm vụ tộc hệ (Nhạc Hội Muôn Màu...) không gợi ý cho bài nào
function isTraitQuestAugment(aug) {
  return (
    /PrismaticTour/i.test(aug?.apiName || '') ||
    (/nhiệm vụ kim cương/i.test(aug?.desc || '') && (aug?.associatedTraits || []).length > 0)
  );
}

const RARITY_RANK = { Prismatic: 3, Gold: 2, Silver: 1 };

// Lõi theo tộc hệ chỉ gợi ý khi tộc hệ đó thực sự là trục của bài:
// tướng cầm đồ thuộc tộc hệ đó, hoặc tộc hệ có >= 4 tướng. Lõi "ít hơn N tướng"
// chỉ hợp khi bài đang dùng ít hơn N tướng tộc hệ đó và có tướng cầm đồ thuộc tộc hệ.
function pickRelevantTraitAugments({ augments, board, carries, champByApi, traitByName, exclude = [], limit = 3 }) {
  if (limit <= 0) return [];
  const traitApiOfName = (name) => traitByName.get(name)?.apiName;
  const counts = new Map();
  for (const u of board) {
    const ch = champByApi.get(u.championApiName);
    for (const tName of ch?.traits || []) {
      const api = traitApiOfName(tName);
      if (api) counts.set(api, (counts.get(api) || 0) + 1);
    }
  }
  const holders = getWinHolders({ board, carries });
  const holderTraits = new Set();
  for (const id of holders) {
    const ch = champByApi.get(id);
    for (const tName of ch?.traits || []) {
      const api = traitApiOfName(tName);
      if (api) holderTraits.add(api);
    }
  }

  const scored = [];
  for (const aug of augments) {
    const assoc = aug.associatedTraits || [];
    if (!assoc.length || exclude.includes(aug.apiName)) continue;
    const onHolder = assoc.some((t) => holderTraits.has(t));
    const count = Math.max(...assoc.map((t) => counts.get(t) || 0));
    if (count < 1) continue;
    if (!onHolder && count < 4) continue;
    const fewMatch = String(aug.desc || '').match(/ít hơn (\d+) tướng/i);
    if (fewMatch && !(onHolder && count < Number(fewMatch[1]))) continue;
    scored.push({
      apiName: aug.apiName,
      score: (onHolder ? 100 : 0) + count * 5 + (RARITY_RANK[aug.rarity] || 0),
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.apiName);
}

// Tướng cầm đồ (điều kiện thắng): ưu tiên tướng có >=2 đồ, thiếu thì nới dần
function getWinHolders(comp) {
  const board = comp?.board || [];
  const pick = (min) =>
    new Set(board.filter((u) => u?.championApiName && (u.items || []).length >= min).map((u) => u.championApiName));
  let set = pick(2);
  if (set.size < 2) set = pick(1);
  if (set.size < 2) set = new Set(Array.isArray(comp?.carries) ? comp.carries.filter(Boolean) : []);
  return set;
}

function compSimilarity(a, b) {
  const ha = getWinHolders(a);
  const hb = getWinHolders(b);
  let sharedHolders = 0;
  for (const c of ha) if (hb.has(c)) sharedHolders++;
  const ba = new Set((a.board || []).map((u) => u?.championApiName).filter(Boolean));
  const bb = new Set((b.board || []).map((u) => u?.championApiName).filter(Boolean));
  const minLen = Math.min(ba.size, bb.size);
  let sharedUnits = 0;
  for (const id of ba) if (bb.has(id)) sharedUnits++;
  const overlap = minLen ? sharedUnits / minLen : 0;
  return { sharedHolders, overlap };
}

// Bài trùng thật sự: khác nguồn nhưng chung >=2 tướng cầm đồ và đội hình giống >=75%
function isDuplicateComp(a, b) {
  if ((a.source || 'MetaTFT') === (b.source || 'MetaTFT')) return false;
  const { sharedHolders, overlap } = compSimilarity(a, b);
  return sharedHolders >= 2 && overlap >= 0.75;
}

function isBetterComp(next, current) {
  const nextReal = next.source !== 'TFTAcademy';
  const curReal = current.source !== 'TFTAcademy';
  if (nextReal !== curReal) return nextReal;
  const nextAvp = next.metaStats?.avp ?? 99;
  const curAvp = current.metaStats?.avp ?? 99;
  return nextAvp < curAvp;
}

// Gộp các bài trùng nhau (cùng >=2 carry và gần giống đội hình), chỉ giữ 1 bản tốt nhất
function tierFromAvp(avp) {
  const n = Number(avp);
  if (!Number.isFinite(n) || n <= 0) return 'A';
  if (n <= 4.10) return 'S';
  if (n <= 4.35) return 'A';
  if (n <= 4.55) return 'B';
  return 'C';
}

function calcRankScore({ avp, tier } = {}) {
  const n = Number(avp);
  if (Number.isFinite(n) && n > 0) {
    return Math.max(20, Math.min(99, Math.round((5.1 - n) * 65)));
  }
  const t = String(tier || 'A').toUpperCase();
  return t === 'S' ? 82 : t === 'A' ? 66 : t === 'B' ? 52 : t === 'X' ? 48 : 38;
}

function extractTipText(item) {
  if (!item) return '';
  if (typeof item === 'string') return item.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (Array.isArray(item)) return item.map(extractTipText).filter(Boolean).join(' ').trim();
  if (typeof item === 'object') {
    for (const k of ['text', 'tip', 'description', 'content', 'body', 'value', 'note', 'label', 'title']) {
      if (item[k]) {
        const t = extractTipText(item[k]);
        if (t) return t;
      }
    }
    if (Array.isArray(item.children)) return extractTipText(item.children);
    const vals = Object.values(item).filter((v) => typeof v === 'string' && v.trim().length > 2);
    if (vals.length) return vals.join(' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

function dedupeComps(list) {
  const kept = [];
  for (const comp of list) {
    const idx = kept.findIndex((k) => isDuplicateComp(k, comp));
    if (idx === -1) {
      kept.push(comp);
    } else {
      const winner = isBetterComp(comp, kept[idx]) ? comp : kept[idx];
      const loser = winner === comp ? kept[idx] : comp;
      const merged = [
        ...(winner.angleTriggers?.augments || []),
        ...(loser.angleTriggers?.augments || []),
      ];
      winner.angleTriggers = {
        ...(winner.angleTriggers || {}),
        augments: Array.from(new Set(merged)).slice(0, 6),
      };
      if (loser.source === 'TFTAcademy') {
        const acTier = loser.tier || loser.metaStats?.tier || 'A';
        winner.academyTier = acTier;
        if (winner.metaStats) winner.metaStats.academyTier = acTier;
        if (
          (!winner.positioningTips || /\[object Object\]/.test(winner.positioningTips)) &&
          loser.positioningTips &&
          !/\[object Object\]/.test(loser.positioningTips)
        ) {
          winner.positioningTips = loser.positioningTips;
        }
      }
      kept[idx] = winner;
    }
  }
  return kept;
}

async function fetchTftAcademyComps(gameData, champByApi, setMutator) {
  const augByApi = new Map((gameData?.augments || []).map((a) => [a.apiName, a]));
  const acCompletedMap = new Map((gameData?.completedItems || []).filter((i) => i && !/CHANGEME/i.test(i.apiName || '')).map((i) => [i.apiName, i]));
  const acEmblemMap = new Map((gameData?.emblems || []).filter((i) => i && !/CHANGEME/i.test(i.apiName || '')).map((i) => [i.apiName, i]));
  const acArtifactMap = new Map((gameData?.artifacts || []).filter((i) => i && !/CHANGEME/i.test(i.apiName || '')).map((i) => [i.apiName, i]));
  const acCompMap = new Map((gameData?.components || []).map((i) => [i.apiName, i]));
  const itemByApi = new Map(
    [
      ...acCompletedMap.values(),
      ...acEmblemMap.values(),
      ...acArtifactMap.values(),
      ...(gameData?.radiantItems || []).filter((i) => i && !/CHANGEME/i.test(i.apiName || '')),
    ].map((it) => [it.apiName, it])
  );
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let html = '';
    try {
      const res = await fetch('https://tftacademy.com/tierlist/comps', {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      if (!res.ok) return [];
      html = await res.text();
    } finally {
      clearTimeout(timer);
    }

    const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)];
    const targetScript = scripts.find((m) => m[1] && m[1].includes('guides') && m[1].includes('finalComp'));
    if (!targetScript) return [];

    const outer = JSON.parse(targetScript[1]);
    const payload = typeof outer?.body === 'string' ? JSON.parse(outer.body) : outer;
    const guides = Array.isArray(payload?.guides) ? payload.guides : [];
    if (!guides.length) return [];

    const normalizeKey = (s) =>
      String(s || '')
        .toLowerCase()
        .replace(/^da_/, '')
        .replace(/^tft\d+_/, '')
        .replace(/\d+$/, '')
        .replace(/[^a-z0-9]/g, '');

    const champByNorm = new Map();
    for (const c of gameData?.champions || []) {
      champByNorm.set(normalizeKey(c.apiName), c);
      champByNorm.set(normalizeKey(c.name), c);
    }

    const itemByNorm = new Map();
    for (const [k, it] of itemByApi.entries()) {
      itemByNorm.set(normalizeKey(k), it);
      itemByNorm.set(normalizeKey(it.name), it);
    }

    const resolveChamp = (rawApi) => {
      if (!rawApi) return null;
      return champByApi.get(rawApi) || champByNorm.get(normalizeKey(rawApi)) || null;
    };

    const resolveItem = (rawItem) => {
      if (!rawItem) return null;
      const found = itemByApi.get(rawItem) || itemByNorm.get(normalizeKey(rawItem));
      return found ? found.apiName : null;
    };

    const results = [];
    for (let idx = 0; idx < guides.length; idx++) {
      const g = guides[idx];
      const finalUnits = Array.isArray(g?.finalComp) ? g.finalComp : [];
      if (finalUnits.length < 4) continue;

      const board = [];
      const carries = [];
      const rerollTargets = [];
      const bisSet = new Set();

      for (const u of finalUnits) {
        const ch = resolveChamp(u.apiName);
        if (!ch) continue;
        const bIdx = Number(u.boardIndex);
        const row = Number.isFinite(bIdx) && bIdx >= 0 && bIdx < 28 ? Math.floor(bIdx / 7) : 0;
        const col = Number.isFinite(bIdx) && bIdx >= 0 && bIdx < 28 ? bIdx % 7 : board.length % 7;
        const mappedItems = (Array.isArray(u.items) ? u.items : [])
          .map(resolveItem)
          .filter(Boolean)
          .slice(0, 3);

        for (const itApi of mappedItems) bisSet.add(itApi);
        const isCarry = mappedItems.length >= 2 || Number(u.stars) >= 3 || Number(ch.cost) >= 4;
        if (isCarry && carries.length < 3) carries.push(ch.apiName);
        if (Number(u.stars) >= 3 && rerollTargets.length < 3) rerollTargets.push(ch.apiName);

        board.push({
          row,
          col,
          championApiName: ch.apiName,
          items: mappedItems,
          isCarry,
        });
      }

      if (board.length < 4) continue;
      if (!carries.length) carries.push(board[0].championApiName);

      const rawTier = String(g.tier || '').toUpperCase().replace(/[^SABCX]/g, '');
      const tierUpper = ['S', 'A', 'B', 'C', 'X'].includes(rawTier) ? rawTier : 'A';
      const tag = tierUpper === 'S' || tierUpper === 'A' ? 'Hot Meta' : 'Anti-Meta';
      const academyScore = calcRankScore({ tier: tierUpper });
      const styleText = formatAcademyStyleVi(g.style);
      const tipsText = '';
      const scoredAc = [];
      const seenAcU = new Set();
      for (const u of board) {
        if (!u.championApiName || seenAcU.has(u.championApiName)) continue;
        seenAcU.add(u.championApiName);
        const ch = champByApi.get(u.championApiName);
        const cnt = (u.items || []).length;
        const tank = isTankBuild(ch, u.items || []);
        const is3 = rerollTargets.includes(u.championApiName);
        const score = (cnt >= 2 ? 100 : cnt === 1 ? 40 : 0) + (is3 ? 25 : 0) + (tank ? 0 : 12) + (Number(ch?.cost) || 1);
        scoredAc.push({ u, ch, cnt, tank, score });
      }
      scoredAc.sort((a, b) => b.score - a.score);
      const acMainCarry = scoredAc.find((x) => !x.tank && x.cnt > 0) || scoredAc.find((x) => x.cnt > 0) || scoredAc[0];
      const acMainTank = scoredAc.find((x) => x.tank && x.cnt > 0 && x.u.championApiName !== acMainCarry?.u.championApiName) || scoredAc.find((x) => x.u.championApiName !== acMainCarry?.u.championApiName);
      const acThird = scoredAc.find((x) => x.cnt >= 2 && x.u.championApiName !== acMainCarry?.u.championApiName && x.u.championApiName !== acMainTank?.u.championApiName);
      const fixedCarries = [acMainCarry, acMainTank, acThird].filter(Boolean).map((x) => x.u.championApiName);
      const fixedCarrySet = new Set(fixedCarries);
      for (const u of board) {
        u.isCarry = fixedCarrySet.has(u.championApiName) && ((u.items || []).length >= 2 || u.championApiName === fixedCarries[0]);
      }
      const fixedBisItems = (acMainCarry?.u.items || []).length ? [...acMainCarry.u.items] : Array.from(bisSet).slice(0, 3);
      const fixedSlamItems = (acMainTank?.u.items || []).length ? [...acMainTank.u.items] : Array.from(bisSet).filter((id) => !fixedBisItems.includes(id)).slice(0, 3);
      const acEmblemSet = new Set();
      const acArtifactSet = new Set();
      const acCompSet = new Set();
      for (const itId of [...fixedBisItems, ...fixedSlamItems, ...Array.from(bisSet)]) {
        if (acEmblemMap.has(itId)) acEmblemSet.add(itId);
        if (acArtifactMap.has(itId)) acArtifactSet.add(itId);
        const compIt = acCompletedMap.get(itId);
        if (compIt && Array.isArray(compIt.composition)) {
          for (const cid of compIt.composition) {
            if (acCompMap.has(cid)) acCompSet.add(cid);
          }
        }
      }
      const acTriggerEmblems = Array.from(acEmblemSet).slice(0, 3);
      const acTriggerArtifacts = Array.from(acArtifactSet).slice(0, 3);
      const acTriggerComps = Array.from(acCompSet).slice(0, 6);

      results.push({
        id: `meta_academy_${g.id || g.compSlug || idx}`,
        name: g.title || 'Đội hình mới',
        tag,
        isSample: true,
        isMetaSynced: true,
        source: 'TFTAcademy',
        tier: tierUpper,
        rankScore: academyScore,
        condition: `Nguồn TFTAcademy (Hạng ${tierUpper || 'A'} • ${styleText}).`,
        powerCondition: {
          type: 'both',
          note: `Triển khai theo khung ${styleText} từ TFTAcademy; ưu tiên ghép đồ chuẩn cho chủ lực.`,
        },
        rerollTargets,
        angleTriggers: {
          emblems: acTriggerEmblems,
          artifacts: acTriggerArtifacts,
          augments: (Array.isArray(g.augments) ? g.augments : [])
            .filter((a) => a && !a.disabled && augByApi.has(a.apiName))
            .map((a) => a.apiName)
            .slice(0, 6),
          components: acTriggerComps,
        },
        carries: fixedCarries,
        earlyMidFrame: `Lối chơi ${styleText} (TFTAcademy).`,
        earlyBoards: [],
        board,
        bisItems: fixedBisItems,
        slamItems: fixedSlamItems,
        positioningTips: tipsText || 'Xếp bài theo sơ đồ chuẩn từ TFTAcademy và linh hoạt đổi góc theo lobby.',
        teamPlannerCode: encodeTeamPlannerCode(
          board.map((b) => b.championApiName),
          champByApi,
          setMutator
        ),
        metaStats: {
          avp: null,
          top4: null,
          winrate: null,
          count: 0,
          tier: tierUpper,
          rankScore: academyScore,
          hasRealStats: false,
          levelling: styleText,
          starUnits: rerollTargets.map((api) => champByApi.get(api)?.name).filter(Boolean),
          unitBuilds: [],
        },
        updatedAt: new Date().toISOString(),
      });
    }

    return results;
  } catch {
    return [];
  }
}


function formatAcademyStyleVi(style) {
  const s = String(style || '').trim();
  if (/Fast\s*9/i.test(s)) return 'Fast 9';
  if (/Fast\s*8/i.test(s)) return 'Fast 8';
  if (/1-?Cost\s*Reroll/i.test(s)) return 'Reroll C\u1ea5p 5';
  if (/2-?Cost\s*Reroll/i.test(s)) return 'Reroll C\u1ea5p 6';
  if (/3-?Cost\s*Reroll/i.test(s)) return 'Reroll C\u1ea5p 7';
  if (/Reroll/i.test(s)) return 'Reroll C\u1ea5p 6';
  if (/Standard/i.test(s)) return 'Standard';
  return s || 'Fast 8';
}

function isMostlyEnglishText(t) {
  const s = String(t || '').trim();
  if (!s) return false;
  const hasVi = /[\u00c0-\u024f\u1e00-\u1eff]/.test(s);
  return !hasVi && /[a-zA-Z]{4,}/.test(s);
}

function needsVietnameseTips(t) {
  const s = String(t || '').trim();
  if (!s || s.length < 15) return true;
  if (/\[object Object\]/.test(s)) return true;
  if (/s\u01a1 \u0111\u1ed3 chu\u1ea9n t\u1eeb TFTAcademy/i.test(s)) return true;
  const hasVi = /[\u00c0-\u024f\u1e00-\u1eff]/.test(s);
  if (!hasVi) return true;
  const hasViPos = /(h\u00e0ng|t\u01b0\u1edbng|s\u00e1t th\u01b0\u01a1ng|g\u00f3c|kh\u1ed1ng ch\u1ebf|ch\u00ednh di\u1ec7n|c\u1ea1nh s\u01b0\u1eddn)/i.test(s);
  const hasEn = /\b(the|with|your|into|stage|level|roll|board|items|carry|frontline|backline|early|late|game|slot|position|place|corner|augment|prioritize|play|swap|slam|econ|streak|around|until|when|you|this|comp|use|put|keep)\b/i.test(s);
  return hasEn && !hasViPos;
}

function isGenericEarlyMid(t) {
  const s = String(t || '').trim();
  if (!s || s.length < 20) return true;
  if (/^L\u1ed1i ch\u01a1i .*TFTAcademy/i.test(s)) return true;
  if (/^D\u00f9ng khung r\u1ebb ti\u1ec1n k\u00edch h\u1ec7 gi\u1eef m\u00e1u/i.test(s)) return true;
  if (/^Gi\u1eef ti\u1ec1n \u0111\u00e1nh theo nh\u1ecbp .*slow-roll/i.test(s)) return true;
  if (/^Gi\u1eef m\u00e1u \u0111\u1ea7u game b\u1eb1ng khung r\u1ebb/i.test(s)) return true;
  if (/^\u0110\u00e1nh chu\u1ed7i th\u1eafng gi\u1eef m\u00e1u b\u1eb1ng khung/i.test(s)) return true;
  if (/^D\u00f9ng khung .* gi\u1eef m\u00e1u \u0111\u1ea7u\/gi\u1eefa game/i.test(s)) return true;
  return isMostlyEnglishText(s);
}

function calcActiveTraitLabels(unitList, traitByName) {
  const counts = new Map();
  for (const ch of unitList || []) {
    for (const tn of ch?.traits || []) {
      counts.set(tn, (counts.get(tn) || 0) + 1);
    }
  }
  const active = [];
  for (const [tn, cnt] of counts.entries()) {
    const tr = traitByName.get(tn);
    if (!tr || tr.isUnique) continue;
    let reached = null;
    for (const eff of tr.effects || []) {
      if (cnt >= eff.minUnits) reached = eff;
      else break;
    }
    if (reached) active.push({ name: tr.name, count: cnt });
  }
  active.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));
  return active.slice(0, 2).map((t) => t.count + ' ' + t.name).join(', ');
}

function pickEarlyItemHolder({ primaryCarryEntry, bisList, earlyUnits, midUnits, boardUnits, topTraitSet, champMap, allChamps }) {
  const carryCh = primaryCarryEntry?.ch;
  const carryApi = carryCh?.apiName || '';
  const carryCost = Number(carryCh?.cost || 4);
  if (carryCost <= 3) return null;

  const AP_RE = /JeweledGauntlet|Rabadon|Archangel|BlueBuff|Morellonomicon|VoidStaff|SpearOfShojin|Nashor|AdaptiveHelm|HextechGunblade/i;
  const MELEE_RE = /Bloodthirster|Sterak|TitansResolve|EdgeOfNight|HandOfJustice|Quicksilver/i;
  const carryRole = String(carryCh?.role || '');
  const carryIsAp = (bisList || []).some((id) => AP_RE.test(id)) || /Ph\u00e9p|Caster|Mage|Ph\u00e1p S\u01b0/i.test(carryRole);
  const carryIsMelee = (carryCh?.stats?.range || 1) <= 2 || (bisList || []).some((id) => MELEE_RE.test(id));
  const carryTraits = new Set(carryCh?.traits || []);

  const earlySet = new Set((earlyUnits || []).map((c) => c?.apiName).filter(Boolean));
  const midSet = new Set((midUnits || []).map((c) => c?.apiName).filter(Boolean));
  const boardSet = new Set((boardUnits || []).map((c) => c?.apiName).filter(Boolean));

  const candMap = new Map();
  const addCand = (ch) => {
    if (!ch || !ch.apiName || ch.apiName === carryApi) return;
    if (Number(ch.cost || 9) > 3) return;
    if (/Tank|Ch\u1ed1ng Ch\u1ecbu/i.test(ch.role || '')) return;
    if (!candMap.has(ch.apiName)) candMap.set(ch.apiName, ch);
  };

  for (const c of earlyUnits || []) addCand(c);
  for (const c of midUnits || []) addCand(c);
  for (const c of boardUnits || []) addCand(c);
  if (candMap.size === 0) {
    for (const c of allChamps || []) {
      if (Number(c.cost || 9) <= 2 && (c.traits || []).some((t) => carryTraits.has(t) || topTraitSet.has(t))) {
        addCand(c);
      }
    }
  }

  let best = null;
  let bestScore = -999;
  for (const ch of candMap.values()) {
    let sc = 0;
    if (earlySet.has(ch.apiName)) sc += 32;
    else if (midSet.has(ch.apiName)) sc += 20;
    else if (boardSet.has(ch.apiName)) sc += 14;

    const uMelee = (ch.stats?.range || 1) <= 2;
    if (uMelee === carryIsMelee) sc += 22;

    const uRole = String(ch.role || '');
    const uAp = /Ph\u00e9p|Caster|Mage|Ph\u00e1p S\u01b0/i.test(uRole);
    if (uAp === carryIsAp) sc += 18;

    const sharedCarry = (ch.traits || []).filter((t) => carryTraits.has(t)).length;
    const sharedTop = (ch.traits || []).filter((t) => topTraitSet.has(t)).length;
    sc += sharedCarry * 12 + sharedTop * 6;
    if (Number(ch.cost) === 2) sc += 8;
    else if (Number(ch.cost) === 1) sc += 6;
    else sc += 4;

    if (sc > bestScore) {
      bestScore = sc;
      best = ch;
    }
  }
  return best;
}

function buildDetailedEarlyMidFrame({
  comp,
  levellingVi,
  isReroll,
  isFast9,
  primaryCarryEntry,
  primaryCarryName,
  mainTankName,
  rerollNames,
  bisList,
  allEquipMap,
  uniqueBoard,
  topTraitsArr,
  champMap,
  traitByName,
  allChamps,
}) {
  const bisShort = (bisList || [])
    .map((id) => allEquipMap.get(id)?.name)
    .filter(Boolean)
    .slice(0, 2)
    .join(' + ') || '\u0111\u1ed3 l\u00f5i';

  const topTraitSet = new Set(topTraitsArr || []);
  const topTraitsText = (topTraitsArr || []).slice(0, 2).join(' / ');
  const earlyBoards = Array.isArray(comp.earlyBoards) ? comp.earlyBoards : [];
  const ebEarly = earlyBoards.find((b) => b.level === 4) || earlyBoards[0] || null;
  const ebMid = earlyBoards.find((b) => b.level === 6) || earlyBoards.find((b) => b.level === 5) || null;

  let earlyUnitObjs = [];
  let earlyLabel = 'Lv4-5';
  let earlyTraitsText = '';
  let midUnitObjs = [];
  let midLabel = 'Lv6';
  let midTraitsText = '';

  if (ebEarly && Array.isArray(ebEarly.units) && ebEarly.units.length) {
    earlyLabel = 'Lv' + ebEarly.level;
    earlyUnitObjs = ebEarly.units.map((id) => champMap.get(id)).filter(Boolean);
    earlyTraitsText = (ebEarly.activeTraits || []).slice(0, 2).map((t) => t.count + ' ' + t.name).join(', ') || calcActiveTraitLabels(earlyUnitObjs, traitByName);

    if (ebMid && ebMid !== ebEarly && Array.isArray(ebMid.units) && ebMid.units.length) {
      midLabel = 'Lv' + ebMid.level;
      midUnitObjs = ebMid.units.map((id) => champMap.get(id)).filter(Boolean);
      midTraitsText = (ebMid.activeTraits || []).slice(0, 2).map((t) => t.count + ' ' + t.name).join(', ') || calcActiveTraitLabels(midUnitObjs, traitByName);
    }
  } else {
    // Khong co earlyBoards (da so bai TFT Academy): rut tuong 1-3 vang tren ban co + bo sung tuong 1-2 vang cung toc/he
    const cheapOnBoard = uniqueBoard
      .map((x) => x.ch)
      .filter((ch) => ch && Number(ch.cost || 9) <= 3)
      .sort((a, b) => (a.cost || 9) - (b.cost || 9));
    const chosen = [];
    const seen = new Set();
    for (const ch of cheapOnBoard) {
      if (chosen.length >= 4) break;
      if (!seen.has(ch.apiName)) {
        seen.add(ch.apiName);
        chosen.push(ch);
      }
    }
    if (chosen.length < 4) {
      const pool = (allChamps || [])
        .filter((ch) => ch && !seen.has(ch.apiName) && Number(ch.cost || 9) <= 2)
        .map((ch) => {
          const matchTop = (ch.traits || []).filter((t) => topTraitSet.has(t)).length;
          const matchCur = chosen.reduce((acc, c0) => acc + (ch.traits || []).filter((t) => (c0.traits || []).includes(t)).length, 0);
          return { ch, sc: matchTop * 10 + matchCur * 6 - Number(ch.cost || 2) };
        })
        .filter((x) => x.sc > 0)
        .sort((a, b) => b.sc - a.sc);
      for (const item of pool) {
        if (chosen.length >= 4) break;
        seen.add(item.ch.apiName);
        chosen.push(item.ch);
      }
    }
    earlyUnitObjs = chosen;
    earlyTraitsText = calcActiveTraitLabels(earlyUnitObjs, traitByName) || topTraitsText;
  }

  const earlyNames = earlyUnitObjs.map((c) => c.name).slice(0, 4).join(', ') || 'khung 2\u2605 r\u1ebb ti\u1ec1n';
  const midNames = midUnitObjs.map((c) => c.name).slice(0, 6).join(', ');
  const carryCost = Number(primaryCarryEntry?.ch?.cost || 4);

  const holder = pickEarlyItemHolder({
    primaryCarryEntry,
    bisList,
    earlyUnits: earlyUnitObjs,
    midUnits: midUnitObjs,
    boardUnits: uniqueBoard.map((x) => x.ch).filter(Boolean),
    topTraitSet,
    champMap,
    allChamps,
  });

  const itemAction =
    carryCost <= 3
      ? 'l\u1eafp th\u1eb3ng ' + bisShort + ' cho ' + primaryCarryName + ' v\u00e0 \u0111\u1ed3 th\u1ee7 cho ' + mainTankName
      : holder
      ? 'l\u1eafp t\u1ea1m ' + bisShort + ' cho ' + holder.name + ' c\u1ea7m h\u1ed9'
      : 'slam s\u1edbm ' + bisShort + ' cho t\u01b0\u1edbng c\u1ea7m h\u1ed9 gi\u1eef m\u00e1u';

  if (isReroll) {
    let rollTiming = 'l\u00ean c\u1ea5p 6 \u1edf 3-2, gi\u1eef 50 v\u00e0ng slow-roll';
    if (/C\u1ea5p 5/i.test(levellingVi)) {
      rollTiming = 't\u00edch 50 v\u00e0ng slow-roll \u1edf c\u1ea5p 5 (t\u1eeb 3-1)';
    } else if (/C\u1ea5p 7/i.test(levellingVi)) {
      rollTiming = 'l\u00ean c\u1ea5p 7 \u1edf 3-5/4-1, gi\u1eef 50 v\u00e0ng slow-roll';
    }
    const targetTxt = rerollNames || primaryCarryName;
    const midPart = midNames ? ' Gi\u1eefa game (' + midLabel + '): k\u1eb9p khung ' + midNames + (midTraitsText ? ' (' + midTraitsText + ')' : '') + ',' : '';
    return '\u0110\u1ea7u game (' + earlyLabel + '): m\u1edf b\u1eb1ng ' + earlyNames + (earlyTraitsText ? ' (' + earlyTraitsText + ')' : '') + ', ' + itemAction + '.' + midPart + ' ' + rollTiming.charAt(0).toUpperCase() + rollTiming.slice(1) + ' t\u00ecm ' + targetTxt + ' 3\u2605 r\u1ed3i \u0111\u1ea9y c\u1ea5p ho\u00e0n thi\u1ec7n form.';
  }

  let levelPlan = 'l\u00ean c\u1ea5p 8 \u1edf 4-2 roll t\u00ecm ' + primaryCarryName + ' v\u00e0 ' + mainTankName + ' 2\u2605 ho\u00e0n thi\u1ec7n khung';
  if (isFast9) {
    levelPlan = '\u1ed5n \u0111\u1ecbnh nh\u1eb9 \u1edf c\u1ea5p 8 (4-2) gi\u1eef m\u00e1u r\u1ed3i \u0111\u1ea9y c\u1ea5p 9 (5-1/5-2) xoay sang ' + primaryCarryName + ' v\u00e0 d\u00e0n t\u01b0\u1edbng \u0111\u1eaft ti\u1ec1n';
  } else if (/Standard/i.test(levellingVi)) {
    levelPlan = 'gi\u1eef m\u00e1u \u0111\u1ec1u tay l\u00ean c\u1ea5p 8 \u1edf 4-2 roll ho\u00e0n thi\u1ec7n ' + primaryCarryName + ' v\u00e0 ' + mainTankName + ' 2\u2605';
  }

  if (midNames) {
    return '\u0110\u1ea7u game (' + earlyLabel + '): gi\u1eef m\u00e1u b\u1eb1ng ' + earlyNames + (earlyTraitsText ? ' (' + earlyTraitsText + ')' : '') + ', ' + itemAction + '. Gi\u1eefa game (' + midLabel + '): l\u00ean khung ' + midNames + (midTraitsText ? ' (' + midTraitsText + ')' : '') + ', ' + levelPlan + '.';
  }

  return '\u0110\u1ea7u game (' + earlyLabel + '): gi\u1eef m\u00e1u b\u1eb1ng ' + earlyNames + (earlyTraitsText ? ' (' + earlyTraitsText + ')' : '') + ', ' + itemAction + '. Gi\u1eefa game (Lv6-7): gi\u1eef khung 2\u2605 k\u1eb9p th\u00eam ' + (topTraitsText || 'h\u1ec7 ch\u1ed1ng ch\u1ecbu') + ' gi\u1eef m\u00e1u, ' + levelPlan + '.';
}

function applyVietnameseGuides(comp, gameData, champByApiMap) {
  if (!comp) return comp;
  const allChamps = gameData?.champions || [];
  const champMap = champByApiMap || new Map(allChamps.map((c) => [c.apiName, c]));
  const traitByName = new Map((gameData?.traits || []).map((t) => [t.name, t]));
  const completedMap = new Map((gameData?.completedItems || []).map((i) => [i.apiName, i]));
  const artifactMap = new Map((gameData?.artifacts || []).map((i) => [i.apiName, i]));
  const emblemMap = new Map((gameData?.emblems || []).map((i) => [i.apiName, i]));
  const compMap = new Map((gameData?.components || []).map((i) => [i.apiName, i]));
  const augMap = new Map((gameData?.augments || []).map((a) => [a.apiName, a]));
  const allEquipMap = new Map([...completedMap, ...artifactMap, ...emblemMap]);

  const board = Array.isArray(comp.board) ? comp.board : [];
  const rawLvl = comp.metaStats?.levelling || '';
  const levellingVi = comp.source === 'TFTAcademy' ? formatAcademyStyleVi(rawLvl) : (rawLvl || 'Fast 8');
  if (comp.metaStats && comp.source === 'TFTAcademy') {
    comp.metaStats.levelling = levellingVi;
  }

  const uniqueBoard = [];
  const seenU = new Set();
  for (const u of board) {
    if (!u?.championApiName || seenU.has(u.championApiName)) continue;
    seenU.add(u.championApiName);
    const ch = champMap.get(u.championApiName);
    uniqueBoard.push({ u, ch, items: u.items || [], tank: isTankBuild(ch, u.items || []) });
  }

  let primaryCarryEntry =
    uniqueBoard.find((x) => x.u.championApiName === comp.carries?.[0] && !x.tank) ||
    uniqueBoard.find((x) => (comp.carries || []).includes(x.u.championApiName) && !x.tank) ||
    uniqueBoard.find((x) => x.items.length >= 2 && !x.tank) ||
    uniqueBoard.find((x) => x.u.championApiName === comp.carries?.[0]) ||
    uniqueBoard[0];

  let mainTankEntry =
    uniqueBoard.find((x) => x.tank && x.items.length > 0 && x.u.championApiName !== primaryCarryEntry?.u.championApiName) ||
    uniqueBoard.find((x) => (comp.carries || []).includes(x.u.championApiName) && x.u.championApiName !== primaryCarryEntry?.u.championApiName && x.tank) ||
    uniqueBoard.find((x) => x.tank && x.u.championApiName !== primaryCarryEntry?.u.championApiName) ||
    uniqueBoard.find((x) => x.u.row <= 1 && x.u.championApiName !== primaryCarryEntry?.u.championApiName);

  const secondCarryEntry = uniqueBoard.find(
    (x) =>
      !x.tank &&
      x.items.length >= 2 &&
      x.u.championApiName !== primaryCarryEntry?.u.championApiName &&
      x.u.championApiName !== mainTankEntry?.u.championApiName
  );

  const primaryCarryName = primaryCarryEntry?.ch?.name || champMap.get(comp.carries?.[0])?.name || 'ch\u1ee7 l\u1ef1c';
  const mainTankName = mainTankEntry?.ch?.name || champMap.get(comp.carries?.[1])?.name || 't\u01b0\u1edbng ch\u1ed1ng ch\u1ecbu';
  const secondCarryName = secondCarryEntry?.ch?.name || '';

  const rerollIds = Array.isArray(comp.rerollTargets) ? comp.rerollTargets : [];
  const rerollNames = rerollIds.map((id) => champMap.get(id)?.name).filter(Boolean).slice(0, 3).join(', ');
  const isReroll = /Reroll/i.test(levellingVi) || rerollIds.length > 0;
  const isFast9 = /Fast\s*9/i.test(levellingVi);

  const bisList = (comp.bisItems || []).length ? comp.bisItems : (primaryCarryEntry?.items || []);
  const bisNames = bisList.map((id) => allEquipMap.get(id)?.name).filter(Boolean).slice(0, 3).join(' + ');

  let compIds = Array.isArray(comp.angleTriggers?.components) ? comp.angleTriggers.components : [];
  if (!compIds.length) {
    const cSet = new Set();
    for (const itId of bisList) {
      const ci = completedMap.get(itId);
      for (const cid of ci?.composition || []) if (compMap.has(cid)) cSet.add(cid);
    }
    compIds = Array.from(cSet);
  }
  const compNames = compIds.map((id) => compMap.get(id)?.name).filter(Boolean).slice(0, 3).join(', ');

  const emblemIds = (comp.angleTriggers?.emblems || []).filter((id) => !/CHANGEME/i.test(String(id)));
  const emblemNames = emblemIds.map((id) => emblemMap.get(id)?.name).filter(Boolean).slice(0, 2).join(', ');

  const augIds = Array.isArray(comp.angleTriggers?.augments) ? comp.angleTriggers.augments : [];
  const heroAugId = augIds.find((id) => /HeroAugment/i.test(String(id)));
  const heroAugName = heroAugId ? (augMap.get(heroAugId)?.name || '') : '';
  const isHeroComp = comp.tier === 'X' || Boolean(heroAugId);
  const topAugNames = augIds
    .filter((id) => id !== heroAugId)
    .map((id) => augMap.get(id)?.name)
    .filter(Boolean)
    .slice(0, 2)
    .join(', ');

  const highCostCount = uniqueBoard.filter((x) => Number(x.ch?.cost || 0) >= 4).length;

  const traitCounts = new Map();
  for (const x of uniqueBoard) {
    for (const tn of x.ch?.traits || []) {
      const trObj = traitByName.get(tn);
      if (trObj && trObj.isUnique) continue;
      traitCounts.set(tn, (traitCounts.get(tn) || 0) + 1);
    }
  }
  const topTraitsArr = Array.from(traitCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([tn]) => tn);

  // 1. Dieu kien chot bai
  const curCond = String(comp.condition || '').trim();
  const badCond =
    !curCond ||
    curCond.length < 15 ||
    /^Ngu\u1ed3n TFTAcademy/i.test(curCond) ||
    isMostlyEnglishText(curCond);
  if (badCond) {
    if (isHeroComp) {
      const augTxt = heroAugName ? 'L\u00f5i Anh H\u00f9ng ' + heroAugName : 'L\u00f5i Anh H\u00f9ng c\u1ee7a ' + primaryCarryName;
      comp.condition = 'B\u1eaft bu\u1ed9c c\u00f3 ' + augTxt + ' m\u1edbi ch\u1ed1t b\u00e0i. \u01afu ti\u00ean m\u1ea3nh ' + (compNames || 'ph\u00f9 h\u1ee3p') + ' gh\u00e9p ' + (bisNames || '\u0111\u1ed3 chu\u1ea9n') + ' cho ' + primaryCarryName + ', \u0111\u00e1nh theo nh\u1ecbp ' + levellingVi + '.';
    } else if (emblemNames) {
      comp.condition = 'Ch\u1ed1t b\u00e0i khi c\u00f3 ' + emblemNames + (compNames ? ' v\u00e0 m\u1ea3nh ' + compNames : '') + ' cho ' + primaryCarryName + (bisNames ? ' (' + bisNames + ')' : '') + ', h\u01b0\u1edbng t\u1edbi ' + levellingVi + '.';
    } else if (isReroll) {
      comp.condition = 'Ch\u1ed1t khi ra s\u1edbm khung ' + (rerollNames || primaryCarryName) + ' c\u00f9ng m\u1ea3nh ' + (compNames || 'ph\u00f9 h\u1ee3p') + ' gh\u00e9p ' + (bisNames || '\u0111\u1ed3 chu\u1ea9n') + ' cho ' + primaryCarryName + (topAugNames ? ' (r\u1ea5t m\u1ea1nh n\u1ebfu c\u00f3 l\u00f5i ' + topAugNames + ')' : '') + '; \u0111\u00e1nh theo nh\u1ecbp ' + levellingVi + '.';
    } else {
      comp.condition = 'Ch\u1ed1t khi m\u1edf \u0111\u01b0\u1ee3c m\u1ea3nh ' + (compNames || 'chu\u1ea9n') + ' cho ' + primaryCarryName + (bisNames ? ' (' + bisNames + ')' : '') + (topAugNames ? ' ho\u1eb7c l\u00f5i ' + topAugNames : '') + ', \u0111\u00e1nh theo nh\u1ecbp ' + levellingVi + '.';
    }
  }

  // 2. Dieu kien suc manh
  const curPcNote = String(comp.powerCondition?.note || '').trim();
  const badPc =
    !curPcNote ||
    curPcNote.length < 15 ||
    /^Tri\u1ec3n khai theo khung .*TFTAcademy/i.test(curPcNote) ||
    isMostlyEnglishText(curPcNote);
  if (badPc) {
    if (isHeroComp || emblemNames) {
      const keySrc = isHeroComp
        ? (heroAugName ? 'L\u00f5i Anh H\u00f9ng ' + heroAugName : 'L\u00f5i Anh H\u00f9ng ' + primaryCarryName)
        : emblemNames;
      comp.powerCondition = {
        type: 'emblem',
        note: 'Ph\u1ee5 thu\u1ed9c v\u00e0o ' + keySrc + ' \u0111\u1ec3 m\u1edf kh\u00f3a s\u1ee9c m\u1ea1nh; k\u1ebft h\u1ee3p ' + (bisNames || '\u0111\u1ed3 chu\u1ea9n') + ' cho ' + primaryCarryName + (rerollNames ? ' v\u00e0 roll ' + rerollNames + ' 3\u2605' : '') + '.',
      };
    } else if (isReroll) {
      comp.powerCondition = {
        type: 'both',
        note: 'C\u1ea7n v\u1eeba roll \u0111\u01b0\u1ee3c ' + (rerollNames || primaryCarryName) + ' 3\u2605 \u0111\u00fang nh\u1ecbp ' + levellingVi + ', v\u1eeba \u0111\u1ee7 b\u1ed9 \u0111\u1ed3 l\u00f5i (' + (bisNames || 'BIS') + ') cho ' + primaryCarryName + ' v\u00e0 \u0111\u1ed3 th\u1ee7 cho ' + mainTankName + '.',
      };
    } else if (isFast9 || highCostCount >= 4) {
      comp.powerCondition = {
        type: 'units',
        note: 'M\u1ea1nh \u1edf khung t\u01b0\u1edbng \u0111\u1eaft ti\u1ec1n 2\u2605 (' + primaryCarryName + ', ' + mainTankName + ' v\u00e0 d\u00e0n 4-5 v\u00e0ng); \u01b0u ti\u00ean kinh t\u1ebf gi\u1eef m\u00e1u l\u00ean c\u1ea5p, gh\u00e9p linh ho\u1ea1t ' + (bisNames || '\u0111\u1ed3 chu\u1ea9n') + '.',
      };
    } else {
      comp.powerCondition = {
        type: 'both',
        note: 'C\u1ea7n c\u1ea3 khung t\u01b0\u1edbng ch\u1ee7 l\u1ef1c 2\u2605 (' + primaryCarryName + ', ' + mainTankName + ') \u0111\u00fang nh\u1ecbp ' + levellingVi + ' l\u1eabn b\u1ed9 \u0111\u1ed3 chu\u1ea9n (' + (bisNames || 'BIS') + ') \u0111\u1ec3 \u0111\u1ee7 s\u00e1t th\u01b0\u01a1ng v\u00e0o Top 4.',
      };
    }
  }

  // 3. Khung giu mau dau / giua game chi tiet cho CA MetaTFT lan TFT Academy
  if (isGenericEarlyMid(comp.earlyMidFrame)) {
    comp.earlyMidFrame = buildDetailedEarlyMidFrame({
      comp,
      levellingVi,
      isReroll,
      isFast9,
      primaryCarryEntry,
      primaryCarryName,
      mainTankName,
      rerollNames,
      bisList,
      allEquipMap,
      uniqueBoard,
      topTraitsArr,
      champMap,
      traitByName,
      allChamps,
    });
  }

  // 4. Tips xep bai khac che (tieng Viet)
  if (needsVietnameseTips(comp.positioningTips)) {
    const isMelee = (primaryCarryEntry?.ch?.stats?.range || 1) <= 2;
    const secondPart = secondCarryName
      ? ', k\u1ebft h\u1ee3p \u0111\u1eb7t ' + secondCarryName + ' g\u00f3c \u0111\u1ed1i di\u1ec7n chia s\u00e1t th\u01b0\u01a1ng'
      : '';
    comp.positioningTips = isMelee
      ? '\u0110\u1eb7t ' + mainTankName + ' \u1edf h\u00e0ng \u0111\u1ea7u ch\u00ednh di\u1ec7n h\u00fat s\u00e1t th\u01b0\u01a1ng, x\u1ebfp ' + primaryCarryName + ' c\u1ea1nh s\u01b0\u1eddn h\u00e0ng 1-2 tr\u00e1nh b\u1ecb d\u1ed3n s\u00e1t th\u01b0\u01a1ng s\u1edbm' + secondPart + ', v\u00e0 soi lobby 5 gi\u00e2y cu\u1ed1i \u0111\u1ec3 \u0111\u1ed5i c\u00e1nh h\u1ee3p l\u00fd.'
      : '\u0110\u1eb7t ' + mainTankName + ' \u1edf h\u00e0ng \u0111\u1ea7u ch\u00ednh di\u1ec7n h\u00fat s\u00e1t th\u01b0\u01a1ng, b\u1ea3o v\u1ec7 ' + primaryCarryName + ' \u1edf g\u00f3c an to\u00e0n h\u00e0ng sau' + secondPart + ', v\u00e0 soi lobby 5 gi\u00e2y cu\u1ed1i \u0111\u1ec3 n\u00e9 S\u00e1t Th\u1ee7 / kh\u1ed1ng ch\u1ebf.';
  }

  return comp;
}
module.exports = {
  fetchLiveMetaComps,
};
