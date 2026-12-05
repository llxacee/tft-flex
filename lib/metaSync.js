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
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);

  let compsJson;
  let statsJson;
  try {
    const [cdRes, stRes] = await Promise.all([
      fetch(`https://api-hc.metatft.com/tft-comps-api/comps_data?tft_set=${encodeURIComponent(setMutator)}`, {
        signal: controller.signal,
      }),
      fetch(`https://api-hc.metatft.com/tft-comps-api/comps_stats?tft_set=${encodeURIComponent(setMutator)}`, {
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
  const completedMap = new Map((gameData.completedItems || []).map((i) => [i.apiName, i]));
  const artifactMap = new Map((gameData.artifacts || []).map((i) => [i.apiName, i]));
  const emblemMap = new Map((gameData.emblems || []).map((i) => [i.apiName, i]));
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
  const enriched = [];

  for (const cl of rawClusters) {
    const idStr = String(cl.Cluster);
    const st = statsByCluster.get(idStr) || {
      avp: Number((cl.overall?.avg || 4.5).toFixed(2)),
      top4: 50.0,
      winrate: 12.0,
      count: Number(cl.overall?.count || 0),
    };
    if (st.count < 3000) continue;

    const units = String(cl.units_string || '')
      .split(',')
      .map((s) => resolveChampion(s.trim(), champByApi, champByLower))
      .filter(Boolean);
    if (units.length < 5) continue;

    enriched.push({ cl, st, units });
  }

  enriched.sort((a, b) => a.st.avp - b.st.avp);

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

  // 16 Hot Meta: high playrate (>= 25,000 games) + best AVP
  for (const entry of enriched) {
    if (picked.length >= 16) break;
    if (entry.st.count >= 25000) {
      const key = `${buildCompBaseTitle(entry.cl)}|${formatLevellingVi(entry.cl.levelling)}`;
      if (usedTitles.has(key)) continue;
      picked.push({ ...entry, tag: 'Hot Meta' });
      usedIds.add(String(entry.cl.Cluster));
      usedTitles.add(key);
    }
  }

  // 8 Anti-Meta: lower playrate (< 35,000 games, uncontested) + strong AVP
  for (const entry of enriched) {
    if (picked.length >= 24) break;
    const cid = String(entry.cl.Cluster);
    if (!usedIds.has(cid) && entry.st.count < 35000) {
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
      picked.push({ ...entry, tag: entry.st.count >= 25000 ? 'Hot Meta' : 'Anti-Meta' });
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
        ? `comp=${encodeURIComponent(clId)}&cluster_id=${encodeURIComponent(clusterId)}`
        : `comp=${encodeURIComponent(clId)}&tft_set=${encodeURIComponent(setMutator)}`;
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

    const positioningTips = `Đặt ${mainTankName} ở hàng đầu chính diện để hút sát thương, bảo vệ ${primaryCarryName} ở góc an toàn hàng sau và soi lobby ở 5 giây cuối để né Sát Thủ / khống chế.`;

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
  return dedupeComps([...metaTftComps, ...academyComps]).map((c) => ({
    ...c,
    angleTriggers: {
      ...(c.angleTriggers || {}),
      augments: (c.angleTriggers?.augments || []).filter((id) => !questAugs.has(id)),
    },
  }));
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
      kept[idx] = winner;
    }
  }
  return kept;
}

async function fetchTftAcademyComps(gameData, champByApi, setMutator) {
  const augByApi = new Map((gameData?.augments || []).map((a) => [a.apiName, a]));
  const itemByApi = new Map(
    [
      ...(gameData?.completedItems || []),
      ...(gameData?.emblems || []),
      ...(gameData?.artifacts || []),
      ...(gameData?.radiantItems || []),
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

      const tierUpper = String(g.tier || '').toUpperCase();
      const tag = tierUpper === 'S' ? 'S-Tier' : tierUpper === 'A' ? 'Meta' : 'Anti-Meta';
      const styleText = String(g.style || 'Fast 8').trim();
      const tipsText = Array.isArray(g.tips) && g.tips.length ? g.tips.join(' • ') : '';
      const bisItems = Array.from(bisSet).slice(0, 6);

      results.push({
        id: `meta_academy_${g.id || g.compSlug || idx}`,
        name: g.title || 'Đội hình mới',
        tag,
        isSample: true,
        isMetaSynced: true,
        source: 'TFTAcademy',
        condition: `Nguồn TFTAcademy (Hạng ${tierUpper || 'A'} • ${styleText}).`,
        powerCondition: {
          type: 'both',
          note: `Triển khai theo khung ${styleText} từ TFTAcademy; ưu tiên ghép đồ chuẩn cho chủ lực.`,
        },
        rerollTargets,
        angleTriggers: {
          emblems: [],
          artifacts: [],
          augments: (Array.isArray(g.augments) ? g.augments : [])
            .filter((a) => a && !a.disabled && augByApi.has(a.apiName))
            .map((a) => a.apiName)
            .slice(0, 6),
          components: [],
        },
        carries,
        earlyMidFrame: `Lối chơi ${styleText} (TFTAcademy).`,
        earlyBoards: [],
        board,
        bisItems,
        slamItems: bisItems.slice(0, 3),
        positioningTips: tipsText || 'Xếp bài theo sơ đồ chuẩn từ TFTAcademy và linh hoạt đổi góc theo lobby.',
        teamPlannerCode: encodeTeamPlannerCode(
          board.map((b) => b.championApiName),
          champByApi,
          setMutator
        ),
        metaStats: {
          avp: tierUpper === 'S' ? 3.85 : tierUpper === 'A' ? 4.15 : 4.45,
          top4: tierUpper === 'S' ? 60.0 : tierUpper === 'A' ? 54.0 : 48.0,
          winrate: tierUpper === 'S' ? 16.0 : tierUpper === 'A' ? 12.5 : 9.5,
          count: 0,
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

module.exports = {
  fetchLiveMetaComps,
};
