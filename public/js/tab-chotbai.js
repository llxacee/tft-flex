(() => {
  const ITEM_CATEGORIES = [
    { id: 'components', label: '⚔️ Mảnh' },
    { id: 'completed', label: '🛡️ Trang bị' },
    { id: 'emblems', label: '🏷️ Ấn' },
    { id: 'artifacts', label: '🔮 Tạo Tác' },
    { id: 'radiant', label: '✨ Ánh Sáng' },
  ];

  const local = {
    category: 'components',
    itemSearch: '',
    champSearch: '',
    champCost: 'all',
    compSearch: '',
    resultFilter: 'all', // 'all' | 'matched' | 'pinned'
    focusedCompId: null,
    pinnedCompId: null,
    hydratedFromLive: false,
    selected: {
      components: new Set(),
      completed: new Set(),
      emblems: new Set(),
      artifacts: new Set(),
      radiant: new Set(),
    },
    ownedChamps: new Set(),
  };

  let itemSearchTimer = null;
  let champSearchTimer = null;
  let compSearchTimer = null;
  let syncItemsTimer = null;

  function normCompSearch(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function matchCompQuery(entry, qNorm, maps) {
    if (!qNorm) return true;
    const comp = entry.comp || {};
    const parts = [comp.name, comp.source, comp.tag, comp.levelling, comp.playstyle];
    for (const id of comp.carries || []) {
      const ch = maps.champMap.get(id);
      if (ch?.name) parts.push(ch.name);
      parts.push(id);
    }
    for (const u of comp.board || []) {
      const ch = maps.champMap.get(u?.championApiName);
      if (ch?.name) parts.push(ch.name);
    }
    const haystack = normCompSearch(parts.join(' '));
    const hayCompact = haystack.replace(/\s+/g, '');
    return qNorm.split(' ').every((tok) => haystack.includes(tok) || hayCompact.includes(tok));
  }

  function buildCompResultsListHtml(visibleResults, totalSelected, focusedEntry, maps) {
    const { escapeHtml, iconUrl, costClass, tipAttrs, getPowerConditionMeta } = window.TFT_HUB.helpers;
    if (!visibleResults.length) {
      const hasQ = Boolean(String(local.compSearch || '').trim());
      return `<div class="muted cb-empty-mini" style="padding:28px;">${
        hasQ
          ? `Không tìm thấy bài nào khớp <strong>"${escapeHtml(local.compSearch.trim())}"</strong>. Thử gõ tên tướng, tên bài hoặc bấm <strong>×</strong> để xóa.`
          : 'Không có bài nào khớp bộ lọc hiện tại. Thử bấm <strong>Tất cả</strong> hoặc bỏ bớt đồ đã chọn.'
      }</div>`;
    }
    return visibleResults
      .map((entry) => {
        const comp = entry.comp;
        const isPinned = local.pinnedCompId === comp.id;
        const isFocused = focusedEntry?.id === comp.id;
        const tagBadge =
          comp.tag === 'Anti-Meta'
            ? `<span class="badge-anti">Anti-Meta</span>`
            : `<span class="badge-hot">Hot Meta</span>`;
        const pcMeta = comp.powerCondition?.type ? getPowerConditionMeta(comp.powerCondition.type) : null;

        const carriesHtml = (comp.carries || [])
          .map((id) => maps.champMap.get(id))
          .filter(Boolean)
          .slice(0, 3)
          .map(
            (c) => `<img class="champ-avatar cb-carry-avatar ${costClass(c.cost)}" ${tipAttrs('champion', c.apiName)} src="${iconUrl(c.iconPath, c.name)}" alt="${escapeHtml(c.name)}" />`
          )
          .join('');

        const bisHtml = (comp.bisItems || [])
          .map((id) => maps.allItemsMap.get(id))
          .filter(Boolean)
          .slice(0, 4)
          .map(
            (it) => `<img class="cb-bis-icon" ${tipAttrs('item', it.apiName)} src="${iconUrl(it.iconPath, it.name)}" alt="${escapeHtml(it.name)}" />`
          )
          .join('');

        return `
          <article class="cb-comp-card ${isPinned ? 'is-pinned' : ''} ${isFocused ? 'is-focused' : ''}" data-cb-focus="${escapeHtml(comp.id)}">
            <div class="cb-comp-top">
              <div class="cb-comp-meta">
                <div class="cb-comp-name">
                  <span>${escapeHtml(comp.name)}</span>
                  ${isPinned ? `<span class="cb-pinned-tag">📌 Đã chốt</span>` : ''}
                </div>
                <div class="flex-row" style="gap:5px;margin-top:4px;">
                  ${tagBadge}
                  ${pcMeta ? `<span class="power-badge ${pcMeta.className}">${pcMeta.shortLabel || pcMeta.label}</span>` : ''}
                  ${getSourceMetaPills(comp)}
                </div>
              </div>
              <div class="cb-match-box">
                <div class="cb-match-badge ${totalSelected ? getMatchColorClass(entry.matchPct) : `cb-match-tier-${escapeHtml(entry.tier)}`}">
                  ${totalSelected ? `${entry.matchPct}%` : escapeHtml(entry.tier)}
                </div>
                <div class="cb-match-sub">${totalSelected ? 'Độ khớp' : 'Hạng'}</div>
              </div>
            </div>

            <div class="cb-match-reason">${escapeHtml(entry.reason)}</div>

            <div class="cb-comp-bottom">
              <div class="flex-row" style="gap:6px;">
                <div class="flex-row" style="gap:3px;">${carriesHtml}</div>
                <div class="flex-row" style="gap:3px;">${bisHtml}</div>
              </div>
              <div class="flex-row" style="gap:5px;">
                <button type="button" class="btn-sm btn-cyan" data-cb-copy="${escapeHtml(comp.id)}">📋 Mã TP</button>
                <button type="button" class="btn-sm ${isPinned ? 'btn-primary cb-btn-pinned' : 'btn-primary'}" data-cb-pin="${escapeHtml(comp.id)}">
                  ${isPinned ? '✓ Đã chốt' : '📌 Chốt'}
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function getCategoryItems(category) {
    const gd = window.TFT_HUB.state.gameData || {};
    if (category === 'completed') return gd.completedItems || [];
    if (category === 'emblems') return gd.emblems || [];
    if (category === 'artifacts') return gd.artifacts || [];
    if (category === 'radiant') return gd.radiantItems || [];
    return gd.components || [];
  }

  function getCategoryMap(category, maps) {
    if (category === 'completed') return maps.completedMap;
    if (category === 'emblems') return maps.emblemMap;
    if (category === 'artifacts') return maps.artifactMap;
    if (category === 'radiant') return maps.radiantMap;
    return maps.compMap;
  }

  function getOwnedPayload() {
    return {
      ownedItems: {
        components: Array.from(local.selected.components),
        completed: Array.from(local.selected.completed),
        emblems: Array.from(local.selected.emblems),
        artifacts: Array.from(local.selected.artifacts),
        radiant: Array.from(local.selected.radiant),
      },
      ownedChamps: Array.from(local.ownedChamps),
    };
  }

  function countSelectedTotal() {
    return (
      local.selected.components.size +
      local.selected.completed.size +
      local.selected.emblems.size +
      local.selected.artifacts.size +
      local.selected.radiant.size +
      local.ownedChamps.size
    );
  }

  function hydrateFromLiveSnapshot(snap, { overwriteSelection = false } = {}) {
    if (!snap || typeof snap !== 'object') return;
    local.pinnedCompId = snap.pinnedCompId || null;
    if (overwriteSelection || !local.hydratedFromLive) {
      const items = snap.ownedItems || {};
      local.selected.components = new Set(Array.isArray(items.components) ? items.components : []);
      local.selected.completed = new Set(Array.isArray(items.completed) ? items.completed : []);
      local.selected.emblems = new Set(Array.isArray(items.emblems) ? items.emblems : []);
      local.selected.artifacts = new Set(Array.isArray(items.artifacts) ? items.artifacts : []);
      local.selected.radiant = new Set(Array.isArray(items.radiant) ? items.radiant : []);
      local.ownedChamps = new Set(Array.isArray(snap.ownedChamps) ? snap.ownedChamps : []);
      local.hydratedFromLive = true;
    }
    if (!local.focusedCompId && local.pinnedCompId) {
      local.focusedCompId = local.pinnedCompId;
    }
  }

  function pushOwnedToBackend() {
    clearTimeout(syncItemsTimer);
    syncItemsTimer = setTimeout(async () => {
      try {
        const snap = await window.TFT_HUB.helpers.apiJson('/api/live/items', {
          method: 'POST',
          body: JSON.stringify(getOwnedPayload()),
        });
        if (snap && snap.ok) {
          window.TFT_HUB.state.liveState = snap;
        }
      } catch {}
    }, 60);
  }

  async function togglePinComp(compId, triggerBtn = null) {
    const nextPin = local.pinnedCompId === compId ? null : compId;
    local.pinnedCompId = nextPin;
    if (nextPin) local.focusedCompId = nextPin;

    render();

    try {
      const snap = await window.TFT_HUB.helpers.apiJson('/api/live/pin', {
        method: 'POST',
        body: JSON.stringify({ compId: nextPin }),
      });
      if (snap && snap.ok) {
        window.TFT_HUB.state.liveState = snap;
      }
      const comp = (window.TFT_HUB.state.comps || []).find((c) => c.id === compId);
      if (nextPin) {
        window.TFT_HUB.helpers.showToast(`Đã chốt "${comp?.name || 'đội hình'}" ra Overlay!`, 'good');
        if (triggerBtn) window.TFT_HUB.helpers.flashButtonSuccess(triggerBtn, '✓ Đã chốt!');
      } else {
        window.TFT_HUB.helpers.showToast('Đã bỏ ghim đội hình hiện tại.', 'info');
      }
    } catch (err) {
      window.TFT_HUB.helpers.showToast(err?.message || 'Không thể ghim đội hình.', 'danger');
    }
  }

  function getMatchColorClass(pct) {
    if (pct >= 70) return 'cb-match-high';
    if (pct >= 40) return 'cb-match-mid';
    if (pct > 0) return 'cb-match-low';
    return 'cb-match-none';
  }

  function getSourceMetaPills(comp) {
    const { escapeHtml } = window.TFT_HUB.helpers;
    const ms = comp.metaStats;
    const hasRealStats = Boolean(ms && ms.avp != null && Number(ms.count || 0) > 0);
    const source = comp.source || (hasRealStats ? 'MetaTFT' : 'TFTAcademy');
    const cTier = comp.tier || comp.academyTier || ms?.tier || (hasRealStats ? (ms.avp <= 4.1 ? 'S' : ms.avp <= 4.35 ? 'A' : ms.avp <= 4.55 ? 'B' : 'C') : 'A');
    const lvl = ms?.levelling || '';

    if (hasRealStats) {
      const avpClr = ms.avp <= 4.0 ? '#6ee7b7' : ms.avp <= 4.35 ? '#fde047' : '#fda4af';
      return `
        <span class="badge-sample cb-num" style="color:${avpClr};">Tier ${escapeHtml(cTier)} • AVP ${ms.avp}</span>
        ${ms.top4 != null ? `<span class="badge-sample cb-num" style="color:#6ee7b7;">Top4 ${ms.top4}%</span>` : ''}
        ${lvl ? `<span class="badge-sample">${escapeHtml(lvl)}</span>` : ''}
      `;
    }

    // Tuân thủ GEMINI.md: TFT Academy không có thống kê trận thực — không bịa AVP/Top4
    const tierClr = cTier === 'X' ? '#c084fc' : cTier === 'S' ? '#fbbf24' : '#67e8f9';
    const srcLabel = source === 'TFTAcademy' ? 'TFT Academy' : source;
    return `
      <span class="badge-sample" style="color:${tierClr};">Tier ${escapeHtml(cTier)} • ${escapeHtml(srcLabel)}${lvl ? ` (${escapeHtml(lvl)})` : ''}</span>
    `;
  }

  function computeRankedResults() {
    const calc = window.TFT_PIVOT_CALC;
    const gd = window.TFT_HUB.state.gameData || {};
    const comps = window.TFT_HUB.state.comps || [];
    const maps = calc.buildLookupMaps(gd);
    const owned = getOwnedPayload();
    const ranked = calc.rankComps(comps, owned.ownedItems, owned.ownedChamps, maps);
    return { ranked, maps, owned };
  }

  function buildItemGridHtml() {
    const { escapeHtml, normalizeVi, iconUrl, tipAttrs } = window.TFT_HUB.helpers;
    const list = getCategoryItems(local.category);
    const q = normalizeVi(local.itemSearch);
    const filtered = q ? list.filter((it) => normalizeVi(it.name).includes(q)) : list;
    const tipType = 'item';

    if (!filtered.length) {
      return `<div class="muted cb-empty-mini">Không tìm thấy trang bị khớp "${escapeHtml(local.itemSearch)}".</div>`;
    }
    return filtered
      .slice(0, 120)
      .map((it) => {
        const isSel = local.selected[local.category].has(it.apiName);
        return `
          <button type="button" class="cb-tile ${isSel ? 'selected' : ''}" data-cb-pick-item="${escapeHtml(it.apiName)}" ${tipAttrs(tipType, it.apiName)} title="${escapeHtml(it.name)}">
            <img src="${iconUrl(it.iconPath, it.name)}" loading="lazy" alt="${escapeHtml(it.name)}" />
            <span>${escapeHtml(it.name)}</span>
          </button>
        `;
      })
      .join('');
  }

  function buildChampGridHtml() {
    const { escapeHtml, normalizeVi, iconUrl, costClass, tipAttrs } = window.TFT_HUB.helpers;
    const champs = window.TFT_HUB.state.gameData?.champions || [];
    const q = normalizeVi(local.champSearch);
    const filtered = champs.filter((c) => {
      if (local.champCost !== 'all' && Number(c.cost) !== Number(local.champCost)) return false;
      if (q && !normalizeVi(c.name).includes(q)) return false;
      return true;
    });

    if (!filtered.length) {
      return `<div class="muted cb-empty-mini">Không có tướng phù hợp.</div>`;
    }
    return filtered
      .slice(0, 120)
      .map((c) => {
        const isSel = local.ownedChamps.has(c.apiName);
        return `
          <button type="button" class="cb-champ-tile ${costClass(c.cost)} ${isSel ? 'selected' : ''}" data-cb-pick-champ="${escapeHtml(c.apiName)}" ${tipAttrs('champion', c.apiName)} title="${escapeHtml(c.name)} (${c.cost} vàng)">
            <img src="${iconUrl(c.iconPath, c.name)}" loading="lazy" alt="${escapeHtml(c.name)}" />
            <span class="cb-champ-name">${escapeHtml(c.name)}</span>
          </button>
        `;
      })
      .join('');
  }

  function buildMiniBoardHtml(comp, maps) {
    const { escapeHtml, iconUrl, costClass, tipAttrs } = window.TFT_HUB.helpers;
    const cellMap = new Map();
    for (const u of comp?.board || []) {
      const r = Number(u.row);
      const c = Number(u.col);
      if (Number.isInteger(r) && Number.isInteger(c)) {
        cellMap.set(`${r}:${c}`, u);
      }
    }
    const rows = [];
    for (let r = 0; r < 4; r++) {
      const cells = [];
      for (let c = 0; c < 7; c++) {
        const unit = cellMap.get(`${r}:${c}`);
        if (!unit) {
          cells.push(`<div class="cb-hex"></div>`);
          continue;
        }
        const ch = maps.champMap.get(unit.championApiName);
        if (!ch) {
          cells.push(`<div class="cb-hex"></div>`);
          continue;
        }
        const stars = unit.isThreeStar ? `<span class="cb-hex-stars">★★★</span>` : '';
        const carryCls = unit.isCarry ? 'is-carry' : '';
        const itemsDots = (unit.items || [])
          .slice(0, 3)
          .map((itId) => {
            const it = maps.allItemsMap.get(itId);
            return it ? `<img class="cb-hex-item" src="${iconUrl(it.iconPath, it.name)}" alt="${escapeHtml(it.name)}" />` : '';
          })
          .join('');
        cells.push(`
          <div class="cb-hex occupied ${costClass(ch.cost)} ${carryCls}" ${tipAttrs('champion', ch.apiName)}>
            <div class="cb-hex-inner">
              <img src="${iconUrl(ch.iconPath, ch.name)}" alt="${escapeHtml(ch.name)}" />
            </div>
            ${stars}
            ${itemsDots ? `<div class="cb-hex-items">${itemsDots}</div>` : ''}
          </div>
        `);
      }
      rows.push(`<div class="cb-hex-row ${r % 2 === 1 ? 'odd' : ''}">${cells.join('')}</div>`);
    }
    return `<div class="cb-mini-board">${rows.join('')}</div>`;
  }

  function buildDetailColumnHtml(entry, maps, owned) {
    const { escapeHtml, iconUrl, costClass, tipAttrs, getPowerConditionMeta, getCompRerollTargets } = window.TFT_HUB.helpers;
    if (!entry || !entry.comp) {
      return `
        <div class="card cb-col-detail">
          <div class="muted" style="padding:28px 12px;text-align:center;">
            Chọn 1 đội hình ở cột giữa để xem chi tiết bàn cờ, khung giữ máu và thứ tự nhặt mảnh đi chợ.
          </div>
        </div>
      `;
    }

    const comp = entry.comp;
    const isPinned = local.pinnedCompId === comp.id;
    const benchSlots = window.TFT_HUB.state.liveState?.cvEvents?.itemBench?.slots || [];
    const equippedUnits = window.TFT_HUB.state.liveState?.cvEvents?.equipped?.units || [];
    const activeTraits = window.TFT_HUB.state.liveState?.cvEvents?.activeTraits?.traits || [];
    const carousel = window.TFT_PIVOT_CALC.buildCarouselPriority(comp, owned.ownedItems, maps, window.TFT_HUB.state.itemStats, equippedUnits, benchSlots, activeTraits);
    const topCarousel = carousel.slice(0, 6);
    const craftableNow =
      typeof window.TFT_PIVOT_CALC.buildCraftableNow === 'function'
        ? window.TFT_PIVOT_CALC.buildCraftableNow(owned.ownedItems, benchSlots, comp, maps, window.TFT_HUB.state.itemStats, equippedUnits)
        : window.TFT_HUB.state.liveState?.derived?.craftableNow || [];
    const special =
      typeof window.TFT_PIVOT_CALC.buildSpecialSuggestions === 'function'
        ? window.TFT_PIVOT_CALC.buildSpecialSuggestions(comp, owned.ownedItems, maps, null, window.TFT_HUB.state.itemStats, equippedUnits, benchSlots, activeTraits)
        : window.TFT_HUB.state.liveState?.derived?.specialSuggestions || { emblems: [], artifacts: [], radiant: [] };
    const mkSpecialHtml = (arr, borderClr) =>
      (arr || [])
        .map(
          (it) => `<span style="position:relative;display:inline-flex;" title="${escapeHtml(it.name)} — ${escapeHtml(it.reason)}"><img class="cb-detail-item" style="border-color:${it.owned ? '#10b981' : borderClr};opacity:${it.owned ? '0.6' : '1'};" ${tipAttrs('item', it.itemApi)} src="${iconUrl(it.iconPath, it.name)}" alt="${escapeHtml(it.name)}" />${it.owned ? '<span style="position:absolute;right:-2px;bottom:-2px;font-size:9px;background:#10b981;color:#052e16;border-radius:99px;padding:0 3px;font-weight:900;">✓</span>' : ''}</span>`
        )
        .join('');
    const embSpecHtml = mkSpecialHtml(special.emblems, '#f59e0b');
    const artSpecHtml = mkSpecialHtml(special.artifacts, '#a855f7');
    const radSpecHtml = mkSpecialHtml(special.radiant, '#38bdf8');
    const pcMeta = comp.powerCondition?.type ? getPowerConditionMeta(comp.powerCondition.type) : null;
    const rerollIds = getCompRerollTargets(comp);
    const rerollChamps = rerollIds.map((id) => maps.champMap.get(id)).filter(Boolean);

    const bisHtml = (comp.bisItems || [])
      .map((id) => maps.allItemsMap.get(id))
      .filter(Boolean)
      .map(
        (it) => `<img class="cb-detail-item" ${tipAttrs('item', it.apiName)} src="${iconUrl(it.iconPath, it.name)}" alt="${escapeHtml(it.name)}" title="${escapeHtml(it.name)}" />`
      )
      .join('');

    const slamHtml = (comp.slamItems || [])
      .map((id) => maps.allItemsMap.get(id))
      .filter(Boolean)
      .map(
        (it) => `<img class="cb-detail-item cb-detail-item-slam" ${tipAttrs('item', it.apiName)} src="${iconUrl(it.iconPath, it.name)}" alt="${escapeHtml(it.name)}" title="${escapeHtml(it.name)}" />`
      )
      .join('');

    return `
      <div class="card cb-col-detail stack-sm">
        <div class="cb-detail-head">
          <div>
            <div class="cb-detail-title">${escapeHtml(comp.name)}</div>
            <div class="flex-row" style="gap:5px;margin-top:4px;">
              ${getSourceMetaPills(comp)}
              ${pcMeta ? `<span class="power-badge ${pcMeta.className}">${pcMeta.shortLabel || pcMeta.label}</span>` : ''}
            </div>
          </div>
          ${
            countSelectedTotal() > 0
              ? `<div class="cb-match-badge ${getMatchColorClass(entry.matchPct)}">${entry.matchPct}%</div>`
              : ''
          }
        </div>

        <div class="flex-row" style="gap:6px;">
          <button type="button" class="btn-sm ${isPinned ? 'btn-primary cb-btn-pinned' : 'btn-primary'}" data-cb-pin="${escapeHtml(comp.id)}" style="flex:1;">
            ${isPinned ? '✓ Đã chốt (bỏ ghim)' : '📌 Chốt ra Overlay'}
          </button>
          <button type="button" class="btn-sm btn-cyan" data-cb-copy="${escapeHtml(comp.id)}" title="Copy Mã Team Planner">📋 Mã TP</button>
          <button type="button" class="btn-sm" data-cb-open="${escapeHtml(comp.id)}" title="Mở toàn bộ giáo án">↗</button>
        </div>

        <div class="cb-info-box">
          <div class="cb-info-label">🎯 Điều kiện chốt bài</div>
          <div>${escapeHtml(comp.condition || 'Chưa có mô tả điều kiện chốt bài.')}</div>
        </div>

        ${
          comp.powerCondition?.note
            ? `<div class="cb-info-box cb-info-power">
                <div class="cb-info-label">⚡ Điều kiện sức mạnh</div>
                <div>${escapeHtml(comp.powerCondition.note)}</div>
              </div>`
            : ''
        }

        ${
          comp.earlyMidFrame
            ? `<div class="cb-info-box cb-info-frame">
                <div class="cb-info-label">🛡️ Khung giữ máu đầu / giữa game</div>
                <div>${escapeHtml(comp.earlyMidFrame)}</div>
              </div>`
            : ''
        }

        <div>
          <div class="cb-section-label">🗺️ Bàn cờ xếp bài thu gọn</div>
          ${buildMiniBoardHtml(comp, maps)}
        </div>

        ${
          bisHtml || slamHtml
            ? `<div class="cb-items-row">
                ${bisHtml ? `<div><div class="cb-section-label">⚔️ Đồ chuẩn</div><div class="flex-row" style="gap:4px;">${bisHtml}</div></div>` : ''}
                ${slamHtml ? `<div><div class="cb-section-label">🧩 Đồ giữ máu</div><div class="flex-row" style="gap:4px;">${slamHtml}</div></div>` : ''}
              </div>`
            : ''
        }

        ${
          embSpecHtml || artSpecHtml || radSpecHtml
            ? `<div class="cb-items-row" style="flex-wrap:wrap;">
                ${embSpecHtml ? `<div><div class="cb-section-label">🏷️ Ấn</div><div class="flex-row" style="gap:4px;">${embSpecHtml}</div></div>` : ''}
                ${artSpecHtml ? `<div><div class="cb-section-label">🔮 Tạo tác hợp</div><div class="flex-row" style="gap:4px;">${artSpecHtml}</div></div>` : ''}
                ${radSpecHtml ? `<div><div class="cb-section-label">✨ Ánh Sáng</div><div class="flex-row" style="gap:4px;">${radSpecHtml}</div></div>` : ''}
              </div>`
            : ''
        }

        ${
          rerollChamps.length
            ? `<div>
                <div class="cb-section-label">🎲 Mục tiêu Roll 3★</div>
                <div class="flex-row" style="gap:5px;">
                  ${rerollChamps
                    .map(
                      (c) => `
                    <span class="reroll-unit-chip" ${tipAttrs('champion', c.apiName)}>
                      <img class="${costClass(c.cost)}" src="${iconUrl(c.iconPath, c.name)}" alt="${escapeHtml(c.name)}" />
                      <span class="reroll-unit-stars">★★★</span>
                      <span class="reroll-unit-name">${escapeHtml(c.name)}</span>
                    </span>
                  `
                    )
                    .join('')}
                </div>
              </div>`
            : ''
        }

        ${
          craftableNow.length
            ? `<div>
                <div class="cb-section-label">⚡ Ghép được NGAY (${craftableNow.length})</div>
                <div class="cb-craftable-list">
                  ${craftableNow
                    .slice(0, 5)
                    .map(
                      (cr) => `
                    <div class="cb-craft-row cb-craft-${escapeHtml(cr.tag)}">
                      <div class="cb-craft-pair">
                        <img src="${iconUrl(cr.pair[0].iconPath, cr.pair[0].name)}" alt="${escapeHtml(cr.pair[0].name)}" title="${escapeHtml(cr.pair[0].name)}" />
                        <span>+</span>
                        <img src="${iconUrl(cr.pair[1].iconPath, cr.pair[1].name)}" alt="${escapeHtml(cr.pair[1].name)}" title="${escapeHtml(cr.pair[1].name)}" />
                        <span>→</span>
                        <img class="cb-craft-result" src="${iconUrl(cr.iconPath, cr.name)}" alt="${escapeHtml(cr.name)}" ${tipAttrs('item', cr.itemApi)} />
                      </div>
                      <div class="cb-carousel-info">
                        <div class="cb-carousel-name">${escapeHtml(cr.name)}</div>
                        <div class="cb-carousel-reason">${escapeHtml(cr.reason)}</div>
                      </div>
                      <span class="cb-craft-tag cb-craft-tag-${escapeHtml(cr.tag)}">${cr.tag === 'bis' ? 'Đồ chuẩn' : cr.tag === 'slam' ? 'Giữ máu' : 'Linh hoạt'}</span>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              </div>`
            : ''
        }

        <div>
          <div class="cb-section-label">🛒 Ưu tiên mảnh đi chợ (theo đồ đang có)</div>
          <div class="cb-carousel-list">
            ${topCarousel
              .map(
                (item) => `
              <div class="cb-carousel-row ${item.canCraftNow ? 'can-craft' : ''}">
                <span class="cb-tier-pill cb-tier-${item.tier}">${item.tier}</span>
                <img src="${iconUrl(item.iconPath, item.name)}" alt="${escapeHtml(item.name)}" ${tipAttrs('item', item.componentApi)} />
                <div class="cb-carousel-info">
                  <div class="cb-carousel-name">${escapeHtml(item.name)}</div>
                  <div class="cb-carousel-reason">${escapeHtml(item.reason)}</div>
                </div>
                ${item.canCraftNow ? `<span class="cb-craft-now-tag">Ghép ngay</span>` : ''}
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  function render() {
    const root = document.getElementById('tab-chotbai');
    if (!root) return;

    if (!local.hydratedFromLive && window.TFT_HUB.state.liveState) {
      hydrateFromLiveSnapshot(window.TFT_HUB.state.liveState, { overwriteSelection: false });
    }

    const { escapeHtml, iconUrl, costClass, tipAttrs, copyText, switchTab, getPowerConditionMeta } = window.TFT_HUB.helpers;
    const { ranked, maps, owned } = computeRankedResults();
    const totalSelected = countSelectedTotal();

    // Available champion costs (auto-include 7 cost if set has it)
    const allChamps = window.TFT_HUB.state.gameData?.champions || [];
    const costOptions = [1, 2, 3, 4, 5];
    if (allChamps.some((c) => Number(c.cost) === 7)) costOptions.push(7);

    // Filter results for Column 2 (tab filter + search query)
    const compQNorm = normCompSearch(local.compSearch);
    const visibleResults = ranked.filter((r) => {
      if (local.resultFilter === 'matched' && !(r.matchedTotal > 0)) return false;
      if (local.resultFilter === 'pinned' && r.id !== local.pinnedCompId) return false;
      return matchCompQuery(r, compQNorm, maps);
    });

    // Resolve focused entry for Column 3
    let focusedEntry =
      ranked.find((r) => r.id === local.focusedCompId) ||
      ranked.find((r) => r.id === local.pinnedCompId) ||
      visibleResults[0] ||
      ranked[0] ||
      null;
    if (focusedEntry && !local.focusedCompId) {
      local.focusedCompId = focusedEntry.id;
    }

    // Selected chips (all 5 item categories + owned champs)
    const selectedChips = [];
    for (const cat of ITEM_CATEGORIES) {
      const catMap = getCategoryMap(cat.id, maps);
      for (const id of local.selected[cat.id]) {
        const obj = catMap.get(id);
        if (obj) selectedChips.push({ kind: 'item', cat: cat.id, id, obj });
      }
    }
    for (const id of local.ownedChamps) {
      const ch = maps.champMap.get(id);
      if (ch) selectedChips.push({ kind: 'champ', cat: 'champions', id, obj: ch });
    }

    const pinnedComp = local.pinnedCompId ? ranked.find((r) => r.id === local.pinnedCompId) : null;
    const isAutoBench = window.TFT_HUB.state.liveState?.ownedItemsSource === 'auto-bench';
    const compCounts = window.TFT_HUB.state.liveState?.derived?.componentCounts || {};

    root.innerHTML = `
      <div class="cb-layout-3">
        <!-- CỘT 1: ĐỒ ĐANG CÓ (5 TAB) & TƯỚNG ĐANG GIỮ -->
        <div class="card cb-col-picker stack-sm">
          <div class="flex-between">
            <span class="cb-panel-heading">🎯 Tình huống hiện tại ${isAutoBench ? `<span class="badge-sample" style="color:#6ee7b7;font-size:10px;margin-left:4px;" title="Tự đồng bộ từ Tủ đồ 2D và đồ lắp dưới thanh máu xanh của tướng bạn — bấm Trận mới để xóa">🤖 Auto Tủ đồ &amp; Tướng</span>` : ''}</span>
            ${
              totalSelected > 0
                ? `<button type="button" id="cbClearAll" class="btn-sm btn-danger" title="Xóa toàn bộ đồ & tướng để bắt đầu trận mới">↺ Trận mới (${totalSelected})</button>`
                : ''
            }
          </div>

          ${
            selectedChips.length
              ? `<div class="cb-selected-strip">
                  ${selectedChips
                    .map((s) =>
                      s.kind === 'champ'
                        ? `<button type="button" class="cb-chip cb-chip-champ ${costClass(s.obj.cost)}" data-cb-remove="champions:${escapeHtml(s.id)}" ${tipAttrs('champion', s.id)}>
                            <img src="${iconUrl(s.obj.iconPath, s.obj.name)}" alt="${escapeHtml(s.obj.name)}" />
                            <span>${escapeHtml(s.obj.name)} ×</span>
                          </button>`
                        : `<button type="button" class="cb-chip" data-cb-remove="${s.cat}:${escapeHtml(s.id)}" ${tipAttrs('item', s.id)}>
                            <img src="${iconUrl(s.obj.iconPath, s.obj.name)}" alt="${escapeHtml(s.obj.name)}" />
                            <span>${escapeHtml(s.obj.name)}${s.cat === 'components' && (compCounts[s.id] || 0) > 1 ? ` <b>x${compCounts[s.id]}</b>` : ''} ×</span>
                          </button>`
                    )
                    .join('')}
                </div>`
              : `<div class="muted" style="font-size:12px;">Chọn Ấn, Đồ, Mảnh hoặc Tướng đang giữ để app chấm <strong>% Độ khớp</strong> tức thì.</div>`
          }

          <div class="cb-cat-tabs">
            ${ITEM_CATEGORIES.map((c) => {
              const cnt = local.selected[c.id].size;
              return `<button type="button" class="cb-cat-btn ${local.category === c.id ? 'active' : ''}" data-cb-cat="${c.id}">
                <span>${c.label}</span>
                ${cnt > 0 ? `<span class="cb-cat-count">${cnt}</span>` : ''}
              </button>`;
            }).join('')}
          </div>

          <input id="cbItemSearch" class="cb-search-input" type="text" placeholder="Tìm nhanh (tiếng Việt không dấu)..." value="${escapeHtml(local.itemSearch)}" />

          <div id="cbItemGrid" class="cb-item-grid">
            ${buildItemGridHtml()}
          </div>

          <div class="cb-divider"></div>

          <div class="cb-champ-header">
            <span class="cb-panel-heading">🦸 Tướng đang giữ ${local.ownedChamps.size ? `<span class="cb-inline-count">${local.ownedChamps.size}</span>` : ''}</span>
            <div class="cb-cost-pills">
              <button type="button" class="cb-cost-btn ${local.champCost === 'all' ? 'active' : ''}" data-cb-cost="all">Tất cả</button>
              ${costOptions
                .map(
                  (c) => `<button type="button" class="cb-cost-btn ${String(local.champCost) === String(c) ? 'active' : ''}" data-cb-cost="${c}">${c}v</button>`
                )
                .join('')}
            </div>
          </div>

          <input id="cbChampSearch" class="cb-search-input" type="text" placeholder="Tìm tướng đang giữ..." value="${escapeHtml(local.champSearch)}" />

          <div id="cbChampGrid" class="cb-champ-grid">
            ${buildChampGridHtml()}
          </div>
        </div>

        <!-- CỘT 2: KẾT QUẢ GỢI Ý (% ĐỘ KHỚP) + NÚT CHỐT -->
        <div class="card cb-col-results stack-sm">
          <div class="flex-between" style="flex-wrap:wrap;gap:8px;">
            <div>
              <div id="cbCompResultsHeading" class="cb-panel-heading">📌 Gợi ý xoay bài (${visibleResults.length}/${ranked.length})</div>
              <div class="muted" style="font-size:11.5px;">Trọng số: <strong>Ấn</strong> &gt; <strong>Đồ lớn / Tạo tác / Ánh sáng</strong> &gt; <strong>Mảnh</strong> &gt; <strong>Tướng</strong></div>
            </div>
            <div class="flex-row" style="gap:5px;">
              <button type="button" class="pill-btn ${local.resultFilter === 'all' ? 'active' : ''}" data-cb-filter="all">Tất cả</button>
              <button type="button" class="pill-btn ${local.resultFilter === 'matched' ? 'active' : ''}" data-cb-filter="matched" ${totalSelected === 0 ? 'disabled' : ''}>Có khớp</button>
              <button type="button" class="pill-btn ${local.resultFilter === 'pinned' ? 'active' : ''}" data-cb-filter="pinned" ${!pinnedComp ? 'disabled' : ''}>Đã chốt</button>
            </div>
          </div>

          <div style="position:relative;display:flex;align-items:center;">
            <input id="cbCompSearch" class="cb-search-input" style="padding-right:30px;width:100%;" type="text" placeholder="🔍 Tìm tên bài hoặc tướng (vd: jax, ashe, fast 9)..." value="${escapeHtml(local.compSearch)}" />
            <button id="cbCompSearchClear" type="button" class="btn-sm ${local.compSearch ? '' : 'hidden'}" style="position:absolute;right:5px;padding:1px 6px;min-width:0;line-height:1.2;" title="Xóa từ khóa">×</button>
          </div>

          <div id="cbCompResultsList" class="cb-results-list">
            ${buildCompResultsListHtml(visibleResults, totalSelected, focusedEntry, maps)}
          </div>
        </div>

        <!-- CỘT 3: CHI TIẾT ĐỘI HÌNH TẠI CHỖ (STICKY) -->
        ${buildDetailColumnHtml(focusedEntry, maps, owned)}
      </div>
    `;

    // Bind Column 1 category tabs
    root.querySelectorAll('[data-cb-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.category = btn.dataset.cbCat;
        local.itemSearch = '';
        render();
      });
    });

    // Bind debounced item search (no full re-render -> keeps focus & Vietnamese IME smooth)
    const itemSearchEl = document.getElementById('cbItemSearch');
    if (itemSearchEl) {
      itemSearchEl.addEventListener('input', (e) => {
        local.itemSearch = e.target.value;
        clearTimeout(itemSearchTimer);
        itemSearchTimer = setTimeout(() => {
          const grid = document.getElementById('cbItemGrid');
          if (grid) {
            grid.innerHTML = buildItemGridHtml();
            bindItemPickers(grid);
          }
        }, 120);
      });
    }

    // Bind debounced champion search
    const champSearchEl = document.getElementById('cbChampSearch');
    if (champSearchEl) {
      champSearchEl.addEventListener('input', (e) => {
        local.champSearch = e.target.value;
        clearTimeout(champSearchTimer);
        champSearchTimer = setTimeout(() => {
          const grid = document.getElementById('cbChampGrid');
          if (grid) {
            grid.innerHTML = buildChampGridHtml();
            bindChampPickers(grid);
          }
        }, 120);
      });
    }

    // Bind champion cost pills
    root.querySelectorAll('[data-cb-cost]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.champCost = btn.dataset.cbCost;
        const grid = document.getElementById('cbChampGrid');
        root.querySelectorAll('[data-cb-cost]').forEach((b) => b.classList.toggle('active', b === btn));
        if (grid) {
          grid.innerHTML = buildChampGridHtml();
          bindChampPickers(grid);
        }
      });
    });

    const bindItemPickers = (scope) => {
      scope.querySelectorAll('[data-cb-pick-item]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.cbPickItem;
          const set = local.selected[local.category];
          if (set.has(id)) set.delete(id);
          else set.add(id);
          pushOwnedToBackend();
          render();
        });
      });
    };

    const bindChampPickers = (scope) => {
      scope.querySelectorAll('[data-cb-pick-champ]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.cbPickChamp;
          if (local.ownedChamps.has(id)) local.ownedChamps.delete(id);
          else local.ownedChamps.add(id);
          pushOwnedToBackend();
          render();
        });
      });
    };

    bindItemPickers(root);
    bindChampPickers(root);

    // Clear all
    const clearBtn = document.getElementById('cbClearAll');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        Object.values(local.selected).forEach((s) => s.clear());
        local.ownedChamps.clear();
        if (local.resultFilter === 'matched') local.resultFilter = 'all';
        clearTimeout(syncItemsTimer);
        window.TFT_HUB.helpers.apiJson('/api/live/items', {
          method: 'POST',
          body: JSON.stringify({ clearAll: true }),
        }).then((snap) => {
          if (snap && snap.ok) window.TFT_HUB.state.liveState = snap;
        }).catch(() => {});
        render();
      });
    }

    // Remove single chip
    root.querySelectorAll('[data-cb-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [cat, id] = btn.dataset.cbRemove.split(':');
        if (cat === 'champions') local.ownedChamps.delete(id);
        else local.selected[cat]?.delete(id);
        pushOwnedToBackend();
        render();
      });
    });

    // Result filter pills
    root.querySelectorAll('[data-cb-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        local.resultFilter = btn.dataset.cbFilter;
        render();
      });
    });

    const bindResultActions = (scope) => {
      scope.querySelectorAll('[data-cb-focus]').forEach((card) => {
        card.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          local.focusedCompId = card.dataset.cbFocus;
          render();
        });
      });

      scope.querySelectorAll('[data-cb-pin]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          togglePinComp(btn.dataset.cbPin, btn);
        });
      });

      scope.querySelectorAll('[data-cb-copy]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const comp = (window.TFT_HUB.state.comps || []).find((c) => c.id === btn.dataset.cbCopy);
          const code =
            (comp?.teamPlannerCode || '').trim() ||
            window.TFT_HUB.helpers.encodeTeamPlannerCode((comp?.board || []).map((u) => u.championApiName));
          if (!code) {
            window.TFT_HUB.helpers.showToast('Bài này chưa có tướng hoặc Mã Team Planner.', 'danger');
            return;
          }
          copyText(code, `Đã copy Mã Team Planner của "${comp.name}"!`, btn);
        });
      });
    };

    bindResultActions(root);

    // Debounced comp search (keeps keyboard focus & Vietnamese IME smooth)
    const refreshCompResults = () => {
      const listEl = document.getElementById('cbCompResultsList');
      const headEl = document.getElementById('cbCompResultsHeading');
      const clearSearchEl = document.getElementById('cbCompSearchClear');
      if (clearSearchEl) clearSearchEl.classList.toggle('hidden', !local.compSearch);
      const qN = normCompSearch(local.compSearch);
      const filtered = ranked.filter((r) => {
        if (local.resultFilter === 'matched' && !(r.matchedTotal > 0)) return false;
        if (local.resultFilter === 'pinned' && r.id !== local.pinnedCompId) return false;
        return matchCompQuery(r, qN, maps);
      });
      if (headEl) headEl.textContent = `📌 Gợi ý xoay bài (${filtered.length}/${ranked.length})`;
      if (listEl) {
        listEl.innerHTML = buildCompResultsListHtml(filtered, totalSelected, focusedEntry, maps);
        bindResultActions(listEl);
      }
    };

    const compSearchEl = document.getElementById('cbCompSearch');
    if (compSearchEl) {
      compSearchEl.addEventListener('input', (e) => {
        local.compSearch = e.target.value;
        clearTimeout(compSearchTimer);
        compSearchTimer = setTimeout(refreshCompResults, 100);
      });
    }
    const compSearchClearEl = document.getElementById('cbCompSearchClear');
    if (compSearchClearEl) {
      compSearchClearEl.addEventListener('click', () => {
        local.compSearch = '';
        if (compSearchEl) {
          compSearchEl.value = '';
          compSearchEl.focus();
        }
        clearTimeout(compSearchTimer);
        refreshCompResults();
      });
    }

    // Open full comp guide in Meta tab
    root.querySelectorAll('[data-cb-open]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        window.TFT_HUB.state.focusedCompId = btn.dataset.cbOpen;
        switchTab('meta');
      });
    });
  }

  function applyLiveSnapshot(snap) {
    hydrateFromLiveSnapshot(snap, { overwriteSelection: true });
    if (window.TFT_HUB.state.activeTab === 'chotbai') {
      const aid = document.activeElement?.id || '';
      if (aid === 'cbItemSearch' || aid === 'cbChampSearch' || aid === 'cbCompSearch') return;
      render();
    }
  }

  window.TFT_HUB.tabs.chotbai = {
    render,
    applyLiveSnapshot,
  };
})();
