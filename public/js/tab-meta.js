(() => {
  const local = {
    filterTag: 'ALL',
    search: '',
    champSearch: '',
    draft: null,
    selectedId: null,
    expandedVariantId: null,
    champDrawerOpen: false,
  };

  function getCompTier(comp) {
    if (!comp) return '';
    const ms = comp.metaStats;
    const direct = String(comp.tier || ms?.tier || '').toUpperCase().replace(/[^SABCX]/g, '');
    if (['S', 'A', 'B', 'C', 'X'].includes(direct)) return direct;
    if (ms && ms.avp != null && Number(ms.count || 0) > 0) {
      return ms.avp <= 4.1 ? 'S' : ms.avp <= 4.35 ? 'A' : ms.avp <= 4.55 ? 'B' : 'C';
    }
    const mCond = String(comp.condition || '').match(/H\u1ea1ng\s*([SABCX])/i);
    if (mCond) return mCond[1].toUpperCase();
    const isAc = comp.source === 'TFTAcademy' || String(comp.id || '').startsWith('meta_academy_');
    if (isAc) {
      if (comp.tag === 'S-Tier') return 'S';
      if (comp.tag === 'Anti-Meta') return 'B';
      return 'A';
    }
    return '';
  }

  function getPrimaryCarryId(comp) {
    if (!comp) return null;
    if (Array.isArray(comp.carries) && comp.carries[0]) return comp.carries[0];
    const boardCarry = (comp.board || []).find((u) => u?.isCarry && u.championApiName);
    if (boardCarry) return boardCarry.championApiName;
    if (comp.metaStats?.unitBuilds?.[0]?.championApiName) return comp.metaStats.unitBuilds[0].championApiName;
    return null;
  }

  function getWinHolders(comp) {
    const board = comp?.board || [];
    const pick = (min) =>
      new Set(board.filter((u) => u?.championApiName && (u.items || []).length >= min).map((u) => u.championApiName));
    let set = pick(2);
    if (set.size < 2) set = pick(1);
    if (set.size < 2) set = new Set(Array.isArray(comp?.carries) ? comp.carries.filter(Boolean) : []);
    return set;
  }

  // Biến thể: chung >=3 tướng cầm đồ, hoặc chung >=2 tướng cầm đồ + đội hình giống >=60%,
  // hoặc đội hình giống >=80% (chỉ khác vài chỗ nhỏ)
  function areVariants(a, b) {
    const ha = getWinHolders(a);
    const hb = getWinHolders(b);
    let sharedHolders = 0;
    for (const id of ha) if (hb.has(id)) sharedHolders++;
    const ba = new Set((a.board || []).map((u) => u?.championApiName).filter(Boolean));
    const bb = new Set((b.board || []).map((u) => u?.championApiName).filter(Boolean));
    const minLen = Math.min(ba.size, bb.size);
    let sharedUnits = 0;
    for (const id of ba) if (bb.has(id)) sharedUnits++;
    const overlap = minLen ? sharedUnits / minLen : 0;
    if (sharedHolders >= 3) return true;
    if (sharedHolders >= 2 && overlap >= 0.6) return true;
    return minLen >= 5 && overlap >= 0.8;
  }

  function getCompVariants(comp, allComps) {
    if (!comp || !Array.isArray(allComps) || allComps.length < 2) return comp ? [comp] : [];
    const matches = allComps.filter((other) => {
      if (!other) return false;
      if (other.id === comp.id) return true;
      return areVariants(comp, other);
    });
    return matches.sort((a, b) => {
      const sA = a.rankScore ?? a.metaStats?.rankScore ?? (a.metaStats?.avp != null ? Math.round((5.1 - a.metaStats.avp) * 65) : 0);
      const sB = b.rankScore ?? b.metaStats?.rankScore ?? (b.metaStats?.avp != null ? Math.round((5.1 - b.metaStats.avp) * 65) : 0);
      if (sB !== sA) return sB - sA;
      const avpA = a.metaStats?.avp ?? 99;
      const avpB = b.metaStats?.avp ?? 99;
      if (avpA !== avpB) return avpA - avpB;
      return (a.name || '').localeCompare(b.name || '', 'vi');
    });
  }

  function cloneComp(c) {
    return JSON.parse(JSON.stringify(c));
  }

  function ensureSelection() {
    const comps = window.TFT_HUB.state.comps || [];
    if (window.TFT_HUB.state.focusedCompId) {
      const target = comps.find((c) => c.id === window.TFT_HUB.state.focusedCompId);
      window.TFT_HUB.state.focusedCompId = null;
      if (target) {
        local.selectedId = target.id;
        local.draft = cloneComp(target);
        return;
      }
    }
    if (local.selectedId) {
      const existing = comps.find((c) => c.id === local.selectedId);
      if (existing) {
        if (!local.draft || local.draft.id !== existing.id) {
          local.draft = cloneComp(existing);
        }
        return;
      }
    }
    if (local.draft && local.draft.id === null) {
      return;
    }
    if (comps.length > 0) {
      local.selectedId = comps[0].id;
      local.draft = cloneComp(comps[0]);
    } else {
      local.selectedId = null;
      local.draft = null;
    }
  }

  function createBlankComp() {
    return {
      id: null,
      name: 'Đội hình mới',
      tag: 'Hot Meta',
      isSample: false,
      condition: '',
      powerCondition: { type: 'both', note: '' },
      rerollTargets: [],
      angleTriggers: { emblems: [], artifacts: [], augments: [], components: [] },
      carries: [],
      earlyMidFrame: '',
      board: [],
      bisItems: [],
      slamItems: [],
      positioningTips: '',
      teamPlannerCode: '',
    };
  }

  function openMultiPicker({ title, candidates, selectedIds, onSave, tipType = 'item' }) {
    const { escapeHtml, normalizeVi, iconUrl, costClass, tipAttrs, openModal, closeModal } = window.TFT_HUB.helpers;
    const picked = new Set(selectedIds || []);
    let q = '';

    const box = openModal(`
      <div class="stack-md">
        <div class="flex-between">
          <h3 style="margin:0;">${escapeHtml(title)}</h3>
          <button id="mpClose" class="btn-sm">Đóng</button>
        </div>
        <input id="mpSearch" type="text" placeholder="Tìm nhanh bằng tiếng Việt..." />
        <div id="mpGrid" class="icon-grid" style="max-height:340px;"></div>
        <div class="flex-between">
          <span id="mpCount" class="muted">Đã chọn ${picked.size}</span>
          <div class="flex-row">
            <button id="mpClear" class="btn-sm btn-danger">Bỏ chọn hết</button>
            <button id="mpDone" class="btn-primary">Xong</button>
          </div>
        </div>
      </div>
    `);

    function renderGrid() {
      const nq = normalizeVi(q);
      const list = nq ? candidates.filter((c) => normalizeVi(c.name).includes(nq)) : candidates;
      const grid = box.querySelector('#mpGrid');
      grid.innerHTML = list
        .slice(0, 120)
        .map(
          (it) => `
          <div class="icon-tile ${it.cost ? costClass(it.cost) : ''} ${picked.has(it.apiName) ? 'selected' : ''}" data-mp-id="${escapeHtml(it.apiName)}" ${tipAttrs(tipType, it.apiName)}>
            <img class="${it.cost ? costClass(it.cost) : ''}" src="${iconUrl(it.iconPath, it.name)}" />
            <span>${escapeHtml(it.name)}</span>
          </div>
        `
        )
        .join('');
      box.querySelector('#mpCount').textContent = `Đã chọn ${picked.size}`;

      grid.querySelectorAll('[data-mp-id]').forEach((el) => {
        el.addEventListener('click', () => {
          const id = el.dataset.mpId;
          if (picked.has(id)) picked.delete(id);
          else picked.add(id);
          renderGrid();
        });
      });
    }

    renderGrid();
    box.querySelector('#mpSearch').addEventListener('input', (e) => {
      q = e.target.value;
      renderGrid();
    });
    box.querySelector('#mpClear').addEventListener('click', () => {
      picked.clear();
      renderGrid();
    });
    box.querySelector('#mpClose').addEventListener('click', closeModal);
    box.querySelector('#mpDone').addEventListener('click', () => {
      onSave(Array.from(picked));
      closeModal();
    });
  }

  function dedupeByName(list) {
    const seen = new Set();
    return list.filter((it) => {
      if (!it || seen.has(it.name)) return false;
      seen.add(it.name);
      return true;
    });
  }

  function openHexCellModal(row, col) {
    const { escapeHtml, iconUrl, tipAttrs, openModal, closeModal, getGameMaps } = window.TFT_HUB.helpers;
    const { champMap, completedMap, artifactMap, emblemMap } = getGameMaps();
    const unit = local.draft.board.find((u) => u.row === row && u.col === col);
    if (!unit) return;
    const champ = champMap.get(unit.championApiName);
    const equipPool = dedupeByName([...completedMap.values(), ...artifactMap.values(), ...emblemMap.values()]);
    const isThreeStar = Boolean(unit.isThreeStar || (local.draft.rerollTargets || []).includes(unit.championApiName));

    const box = openModal(`
      <div class="stack-md">
        <div class="flex-between">
          <div class="flex-row">
            <img src="${iconUrl(champ?.iconPath, champ?.name)}" style="width:42px;height:42px;border-radius:8px;" />
            <div>
              <h3 style="margin:0;">${escapeHtml(champ?.name || unit.championApiName)}</h3>
              <div class="muted">Ô hàng ${row + 1}, cột ${col + 1}</div>
            </div>
          </div>
          <button id="hxClose" class="btn-sm">Đóng</button>
        </div>

        <label class="flex-row" style="cursor:pointer;">
          <input id="hxCarry" type="checkbox" style="width:auto;" ${unit.isCarry ? 'checked' : ''} />
          <strong>Đánh dấu là Chủ lực (Carry ★)</strong>
        </label>

        <label class="flex-row" style="cursor:pointer;">
          <input id="hxThreeStar" type="checkbox" style="width:auto;" ${isThreeStar ? 'checked' : ''} />
          <strong style="color:#fde047;">★★★ Cần roll lên 3 sao (bài Reroll)</strong>
        </label>

        <div>
          <div style="font-weight:700; margin-bottom:6px;">Trang bị gắn trên tướng (tối đa 3 món):</div>
          <div class="flex-row" id="hxItemPills" style="margin-bottom:8px;"></div>
          <input id="hxItemSearch" type="text" placeholder="Tìm món đồ để gắn..." />
          <div id="hxItemGrid" class="icon-grid" style="max-height:220px; margin-top:8px;"></div>
        </div>

        <div class="flex-between">
          <button id="hxRemove" class="btn-danger">Xóa khỏi bàn cờ</button>
          <button id="hxSave" class="btn-primary">Áp dụng</button>
        </div>
      </div>
    `);

    let currentItems = [...(unit.items || [])];

    function refreshItems() {
      const pills = box.querySelector('#hxItemPills');
      pills.innerHTML = currentItems.length
        ? currentItems
            .map((id, i) => {
              const it = completedMap.get(id) || artifactMap.get(id) || emblemMap.get(id);
              return `<button class="btn-sm" data-rm-idx="${i}" ${it ? tipAttrs('item', it.apiName) : ''} style="display:inline-flex;align-items:center;gap:4px;">
                <img src="${iconUrl(it?.iconPath, it?.name)}" style="width:16px;height:16px;" />
                <span>${escapeHtml(it?.name || id)} ×</span>
              </button>`;
            })
            .join('')
        : `<span class="muted">Chưa gắn đồ</span>`;

      pills.querySelectorAll('[data-rm-idx]').forEach((b) => {
        b.addEventListener('click', () => {
          currentItems.splice(Number(b.dataset.rmIdx), 1);
          refreshItems();
        });
      });
    }

    function renderEquipGrid(query = '') {
      const { normalizeVi } = window.TFT_HUB.helpers;
      const nq = normalizeVi(query);
      const list = nq ? equipPool.filter((i) => normalizeVi(i.name).includes(nq)) : equipPool;
      const grid = box.querySelector('#hxItemGrid');
      grid.innerHTML = list
        .slice(0, 60)
        .map(
          (it) => `
          <div class="icon-tile" data-add-item="${escapeHtml(it.apiName)}" ${tipAttrs('item', it.apiName)}>
            <img src="${iconUrl(it.iconPath, it.name)}" />
            <span>${escapeHtml(it.name)}</span>
          </div>
        `
        )
        .join('');
      grid.querySelectorAll('[data-add-item]').forEach((el) => {
        el.addEventListener('click', () => {
          if (currentItems.length >= 3) {
            window.TFT_HUB.helpers.showToast('Mỗi tướng tối đa 3 món đồ.', 'danger');
            return;
          }
          currentItems.push(el.dataset.addItem);
          refreshItems();
        });
      });
    }

    refreshItems();
    renderEquipGrid();
    box.querySelector('#hxItemSearch').addEventListener('input', (e) => renderEquipGrid(e.target.value));
    box.querySelector('#hxClose').addEventListener('click', closeModal);
    box.querySelector('#hxRemove').addEventListener('click', () => {
      local.draft.board = local.draft.board.filter((u) => !(u.row === row && u.col === col));
      closeModal();
      render();
    });
    box.querySelector('#hxSave').addEventListener('click', () => {
      const want3 = box.querySelector('#hxThreeStar').checked;
      unit.isCarry = box.querySelector('#hxCarry').checked;
      unit.isThreeStar = want3;
      unit.items = currentItems;

      const curTargets = Array.isArray(local.draft.rerollTargets) ? [...local.draft.rerollTargets] : [];
      if (want3) {
        if (!curTargets.includes(unit.championApiName)) curTargets.push(unit.championApiName);
        local.draft.rerollTargets = curTargets;
      } else {
        local.draft.rerollTargets = curTargets.filter((id) => id !== unit.championApiName);
        for (const u of local.draft.board || []) {
          if (u.championApiName === unit.championApiName) u.isThreeStar = false;
        }
      }

      closeModal();
      render();
    });
  }

  function render() {
    const root = document.getElementById('tab-meta');
    if (!root) return;
    ensureSelection();

    const { comps, gameData } = window.TFT_HUB.state;
    const {
      escapeHtml,
      normalizeVi,
      iconUrl,
      costClass,
      tipAttrs,
      getGameMaps,
      copyText,
      showToast,
      apiJson,
      encodeTeamPlannerCode,
      decodeTeamPlannerCode,
      buildSmartBoardFromChampions,
      getPowerConditionMeta,
      getCompRerollTargets,
    } = window.TFT_HUB.helpers;
    const { champMap, allItemsMap, emblemMap, artifactMap, augMap, compMap } = getGameMaps();

    const hasSamples = comps.some((c) => c.isSample);
    const nq = normalizeVi(local.search);
    const listComps = comps.filter((c) => {
      if (local.filterTag !== 'ALL' && c.tag !== local.filterTag && !(local.filterTag === 'Hot Meta' && (c.tag === 'S-Tier' || c.tag === 'Meta'))) return false;
      if (
        nq &&
        !normalizeVi(c.name).includes(nq) &&
        !normalizeVi(c.condition).includes(nq) &&
        !normalizeVi(c.powerCondition?.note || '').includes(nq)
      ) {
        return false;
      }
      return true;
    });

    const d = local.draft;
    const dRerollIds = d ? getCompRerollTargets(d) : [];
    const dRerollSet = new Set(dRerollIds);
    const dPowerType = d?.powerCondition?.type || 'both';
    const dPowerMeta = getPowerConditionMeta(dPowerType);
    const champs = gameData?.champions || [];
    const cq = normalizeVi(local.champSearch);
    const filteredChamps = cq
      ? champs.filter((c) => normalizeVi(c.name).includes(cq) || c.traits.some((t) => normalizeVi(t).includes(cq)))
      : champs;

    const renderItemChipList = (ids, map, tipType = 'item') => {
      if (!ids || !ids.length) return `<span class="muted">Chưa chọn</span>`;
      return ids
        .map((id) => map.get(id))
        .filter(Boolean)
        .map(
          (it) => `
          <span ${tipAttrs(tipType, it.apiName)} style="display:inline-flex;align-items:center;gap:5px;background:var(--bg-root);border:1px solid var(--border-subtle);padding:3px 8px;border-radius:7px;font-size:12px;">
            <img class="${it.cost ? costClass(it.cost) : ''}" src="${iconUrl(it.iconPath, it.name)}" style="width:20px;height:20px;border-radius:4px;${it.cost ? 'border:2px solid transparent;' : ''}" />
            ${escapeHtml(it.name)}
          </span>
        `
        )
        .join('');
    };

    const boardHtml = d
      ? [0, 1, 2, 3]
          .map(
            (r) => `
          <div class="hex-row ${r % 2 === 1 ? 'odd' : ''}">
            ${[0, 1, 2, 3, 4, 5, 6]
              .map((c) => {
                const unit = (d.board || []).find((u) => u.row === r && u.col === c);
                const champ = unit ? champMap.get(unit.championApiName) : null;
                if (!unit || !champ) {
                  return `<div class="hex-cell" data-hex-row="${r}" data-hex-col="${c}" title="Kéo tướng vào đây"><div class="hex-border"></div><div class="hex-fill"></div></div>`;
                }
                const itemsHtml = (unit.items || [])
                  .map((id) => allItemsMap.get(id))
                  .filter(Boolean)
                  .slice(0, 3)
                  .map((it) => `<img ${tipAttrs('item', it.apiName)} src="${iconUrl(it.iconPath, it.name)}" />`)
                  .join('');
                const is3Star = Boolean(unit.isThreeStar || dRerollSet.has(unit.championApiName));
                return `
                  <div class="hex-cell occupied ${costClass(champ.cost)} ${is3Star ? 'is-3star' : ''}" draggable="true" data-hex-row="${r}" data-hex-col="${c}" data-hex-champ="${escapeHtml(champ.apiName)}" ${tipAttrs('champion', champ.apiName)}>
                    <div class="hex-border"></div>
                    <div class="hex-fill">
                      <img class="unit-img" src="${iconUrl(champ.iconPath, champ.name)}" />
                      <div class="hex-scrim"></div>
                    </div>
                    ${is3Star ? `<span class="hex-3star-badge" title="Tướng cần roll lên 3 sao">★★★</span>` : ''}
                    ${unit.isCarry ? `<span class="hex-carry-star">★</span>` : ''}
                    <div class="hex-unit-name">${escapeHtml(champ.name)}</div>
                    ${itemsHtml ? `<div class="hex-items-strip">${itemsHtml}</div>` : ''}
                  </div>
                `;
              })
              .join('')}
          </div>
        `
          )
          .join('')
      : '';

    const renderCompPreview = (comp) => {
      const rerollSet = new Set(getCompRerollTargets(comp));
      const carrySet = new Set(comp.carries || []);

      // 1. Form tướng (từ bàn cờ, fallback sang carries nếu bàn cờ trống)
      const boardEntries = [];
      const seenBoard = new Set();
      for (const u of comp.board || []) {
        if (!u || !u.championApiName || seenBoard.has(u.championApiName)) continue;
        const ch = champMap.get(u.championApiName);
        if (!ch) continue;
        seenBoard.add(u.championApiName);
        boardEntries.push({
          champ: ch,
          isCarry: Boolean(u.isCarry || carrySet.has(u.championApiName)),
          isThreeStar: Boolean(u.isThreeStar || rerollSet.has(u.championApiName)),
        });
      }
      if (!boardEntries.length && comp.carries?.length) {
        for (const id of comp.carries) {
          if (seenBoard.has(id)) continue;
          const ch = champMap.get(id);
          if (!ch) continue;
          seenBoard.add(id);
          boardEntries.push({
            champ: ch,
            isCarry: true,
            isThreeStar: rerollSet.has(id),
          });
        }
      }
      boardEntries.sort((a, b) => {
        if ((a.champ.cost || 0) !== (b.champ.cost || 0)) return (a.champ.cost || 0) - (b.champ.cost || 0);
        if (a.isCarry !== b.isCarry) return a.isCarry ? -1 : 1;
        return (a.champ.name || '').localeCompare(b.champ.name || '', 'vi');
      });

      const boardPreviewHtml = boardEntries.length
        ? `<div class="meta-preview-board">
            ${boardEntries
              .map(
                ({ champ: ch, isCarry, isThreeStar }) => `
              <div class="meta-preview-unit ${isThreeStar ? 'is-3star' : ''} ${isCarry ? 'is-carry' : ''}" ${tipAttrs('champion', ch.apiName)}>
                <img class="meta-preview-avatar ${costClass(ch.cost)}" src="${iconUrl(ch.iconPath, ch.name)}" loading="lazy" />
                ${isThreeStar ? `<span class="meta-preview-3star" title="Cần roll 3 sao">★★★</span>` : ''}
                ${isCarry ? `<span class="meta-preview-carry" title="Tướng chính">★</span>` : ''}
              </div>
            `
              )
              .join('')}
          </div>`
        : '';

      // 2. Đồ chuẩn cho các tướng chính (ưu tiên đồ thực tế trên bàn cờ + thứ tự unitBuilds)
      const boardItemsMap = new Map();
      const boardUnitsWithItems = [];
      for (const u of comp.board || []) {
        if (u?.championApiName && Array.isArray(u.items) && u.items.length) {
          if (!boardItemsMap.has(u.championApiName)) {
            boardItemsMap.set(u.championApiName, u.items);
            boardUnitsWithItems.push(u);
          }
        }
      }

      const mainBuilds = [];
      const seenBuild = new Set();
      const pushBuild = (champId, rawItems) => {
        if (!champId || seenBuild.has(champId)) return;
        const ch = champMap.get(champId);
        if (!ch) return;
        const resolvedItems = (rawItems || [])
          .map((id) => allItemsMap.get(id))
          .filter(Boolean)
          .slice(0, 3);
        if (!resolvedItems.length) return;
        seenBuild.add(champId);
        mainBuilds.push({ champ: ch, items: resolvedItems });
      };

      for (const ub of comp.metaStats?.unitBuilds || []) {
        const items = boardItemsMap.get(ub.championApiName) || ub.items;
        pushBuild(ub.championApiName, items);
      }

      boardUnitsWithItems
        .sort((a, b) => {
          const aPri = (a.isCarry ? 2 : 0) + (carrySet.has(a.championApiName) ? 1 : 0);
          const bPri = (b.isCarry ? 2 : 0) + (carrySet.has(b.championApiName) ? 1 : 0);
          if (aPri !== bPri) return bPri - aPri;
          const aCost = champMap.get(a.championApiName)?.cost || 0;
          const bCost = champMap.get(b.championApiName)?.cost || 0;
          return bCost - aCost;
        })
        .forEach((u) => pushBuild(u.championApiName, u.items));

      if (!mainBuilds.length && comp.carries?.length && comp.bisItems?.length) {
        pushBuild(comp.carries[0], comp.bisItems);
      }

      const buildsPreviewHtml = mainBuilds.length
        ? `<div class="meta-preview-builds">
            ${mainBuilds
              .slice(0, 4)
              .map(
                ({ champ: ch, items }) => `
              <div class="meta-preview-build-chip">
                <img class="meta-preview-build-champ ${costClass(ch.cost)}" ${tipAttrs('champion', ch.apiName)} src="${iconUrl(ch.iconPath, ch.name)}" loading="lazy" />
                <div class="meta-preview-build-items">
                  ${items
                    .map(
                      (it) => `<img class="meta-preview-build-item" ${tipAttrs('item', it.apiName)} src="${iconUrl(it.iconPath, it.name)}" loading="lazy" />`
                    )
                    .join('')}
                </div>
              </div>
            `
              )
              .join('')}
          </div>`
        : '';

      return boardPreviewHtml + buildsPreviewHtml;
    };

    root.innerHTML = `
      <div class="grid-sidebar meta-grid-sidebar">
        <div class="card stack-md">
          <div class="card-title">
            <span>📋 Kho Giáo Án (${comps.length})</span>
            <button id="metaNewComp" class="btn-sm btn-primary">+ Thêm bài mới</button>
          </div>

          <div class="pill-row">
            <button class="pill-btn ${local.filterTag === 'ALL' ? 'active' : ''}" data-meta-filter="ALL">Tất cả</button>
            <button class="pill-btn ${local.filterTag === 'Hot Meta' ? 'active' : ''}" data-meta-filter="Hot Meta">Hot Meta</button>
            <button class="pill-btn ${local.filterTag === 'Anti-Meta' ? 'active' : ''}" data-meta-filter="Anti-Meta">Anti-Meta</button>
          </div>

          <div class="search-bar-row">
            <input id="metaSearchInput" type="text" placeholder="Tìm tên bài..." value="${escapeHtml(local.search)}" />
            <button id="metaQuickReset" type="button" class="btn-sm btn-danger btn-quick-clear" title="Xóa tìm kiếm và bộ lọc">✕ Xóa lọc</button>
          </div>

          <div class="flex-row">
            <button id="metaSyncLive" class="btn-sm btn-cyan" style="flex:1;">🔄 Cập nhật Meta mới nhất</button>
            ${
              hasSamples
                ? `<button id="metaDeleteSamples" class="btn-sm btn-danger">🗑️ Xóa mẫu</button>`
                : ''
            }
          </div>

          <div class="stack-sm meta-comp-list">
            ${
              listComps.length
                ? listComps
                    .map((c) => {
                      const active = d && d.id === c.id;
                      const badge =
                        c.tag === 'Anti-Meta'
                          ? `<span class="badge-anti">Anti-Meta</span>`
                          : `<span class="badge-hot">Hot Meta</span>`;
                      const ms = c.metaStats;
                      const hasRealStats = !!(ms && ms.avp != null && Number(ms.count || 0) > 0);
                      const cTier = getCompTier(c);
                      const tierClr = cTier === 'S' ? '#fde047' : cTier === 'A' ? '#6ee7b7' : cTier === 'B' ? '#67e8f9' : cTier === 'X' ? '#c084fc' : '#cbd5e1';
                      const tierSuffix = cTier === 'X' ? 'Đặc thù' : 'Pro';
                      const avpClr = hasRealStats ? (ms.avp <= 4.0 ? '#6ee7b7' : ms.avp <= 4.35 ? '#fde047' : '#fda4af') : tierClr;
                      const cPcMeta = c.powerCondition?.type ? getPowerConditionMeta(c.powerCondition.type) : null;
                      const cVariants = getCompVariants(c, comps);
                      const hasVariants = cVariants.length > 1;
                      const isExpanded = hasVariants && local.expandedVariantId === c.id;
                      return `
                        <div class="card meta-comp-card ${active ? 'active' : ''}" data-meta-select="${escapeHtml(c.id)}">
                          <div class="flex-between" style="gap:6px;">
                            <strong style="font-size:13.5px;">${escapeHtml(c.name)}</strong>
                            ${hasRealStats ? `<span style="display:inline-flex;gap:4px;flex-shrink:0;"><span class="badge-sample" style="color:${tierClr};font-weight:800;">Tier ${escapeHtml(cTier)}</span><span class="badge-sample" style="color:${avpClr};">AVP ${ms.avp}</span></span>` : cTier ? `<span class="badge-sample" style="color:${tierClr};font-weight:800;flex-shrink:0;">Tier ${escapeHtml(cTier)} • ${tierSuffix}</span>` : c.isSample ? `<span class="badge-sample">Mẫu</span>` : ''}
                          </div>
                          <div class="flex-row" style="margin-top:5px;">
                            ${badge}
                            ${cPcMeta ? `<span class="power-badge ${cPcMeta.className}" style="font-size:10px;padding:1px 7px;">${cPcMeta.shortLabel}</span>` : ''}
                            ${hasRealStats ? `<span class="muted">Top4 ${ms.top4}% • ${escapeHtml(ms.levelling || '')}${c.academyTier ? ` • Pro ${escapeHtml(c.academyTier)}` : ''}</span>` : ms ? `<span class="muted">TFT Academy • ${escapeHtml(ms.levelling || `${(c.board || []).length} tướng`)}</span>` : `<span class="muted">${(c.board || []).length} tướng</span>`}
                          </div>
                          ${renderCompPreview(c)}
                          ${
                            hasVariants
                              ? `<div class="meta-card-variant-row">
                                  <button type="button" class="meta-variant-toggle ${isExpanded ? 'open' : ''}" data-variant-toggle="${escapeHtml(c.id)}">
                                    🔀 ${isExpanded ? 'Ẩn biến thể' : `Xem biến thể (${cVariants.length})`}
                                  </button>
                                </div>
                                ${
                                  isExpanded
                                    ? `<div class="meta-variants-drawer">
                                        ${cVariants
                                          .map((v) => {
                                            const vActive = d && d.id === v.id;
                                            const vMs = v.metaStats;
                                            const vReal = !!(vMs && vMs.avp != null && Number(vMs.count || 0) > 0);
                                            const vTier = getCompTier(v);
                                            const vAvpClr = vReal ? (vMs.avp <= 4.0 ? '#6ee7b7' : vMs.avp <= 4.35 ? '#fde047' : '#fda4af') : (vTier === 'X' ? '#c084fc' : '#fde047');
                                            return `
                                              <button type="button" class="meta-variant-item ${vActive ? 'active' : ''}" data-variant-pick="${escapeHtml(v.id)}">
                                                <span class="meta-variant-item-name">${vActive ? '● ' : ''}${escapeHtml(v.name)}</span>
                                                ${vReal ? `<span class="meta-variant-item-avp" style="color:${vAvpClr};">Tier ${escapeHtml(vTier)} • AVP ${vMs.avp}</span>` : vTier ? `<span class="meta-variant-item-avp" style="color:${vAvpClr};">Tier ${escapeHtml(vTier)}</span>` : ''}
                                              </button>
                                            `;
                                          })
                                          .join('')}
                                      </div>`
                                    : ''
                                }`
                              : ''
                          }
                        </div>
                      `;
                    })
                    .join('')
                : `<div class="muted" style="padding:16px;text-align:center;">Chưa có bài nào. Bấm "+ Thêm bài mới" để tạo giáo án của bạn.</div>`
            }
          </div>
        </div>

        <div class="card stack-md meta-detail-panel">
          ${
            d
              ? (() => {
                  const activeVariants = getCompVariants(d, comps);
                  const drawerOpen = Boolean(local.champDrawerOpen || d.id === null || (local.champSearch || '').trim());
                  return `
            <div class="meta-editor-header">
              <div class="meta-title-group">
                <input id="edName" type="text" value="${escapeHtml(d.name)}" style="font-size:15.5px; font-weight:800;" />
                <select id="edTag" style="width:128px;flex-shrink:0;">
                  <option value="Hot Meta" ${d.tag === 'Hot Meta' ? 'selected' : ''}>Hot Meta</option>
                  <option value="Anti-Meta" ${d.tag === 'Anti-Meta' ? 'selected' : ''}>Anti-Meta</option>
                </select>
              </div>
              <div class="flex-row">
                <button id="edCopyCode" class="btn-cyan">📋 Copy Mã Team Planner</button>
                <button id="edSave" class="btn-primary">💾 Lưu giáo án</button>
                ${d.id ? `<button id="edDelete" class="btn-danger">Xóa</button>` : ''}
              </div>
            </div>

            ${
              activeVariants.length > 1
                ? `<div class="meta-variant-bar">
                    <span class="meta-variant-bar-label">🔀 Biến thể cùng bài (${activeVariants.length}):</span>
                    <div class="meta-variant-pills">
                      ${activeVariants
                        .map((v) => {
                          const vActive = d.id === v.id;
                          const vMs = v.metaStats;
                          return `
                            <button type="button" class="meta-variant-pill ${vActive ? 'active' : ''}" data-variant-pick="${escapeHtml(v.id)}">
                              <span>${escapeHtml(v.name)}</span>
                              ${vMs && vMs.avp != null && Number(vMs.count || 0) > 0 ? `<span class="meta-variant-pill-avp">AVP ${vMs.avp}</span>` : getCompTier(v) ? `<span class="meta-variant-pill-avp">Tier ${escapeHtml(getCompTier(v))}</span>` : ''}
                            </button>
                          `;
                        })
                        .join('')}
                    </div>
                  </div>`
                : ''
            }

            ${
              dRerollIds.length
                ? `<div class="reroll-strip" style="margin-bottom:0;">
                    <div class="reroll-strip-left">
                      <strong style="font-size:12.5px; color:#fde047;">🎲 Tướng cần roll 3★:</strong>
                      ${dRerollIds
                        .map((id) => champMap.get(id))
                        .filter(Boolean)
                        .map(
                          (c) => `
                        <span class="reroll-unit-chip" ${tipAttrs('champion', c.apiName)}>
                          <img class="${costClass(c.cost)}" src="${iconUrl(c.iconPath, c.name)}" />
                          <span class="reroll-unit-stars">★★★</span>
                          <span class="reroll-unit-name">${escapeHtml(c.name)}</span>
                        </span>
                      `
                        )
                        .join('')}
                    </div>
                    <button id="pickRerollTargets" class="btn-sm">✏️ Sửa tướng 3★</button>
                  </div>`
                : ''
            }

            <!-- TRUNG TÂM: Bàn cờ 4x7 phóng lớn -->
            <div class="meta-board-hero stack-sm">
              <div class="flex-between" style="flex-wrap:wrap;gap:6px;">
                <div class="flex-row" style="gap:8px;">
                  <strong style="color:#fde047;font-size:14.5px;">♟️ Bàn cờ Form hoàn chỉnh (4×7)</strong>
                  ${
                    d.metaStats && d.metaStats.avp != null && Number(d.metaStats.count || 0) > 0
                      ? `<span class="badge-sample" style="color:#6ee7b7;">${getCompTier(d) ? `Tier ${escapeHtml(getCompTier(d))} • ` : ''}AVP ${d.metaStats.avp} • Top4 ${d.metaStats.top4}% • Win ${d.metaStats.winrate}%${d.academyTier ? ` • Pro ${escapeHtml(d.academyTier)}` : ''}</span>`
                      : d.metaStats
                      ? `<span class="badge-sample" style="color:${(getCompTier(d)) === 'X' ? '#c084fc' : '#fde047'};">Tier ${escapeHtml(getCompTier(d) || 'A')} • TFT Academy (${escapeHtml(d.metaStats.levelling || 'Pro')})</span>`
                      : ''
                  }
                </div>
                <div class="flex-row" style="gap:6px;">
                  ${dRerollIds.length === 0 ? `<button id="pickRerollTargets" class="btn-sm">🎲 + Tướng 3★</button>` : ''}
                  <button id="edClearBoard" class="btn-sm btn-danger">Dọn bàn cờ</button>
                </div>
              </div>
              <div class="hex-board meta-hex-board-lg">${boardHtml}</div>
              <div class="flex-between" style="flex-wrap:wrap;gap:6px;">
                <span class="muted" style="font-size:11.5px;">Bấm trực tiếp vào tướng trên bàn cờ để gắn đồ, đánh dấu Carry ★ hoặc 3★</span>
              </div>

              <details id="metaChampDrawer" class="meta-champ-drawer" ${drawerOpen ? 'open' : ''}>
                <summary class="meta-champ-drawer-summary">➕ Mở kho tướng để kéo thả sửa bàn cờ</summary>
                <div class="stack-sm" style="margin-top:8px;">
                  <div class="flex-between" style="flex-wrap:wrap;gap:8px;">
                    <div class="search-bar-row" style="max-width:380px;flex:1 1 220px;">
                      <input id="edChampSearch" type="text" placeholder="Tìm nhanh tướng để kéo lên bàn cờ (tên hoặc tộc/hệ)..." value="${escapeHtml(local.champSearch)}" />
                      <button id="edChampSearchClear" type="button" class="btn-sm btn-danger btn-quick-clear" title="Xóa tìm kiếm tướng">✕ Xóa</button>
                    </div>
                    <span class="muted" style="font-size:11.5px;">Kéo tướng từ đây thả vào ô cờ phía trên</span>
                  </div>
                  <div class="icon-grid" style="max-height:160px;">
                    ${filteredChamps
                      .map(
                        (c) => `
                      <div class="icon-tile ${costClass(c.cost)}" draggable="true" data-drag-champ="${escapeHtml(c.apiName)}" ${tipAttrs('champion', c.apiName)}>
                        <img class="${costClass(c.cost)}" src="${iconUrl(c.iconPath, c.name)}" loading="lazy" />
                        <span>${escapeHtml(c.name)} (${c.cost}v)</span>
                      </div>
                    `
                      )
                      .join('')}
                  </div>
                </div>
              </details>
            </div>

            ${
              d.metaStats?.unitBuilds?.length
                ? `<div class="card" style="background:var(--bg-elevated); padding:9px 11px;">
                    <div class="flex-between" style="margin-bottom:7px;">
                      <strong style="font-size:12.5px; color:#67e8f9;">🎯 Đồ chuẩn từng tướng ${d.metaStats.count ? `(${Number(d.metaStats.count).toLocaleString('vi-VN')} trận)` : ''}</strong>
                    </div>
                    <div class="flex-row" style="gap:10px;">
                      ${d.metaStats.unitBuilds
                        .map((ub) => {
                          const ch = champMap.get(ub.championApiName);
                          if (!ch) return '';
                          const itImgs = (ub.items || [])
                            .map((id) => allItemsMap.get(id))
                            .filter(Boolean)
                            .map((it) => `<img class="item-icon-sm" ${tipAttrs('item', it.apiName)} src="${iconUrl(it.iconPath, it.name)}" />`)
                            .join('');
                          return `
                            <div style="display:flex;align-items:center;gap:7px;background:var(--bg-root);padding:5px 9px;border-radius:9px;border:1px solid var(--border-subtle);">
                              <img class="champ-avatar ${costClass(ch.cost)}" ${tipAttrs('champion', ch.apiName)} style="width:34px;height:34px;" src="${iconUrl(ch.iconPath, ch.name)}" />
                              <div>
                                <div style="font-size:12px;font-weight:700;">${escapeHtml(ch.name)}</div>
                                <div class="flex-row" style="gap:3px;margin-top:2px;">${itImgs}</div>
                              </div>
                            </div>
                          `;
                        })
                        .join('')}
                    </div>
                  </div>`
                : ''
            }

            ${
              d.earlyBoards?.length
                ? `<div class="card" style="background:var(--bg-elevated); padding:9px 11px;">
                    <div class="flex-between" style="margin-bottom:7px;">
                      <strong style="font-size:12.5px; color:#6ee7b7;">🛡️ Form Giữ Máu Đầu Game (Cấp 4 → 5 → 6)</strong>
                      <span class="muted" style="font-size:11.5px;">Ưu tiên form thắng round cao</span>
                    </div>
                    <div class="early-boards-grid">
                      ${d.earlyBoards
                        .map((eb) => {
                          const unitPills = (eb.units || [])
                            .map((id) => champMap.get(id))
                            .filter(Boolean)
                            .map(
                              (ch) => `
                              <div class="early-unit-pill" ${tipAttrs('champion', ch.apiName)}>
                                <img class="${costClass(ch.cost)}" src="${iconUrl(ch.iconPath, ch.name)}" />
                                <span>${escapeHtml(ch.name)}</span>
                              </div>
                            `
                            )
                            .join('');
                          const traitPills = (eb.activeTraits || [])
                            .slice(0, 4)
                            .map(
                              (tr) => `
                              <span class="trait-badge trait-tier-${tr.tier}" style="font-size:10.5px;padding:2px 6px;" ${tipAttrs('trait', tr.name)}>
                                <img src="${iconUrl(tr.iconPath, tr.name)}" style="width:13px;height:13px;" />
                                <span>${escapeHtml(tr.name)} ${tr.count}/${tr.minUnits}</span>
                              </span>
                            `
                            )
                            .join('');
                          return `
                            <div class="early-board-card">
                              <div class="flex-between">
                                <strong style="color:#f7d774;font-size:12.5px;">Cấp ${eb.level}</strong>
                                <span class="badge-sample" style="color:#6ee7b7;border-color:rgba(16,185,129,0.4);">Thắng: ${eb.winRate}%</span>
                              </div>
                              <div class="flex-row" style="gap:6px;">${unitPills}</div>
                              ${traitPills ? `<div class="flex-row" style="gap:4px;">${traitPills}</div>` : ''}
                            </div>
                          `;
                        })
                        .join('')}
                    </div>
                  </div>`
                : ''
            }

            <!-- Khối ghi chú thu gọn, cân đối dưới bàn cờ -->
            <div class="meta-notes-grid">
              <div class="meta-note-box">
                <label class="meta-note-label">📌 Điều kiện chốt bài</label>
                <textarea id="edCondition" class="meta-note-textarea" rows="2" placeholder="Ví dụ: Có Ấn hoặc ra sớm Cuồng Đao...">${escapeHtml(d.condition)}</textarea>
              </div>
              <div class="meta-note-box">
                <label class="meta-note-label">🛡️ Khung giữ máu đầu / giữa game</label>
                <textarea id="edEarlyMid" class="meta-note-textarea" rows="2" placeholder="Ví dụ: Dùng khung 2 sao giá rẻ giữ máu đến 4-2...">${escapeHtml(d.earlyMidFrame)}</textarea>
              </div>
              <div class="meta-note-box">
                <label class="meta-note-label">🎯 Tips xếp bài khắc chế</label>
                <textarea id="edTips" class="meta-note-textarea" rows="2" placeholder="Mẹo né Sát Thủ, né khống chế...">${escapeHtml(d.positioningTips)}</textarea>
              </div>
            </div>

            <div class="card meta-power-compact">
              <div class="flex-between" style="flex-wrap:wrap;gap:6px;">
                <div class="flex-row" style="gap:6px;">
                  <strong style="font-size:12.5px;">⚡ Điều kiện sức mạnh</strong>
                  <span class="power-badge ${dPowerMeta.className}" style="font-size:10.5px;">${dPowerMeta.label}</span>
                </div>
                <select id="edPowerType" style="width:auto; min-width:175px; padding:4px 8px; font-size:12px;">
                  <option value="units" ${dPowerType === 'units' ? 'selected' : ''}>👑 Mạnh ở Tướng</option>
                  <option value="items" ${dPowerType === 'items' ? 'selected' : ''}>⚔️ Đồ phải chuẩn</option>
                  <option value="both" ${dPowerType === 'both' ? 'selected' : ''}>⚖️ Cần cả Tướng &amp; Đồ</option>
                  <option value="emblem" ${dPowerType === 'emblem' ? 'selected' : ''}>🛡️ Phụ thuộc Ấn / Lõi</option>
                </select>
              </div>
              <textarea id="edPowerNote" class="meta-note-textarea" rows="1" placeholder="Ghi chú ngắn gọn sức mạnh nằm ở tướng hay đồ chuẩn...">${escapeHtml(d.powerCondition?.note || '')}</textarea>
            </div>

            <!-- Tướng chính, BIS, Slam sớm & Yếu tố chốt bài -->
            <div class="grid-2">
              <div class="card" style="background:var(--bg-elevated); padding:10px 12px;">
                <div class="flex-between" style="margin-bottom:6px;">
                  <strong style="font-size:12.5px;">⭐ Tướng chính (Carry / Tank)</strong>
                  <button id="pickCarries" class="btn-sm">Chọn tướng</button>
                </div>
                <div class="flex-row">${renderItemChipList(d.carries, champMap, 'champion')}</div>

                <div class="flex-between" style="margin:10px 0 6px;">
                  <strong style="font-size:12.5px;">🔥 Đồ chuẩn (BIS)</strong>
                  <button id="pickBis" class="btn-sm">Chọn đồ</button>
                </div>
                <div class="flex-row">${renderItemChipList(d.bisItems, allItemsMap, 'item')}</div>

                <div class="flex-between" style="margin:10px 0 6px;">
                  <strong style="font-size:12.5px;">🛡️ Đồ lắp tạm giữ máu (Slam sớm)</strong>
                  <button id="pickSlam" class="btn-sm">Chọn đồ</button>
                </div>
                <div class="flex-row">${renderItemChipList(d.slamItems, allItemsMap, 'item')}</div>
              </div>

              <div class="card" style="background:var(--bg-elevated); padding:10px 12px;">
                <div style="font-weight:700; font-size:12.5px; margin-bottom:6px;">🎯 Yếu tố chốt bài (tự hiện ở Tab Chốt Bài)</div>
                <div class="stack-sm">
                  <div class="flex-between">
                    <span class="muted">Ấn:</span>
                    <button id="pickTrigEmblems" class="btn-sm">Chọn Ấn (${(d.angleTriggers?.emblems || []).length})</button>
                  </div>
                  <div class="flex-row">${renderItemChipList(d.angleTriggers?.emblems, emblemMap, 'item')}</div>

                  <div class="flex-between">
                    <span class="muted">Tạo tác:</span>
                    <button id="pickTrigArtifacts" class="btn-sm">Chọn Tạo tác (${(d.angleTriggers?.artifacts || []).length})</button>
                  </div>
                  <div class="flex-row">${renderItemChipList(d.angleTriggers?.artifacts, artifactMap, 'item')}</div>

                  <div class="flex-between">
                    <span class="muted">Lõi nâng cấp:</span>
                    <button id="pickTrigAugments" class="btn-sm">Chọn Lõi (${(d.angleTriggers?.augments || []).length})</button>
                  </div>
                  <div class="flex-row">${renderItemChipList(d.angleTriggers?.augments, augMap, 'augment')}</div>

                  <div class="flex-between">
                    <span class="muted">Mảnh trang bị ưu tiên:</span>
                    <button id="pickTrigComponents" class="btn-sm">Chọn Mảnh (${(d.angleTriggers?.components || []).length})</button>
                  </div>
                  <div class="flex-row">${renderItemChipList(d.angleTriggers?.components, compMap, 'item')}</div>
                </div>
              </div>
            </div>

            <div class="card meta-power-compact">
              <div class="flex-between" style="flex-wrap:wrap;gap:6px;">
                <label class="meta-note-label" style="margin:0;">📋 Mã Team Planner (dán vào để nạp lên bàn cờ, hoặc copy sang game)</label>
                <div class="flex-row" style="gap:6px;">
                  <button id="edImportCode" class="btn-sm btn-primary" title="Giải mã và tự xếp các tướng lên bàn cờ">📥 Nạp tướng từ mã</button>
                  <button id="edGenCode" class="btn-sm" title="Tạo mã Team Planner mới từ bàn cờ hiện tại">⚡ Tạo mã từ bàn cờ</button>
                </div>
              </div>
              <div class="flex-row">
                <input id="edCode" type="text" value="${escapeHtml(d.teamPlannerCode)}" placeholder="Dán mã Team Planner từ game vào đây (VD: 023e9...TFTSet19)..." style="flex:1;min-width:190px;font-size:12px;padding:6px 9px;" />
                <button id="edCopyCodeInline" class="btn-sm btn-cyan">📋 Copy</button>
              </div>
            </div>
          `;
                })()
              : `<div class="muted" style="padding:36px;text-align:center;">Chọn một đội hình bên trái hoặc bấm <strong>"+ Thêm bài mới"</strong> để bắt đầu.</div>`
          }
        </div>
      </div>
    `;

    // Left sidebar events
    document.getElementById('metaNewComp').addEventListener('click', () => {
      local.selectedId = null;
      local.draft = createBlankComp();
      render();
    });

    root.querySelectorAll('[data-meta-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.filterTag = btn.dataset.metaFilter;
        render();
      });
    });

    const ms = document.getElementById('metaSearchInput');
    const applyMetaSearch = (el) => {
      local.search = el.value;
      const pos = el.selectionStart;
      render();
      const next = document.getElementById('metaSearchInput');
      if (next) {
        next.focus();
        if (typeof pos === 'number') next.setSelectionRange(pos, pos);
      }
    };
    ms.addEventListener('input', (e) => {
      if (e.isComposing) return;
      applyMetaSearch(e.target);
    });
    ms.addEventListener('compositionend', (e) => applyMetaSearch(e.target));
    const metaQuickReset = document.getElementById('metaQuickReset');
    if (metaQuickReset) {
      metaQuickReset.addEventListener('click', () => {
        local.search = '';
        local.filterTag = 'ALL';
        render();
      });
    }

    const syncLiveBtn = document.getElementById('metaSyncLive');
    if (syncLiveBtn) {
      syncLiveBtn.addEventListener('click', async () => {
        syncLiveBtn.disabled = true;
        syncLiveBtn.textContent = '⏳ Đang tải Meta...';
        try {
          const res = await apiJson('/api/comps/sync-meta', { method: 'POST', body: '{}' });
          window.TFT_HUB.state.comps = res.comps;
          window.TFT_HUB.state.settings.samplesDismissed = false;
          local.selectedId = null;
          local.draft = null;
          showToast(`Đã cập nhật ${res.count} đội hình Meta & đồ chuẩn Mùa mới nhất!`, 'good');
          render();
        } catch (err) {
          showToast(err.message || 'Không thể tải dữ liệu Meta mới.', 'danger');
          syncLiveBtn.disabled = false;
          syncLiveBtn.textContent = '🔄 Cập nhật Meta mới nhất';
        }
      });
    }

    const delSamplesBtn = document.getElementById('metaDeleteSamples');
    if (delSamplesBtn) {
      delSamplesBtn.addEventListener('click', async () => {
        try {
          const res = await apiJson('/api/comps/samples', { method: 'DELETE' });
          window.TFT_HUB.state.comps = res.comps;
          window.TFT_HUB.state.settings.samplesDismissed = true;
          local.selectedId = null;
          local.draft = null;
          showToast('Đã xóa toàn bộ dữ liệu mẫu!', 'good');
          render();
        } catch (err) {
          showToast(err.message || 'Không thể xóa dữ liệu mẫu.', 'danger');
        }
      });
    }

    root.querySelectorAll('[data-variant-toggle]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.variantToggle;
        local.expandedVariantId = local.expandedVariantId === id ? null : id;
        render();
      });
    });

    root.querySelectorAll('[data-variant-pick]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const comp = comps.find((c) => c.id === btn.dataset.variantPick);
        if (comp) {
          local.selectedId = comp.id;
          local.draft = cloneComp(comp);
          render();
        }
      });
    });

    root.querySelectorAll('[data-meta-select]').forEach((el) => {
      el.addEventListener('click', () => {
        const comp = comps.find((c) => c.id === el.dataset.metaSelect);
        if (comp) {
          local.selectedId = comp.id;
          local.draft = cloneComp(comp);
          render();
        }
      });
    });

    const champDrawer = document.getElementById('metaChampDrawer');
    if (champDrawer) {
      champDrawer.addEventListener('toggle', () => {
        local.champDrawerOpen = champDrawer.open;
      });
    }

    if (!d) return;

    // Bind text inputs live to draft
    const bindField = (id, setter) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', (e) => setter(e.target.value));
    };
    bindField('edName', (v) => (d.name = v));
    bindField('edCondition', (v) => (d.condition = v));
    bindField('edEarlyMid', (v) => (d.earlyMidFrame = v));
    bindField('edTips', (v) => (d.positioningTips = v));
    bindField('edCode', (v) => (d.teamPlannerCode = v));
    bindField('edPowerNote', (v) => {
      d.powerCondition = { type: d.powerCondition?.type || 'both', note: v };
    });
    document.getElementById('edTag').addEventListener('change', (e) => {
      d.tag = e.target.value;
    });
    document.getElementById('edPowerType').addEventListener('change', (e) => {
      d.powerCondition = { ...(d.powerCondition || {}), type: e.target.value };
      render();
    });

    const cs = document.getElementById('edChampSearch');
    const applyChampSearch = (el) => {
      local.champSearch = el.value;
      const pos = el.selectionStart;
      render();
      const next = document.getElementById('edChampSearch');
      if (next) {
        next.focus();
        if (typeof pos === 'number') next.setSelectionRange(pos, pos);
      }
    };
    cs.addEventListener('input', (e) => {
      if (e.isComposing) return;
      applyChampSearch(e.target);
    });
    cs.addEventListener('compositionend', (e) => applyChampSearch(e.target));
    const edChampClear = document.getElementById('edChampSearchClear');
    if (edChampClear) {
      edChampClear.addEventListener('click', () => {
        local.champSearch = '';
        render();
      });
    }

    document.getElementById('edClearBoard').addEventListener('click', () => {
      d.board = [];
      render();
    });

    // Drag & Drop from Champion Palette & between Hexes
    root.querySelectorAll('[data-drag-champ]').forEach((tile) => {
      tile.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('application/json', JSON.stringify({ type: 'palette', championApiName: tile.dataset.dragChamp }));
      });
    });

    root.querySelectorAll('.hex-cell').forEach((cell) => {
      const r = Number(cell.dataset.hexRow);
      const c = Number(cell.dataset.hexCol);

      if (cell.dataset.hexChamp) {
        cell.addEventListener('dragstart', (e) => {
          e.dataTransfer.setData('application/json', JSON.stringify({ type: 'hex', fromRow: r, fromCol: c }));
        });
        cell.addEventListener('click', () => openHexCellModal(r, c));
      }

      cell.addEventListener('dragover', (e) => {
        e.preventDefault();
        cell.classList.add('drag-over');
      });
      cell.addEventListener('dragleave', () => cell.classList.remove('drag-over'));
      cell.addEventListener('drop', (e) => {
        e.preventDefault();
        cell.classList.remove('drag-over');
        let payload;
        try {
          payload = JSON.parse(e.dataTransfer.getData('application/json'));
        } catch {
          return;
        }
        if (payload.type === 'palette') {
          d.board = d.board.filter((u) => !(u.row === r && u.col === c));
          d.board.push({
            row: r,
            col: c,
            championApiName: payload.championApiName,
            items: [],
            isCarry: false,
            isThreeStar: (d.rerollTargets || []).includes(payload.championApiName),
          });
          render();
        } else if (payload.type === 'hex') {
          if (payload.fromRow === r && payload.fromCol === c) return;
          const moving = d.board.find((u) => u.row === payload.fromRow && u.col === payload.fromCol);
          const target = d.board.find((u) => u.row === r && u.col === c);
          if (!moving) return;
          if (target) {
            target.row = payload.fromRow;
            target.col = payload.fromCol;
          }
          moving.row = r;
          moving.col = c;
          render();
        }
      });
    });

    const pickRerollBtn = document.getElementById('pickRerollTargets');
    if (pickRerollBtn) {
      pickRerollBtn.addEventListener('click', () =>
        openMultiPicker({
          title: 'Chọn Tướng cần roll lên 3★',
          candidates: champs,
          selectedIds: getCompRerollTargets(d),
          tipType: 'champion',
          onSave: (ids) => {
            d.rerollTargets = ids;
            const idSet = new Set(ids);
            for (const u of d.board || []) {
              u.isThreeStar = idSet.has(u.championApiName);
            }
            render();
          },
        })
      );
    }

    // Pickers
    const completedList = gameData?.completedItems || [];
    const equipList = dedupeByName([...completedList, ...(gameData?.artifacts || [])]);
    document.getElementById('pickCarries').addEventListener('click', () =>
      openMultiPicker({
        title: 'Chọn Tướng chính (Carry / Chống chịu)',
        candidates: champs,
        selectedIds: d.carries,
        tipType: 'champion',
        onSave: (ids) => {
          d.carries = ids;
          render();
        },
      })
    );
    document.getElementById('pickBis').addEventListener('click', () =>
      openMultiPicker({
        title: 'Chọn Đồ chuẩn (BIS)',
        candidates: equipList,
        selectedIds: d.bisItems,
        onSave: (ids) => {
          d.bisItems = ids;
          render();
        },
      })
    );
    document.getElementById('pickSlam').addEventListener('click', () =>
      openMultiPicker({
        title: 'Chọn Đồ lắp tạm giữ máu (Slam sớm)',
        candidates: completedList,
        selectedIds: d.slamItems,
        onSave: (ids) => {
          d.slamItems = ids;
          render();
        },
      })
    );
    document.getElementById('pickTrigEmblems').addEventListener('click', () =>
      openMultiPicker({
        title: 'Chọn Ấn chốt bài',
        candidates: gameData?.emblems || [],
        selectedIds: d.angleTriggers?.emblems || [],
        onSave: (ids) => {
          d.angleTriggers = { ...(d.angleTriggers || {}), emblems: ids };
          render();
        },
      })
    );
    document.getElementById('pickTrigArtifacts').addEventListener('click', () =>
      openMultiPicker({
        title: 'Chọn Tạo tác chốt bài',
        candidates: gameData?.artifacts || [],
        selectedIds: d.angleTriggers?.artifacts || [],
        onSave: (ids) => {
          d.angleTriggers = { ...(d.angleTriggers || {}), artifacts: ids };
          render();
        },
      })
    );
    document.getElementById('pickTrigAugments').addEventListener('click', () =>
      openMultiPicker({
        title: 'Chọn Lõi nâng cấp chốt bài',
        candidates: gameData?.augments || [],
        selectedIds: d.angleTriggers?.augments || [],
        tipType: 'augment',
        onSave: (ids) => {
          d.angleTriggers = { ...(d.angleTriggers || {}), augments: ids };
          render();
        },
      })
    );
    document.getElementById('pickTrigComponents').addEventListener('click', () =>
      openMultiPicker({
        title: 'Chọn Mảnh trang bị ưu tiên',
        candidates: gameData?.components || [],
        selectedIds: d.angleTriggers?.components || [],
        onSave: (ids) => {
          d.angleTriggers = { ...(d.angleTriggers || {}), components: ids };
          render();
        },
      })
    );

    // Team Planner import / generate / paste / copy, Save, Delete
    const importFromPlannerCode = (silentOnBoardNonEmpty = false) => {
      const res = decodeTeamPlannerCode(d.teamPlannerCode);
      if (!res.ok) {
        if (!silentOnBoardNonEmpty) showToast(res.error, 'danger');
        return;
      }
      d.board = buildSmartBoardFromChampions(res.champions);
      if (!d.carries?.length) {
        d.carries = res.champions
          .slice()
          .sort((a, b) => (Number(b.cost) || 1) - (Number(a.cost) || 1))
          .slice(0, 2)
          .map((c) => c.apiName);
      }
      const normalized = encodeTeamPlannerCode(res.champions.map((c) => c.apiName));
      if (normalized) d.teamPlannerCode = normalized;
      render();
      showToast(`Đã nạp ${res.champions.length} tướng từ Mã Team Planner lên bàn cờ!`, 'good');
    };

    const edCodeEl = document.getElementById('edCode');
    if (edCodeEl) {
      edCodeEl.addEventListener('paste', () => {
        setTimeout(() => {
          d.teamPlannerCode = edCodeEl.value.trim();
          if ((d.board || []).length === 0) {
            importFromPlannerCode(false);
          } else {
            const check = decodeTeamPlannerCode(d.teamPlannerCode);
            if (check.ok) {
              showToast(`Đã dán mã (${check.champions.length} tướng) — bấm "📥 Nạp tướng từ mã" để xếp lên bàn cờ!`, 'info');
            }
          }
        }, 0);
      });
    }

    document.getElementById('edImportCode').addEventListener('click', () => importFromPlannerCode(false));

    document.getElementById('edGenCode').addEventListener('click', () => {
      const code = encodeTeamPlannerCode((d.board || []).map((u) => u.championApiName));
      if (!code) {
        showToast('Hãy kéo ít nhất 1 tướng lên bàn cờ trước khi tạo mã.', 'danger');
        return;
      }
      d.teamPlannerCode = code;
      if (edCodeEl) edCodeEl.value = code;
      showToast('Đã tạo Mã Team Planner chuẩn từ bàn cờ!', 'good');
    });

    const doCopy = (e) => {
      let code = (d.teamPlannerCode || '').trim();
      if (!code && (d.board || []).length > 0) {
        code = encodeTeamPlannerCode(d.board.map((u) => u.championApiName));
        if (code) {
          d.teamPlannerCode = code;
          if (edCodeEl) edCodeEl.value = code;
        }
      }
      if (!code) {
        showToast('Hãy xếp tướng lên bàn cờ hoặc dán Mã Team Planner trước khi copy.', 'danger');
        return;
      }
      copyText(code, 'Đã copy Mã Team Planner (dán thẳng vào game)!', e?.currentTarget || null);
    };
    document.getElementById('edCopyCode').addEventListener('click', doCopy);
    document.getElementById('edCopyCodeInline').addEventListener('click', doCopy);

    document.getElementById('edSave').addEventListener('click', async () => {
      try {
        if (!d.name.trim()) {
          showToast('Vui lòng nhập tên đội hình.', 'danger');
          return;
        }
        if (!d.teamPlannerCode?.trim() && (d.board || []).length > 0) {
          d.teamPlannerCode = encodeTeamPlannerCode(d.board.map((u) => u.championApiName));
        }
        if (d.id) {
          const saved = await apiJson(`/api/comps/${encodeURIComponent(d.id)}`, {
            method: 'PUT',
            body: JSON.stringify({ ...d, isSample: false, isMetaSynced: false }),
          });
          const idx = window.TFT_HUB.state.comps.findIndex((c) => c.id === d.id);
          if (idx !== -1) window.TFT_HUB.state.comps[idx] = saved;
          local.draft = cloneComp(saved);
        } else {
          const created = await apiJson('/api/comps', {
            method: 'POST',
            body: JSON.stringify({ ...d, isSample: false, isMetaSynced: false }),
          });
          window.TFT_HUB.state.comps.unshift(created);
          local.selectedId = created.id;
          local.draft = cloneComp(created);
        }
        showToast('Đã lưu giáo án thành công!', 'good');
        render();
      } catch (err) {
        showToast(err.message, 'danger');
      }
    });

    const delBtn = document.getElementById('edDelete');
    if (delBtn) {
      delBtn.addEventListener('click', async () => {
        try {
          const res = await apiJson(`/api/comps/${encodeURIComponent(d.id)}`, { method: 'DELETE' });
          window.TFT_HUB.state.comps = res.comps;
          local.selectedId = null;
          local.draft = null;
          showToast('Đã xóa đội hình.', 'good');
          render();
        } catch (err) {
          showToast(err.message || 'Không thể xóa đội hình.', 'danger');
        }
      });
    }
  }

  window.TFT_HUB.tabs.meta = { render };
})();
