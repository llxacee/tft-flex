(() => {
  const local = {
    category: 'emblems',
    search: '',
    selected: {
      emblems: new Set(),
      artifacts: new Set(),
      augments: new Set(),
      components: new Set(),
    },
  };

  function getCategoryItems(category) {
    const gd = window.TFT_HUB.state.gameData || {};
    if (category === 'emblems') return gd.emblems || [];
    if (category === 'artifacts') return gd.artifacts || [];
    if (category === 'augments') return gd.augments || [];
    return gd.components || [];
  }

  function inferCompComponents(comp, completedMap) {
    const result = new Set(comp.angleTriggers?.components || []);
    for (const itemId of [...(comp.bisItems || []), ...(comp.slamItems || [])]) {
      const item = completedMap.get(itemId);
      if (item && Array.isArray(item.composition)) {
        for (const c of item.composition) result.add(c);
      }
    }
    return result;
  }

  function evaluateComps() {
    const { comps } = window.TFT_HUB.state;
    const { completedMap } = window.TFT_HUB.helpers.getGameMaps();

    const totalSelected =
      local.selected.emblems.size +
      local.selected.artifacts.size +
      local.selected.augments.size +
      local.selected.components.size;

    const scored = comps.map((comp) => {
      const matched = [];
      let score = 0;

      for (const id of local.selected.emblems) {
        if ((comp.angleTriggers?.emblems || []).includes(id)) {
          score += 5;
          matched.push({ type: 'emblems', id });
        }
      }
      for (const id of local.selected.artifacts) {
        if ((comp.angleTriggers?.artifacts || []).includes(id)) {
          score += 4;
          matched.push({ type: 'artifacts', id });
        }
      }
      for (const id of local.selected.augments) {
        if ((comp.angleTriggers?.augments || []).includes(id)) {
          score += 4;
          matched.push({ type: 'augments', id });
        }
      }
      const compComponents = inferCompComponents(comp, completedMap);
      for (const id of local.selected.components) {
        if (compComponents.has(id)) {
          score += 2;
          matched.push({ type: 'components', id });
        }
      }

      return { comp, score, matched };
    });

    if (totalSelected === 0) {
      return scored;
    }

    return scored
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || (a.comp.tag === 'Hot Meta' ? -1 : 1));
  }

  function render() {
    const root = document.getElementById('tab-chotbai');
    if (!root) return;
    const {
      escapeHtml,
      normalizeVi,
      iconUrl,
      costClass,
      tipAttrs,
      getGameMaps,
      copyText,
      switchTab,
      getPowerConditionMeta,
      getCompRerollTargets,
    } = window.TFT_HUB.helpers;
    const { champMap, emblemMap, artifactMap, augMap, compMap, allItemsMap } = getGameMaps();

    const categories = [
      { id: 'emblems', label: '🛡️ Ấn' },
      { id: 'artifacts', label: '🔮 Tạo tác' },
      { id: 'augments', label: '✨ Lõi nâng cấp' },
      { id: 'components', label: '⚔️ Mảnh trang bị' },
    ];

    const list = getCategoryItems(local.category);
    const q = normalizeVi(local.search);
    const filtered = q ? list.filter((it) => normalizeVi(it.name).includes(q)) : list;

    const selectedChips = [];
    for (const [cat, set] of Object.entries(local.selected)) {
      const map =
        cat === 'emblems' ? emblemMap : cat === 'artifacts' ? artifactMap : cat === 'augments' ? augMap : compMap;
      for (const id of set) {
        const obj = map.get(id);
        if (obj) selectedChips.push({ cat, id, obj });
      }
    }

    const results = evaluateComps();

    root.innerHTML = `
      <div class="grid-2" style="grid-template-columns: 1.05fr 1fr; align-items: start;">
        <div class="card stack-md">
          <div class="card-title">
            <span>🎯 Chọn đồ / lõi đang có đầu game</span>
            ${
              selectedChips.length
                ? `<button id="cbClearAll" class="btn-sm btn-danger">Xóa chọn (${selectedChips.length})</button>`
                : ''
            }
          </div>

          <div class="pill-row">
            ${categories
              .map(
                (c) =>
                  `<button class="pill-btn ${local.category === c.id ? 'active' : ''}" data-cb-cat="${c.id}">${c.label}</button>`
              )
              .join('')}
          </div>

          <div class="search-bar-row">
            <input id="cbSearchInput" type="text" placeholder="Tìm nhanh bằng tiếng Việt (ví dụ: Ấn, Kiếm, Cuồng Đao...)" value="${escapeHtml(local.search)}" />
            <button id="cbQuickReset" type="button" class="btn-sm btn-danger btn-quick-clear" title="Xóa ô tìm kiếm và bỏ chọn tất cả">✕ Xóa lọc</button>
          </div>

          ${
            selectedChips.length
              ? `<div class="flex-row" style="padding:8px; background:var(--bg-root); border-radius:8px;">
                  <span class="muted" style="font-weight:700;">Đang chọn:</span>
                  ${selectedChips
                    .map(
                      (s) => `
                    <button class="btn-sm" data-cb-remove="${s.cat}:${escapeHtml(s.id)}" ${tipAttrs(s.cat === 'augments' ? 'augment' : 'item', s.id)} style="display:inline-flex;align-items:center;gap:5px;border-color:var(--accent-gold);">
                      <img src="${iconUrl(s.obj.iconPath, s.obj.name)}" style="width:18px;height:18px;border-radius:4px;" />
                      <span>${escapeHtml(s.obj.name)} ×</span>
                    </button>
                  `
                    )
                    .join('')}
                </div>`
              : `<div class="muted">Bấm vào Ấn, Tạo tác, Lõi hoặc Mảnh trang bị bên dưới để lọc nhanh hướng chốt bài.</div>`
          }

          <div class="icon-grid">
            ${
              filtered.length
                ? filtered
                    .slice(0, 140)
                    .map((it) => {
                      const isSel = local.selected[local.category].has(it.apiName);
                      const tipType = local.category === 'augments' ? 'augment' : 'item';
                      return `
                        <div class="icon-tile ${isSel ? 'selected' : ''}" data-cb-pick="${escapeHtml(it.apiName)}" ${tipAttrs(tipType, it.apiName)}>
                          <img src="${iconUrl(it.iconPath, it.name)}" loading="lazy" alt="${escapeHtml(it.name)}" />
                          <span>${escapeHtml(it.name)}</span>
                        </div>
                      `;
                    })
                    .join('')
                : `<div class="muted" style="grid-column:1/-1;padding:20px;text-align:center;">Không tìm thấy mục nào khớp từ khóa.</div>`
            }
          </div>
        </div>

        <div class="card stack-md">
          <div class="card-title">
            <span>📌 Hướng chốt bài gợi ý (${results.length})</span>
            <span class="muted">${selectedChips.length ? 'Sắp xếp theo độ khớp cao nhất' : 'Đang hiện toàn bộ kho bài của bạn'}</span>
          </div>

          <div class="stack-md" style="max-height: 620px; overflow-y: auto; padding-right: 4px;">
            ${
              results.length
                ? results
                    .map(({ comp, matched }) => {
                      const tagBadge =
                        comp.tag === 'Anti-Meta'
                          ? `<span class="badge-anti">Anti-Meta</span>`
                          : `<span class="badge-hot">Hot Meta</span>`;
                      const carryHtml = (comp.carries || [])
                        .map((id) => champMap.get(id))
                        .filter(Boolean)
                        .map(
                          (c) => `
                          <div ${tipAttrs('champion', c.apiName)} style="display:inline-flex;align-items:center;gap:7px;background:var(--bg-root);padding:4px 10px 4px 4px;border-radius:11px;border:1px solid var(--border-subtle);">
                            <img class="champ-avatar ${costClass(c.cost)}" style="width:36px;height:36px;border-radius:9px;" src="${iconUrl(c.iconPath, c.name)}" />
                            <span style="font-size:12.5px;font-weight:700;">${escapeHtml(c.name)}</span>
                          </div>
                        `
                        )
                        .join('');

                      const bisHtml = (comp.bisItems || [])
                        .map((id) => allItemsMap.get(id))
                        .filter(Boolean)
                        .map(
                          (it) => `<img class="item-icon-sm" ${tipAttrs('item', it.apiName)} src="${iconUrl(it.iconPath, it.name)}" />`
                        )
                        .join('');

                      const ms = comp.metaStats;
                      const hasRealStats = !!(ms && ms.avp != null && Number(ms.count || 0) > 0);
                      const cTier = comp.tier || ms?.tier || (hasRealStats ? (ms.avp <= 4.1 ? 'S' : ms.avp <= 4.35 ? 'A' : ms.avp <= 4.55 ? 'B' : 'C') : '');
                      const avpClr = hasRealStats ? (ms.avp <= 4.0 ? '#6ee7b7' : ms.avp <= 4.35 ? '#fde047' : '#fda4af') : (cTier === 'X' ? '#c084fc' : '#fde047');
                      const metaPills = hasRealStats
                        ? `<span class="badge-sample" style="color:${avpClr};">${cTier ? `Tier ${escapeHtml(cTier)} • ` : ''}AVP ${ms.avp}</span>
                           <span class="badge-sample" style="color:#6ee7b7;">Top4 ${ms.top4}%</span>
                           <span class="badge-sample">${escapeHtml(ms.levelling || '')}</span>`
                        : ms
                        ? `<span class="badge-sample" style="color:${avpClr};">Tier ${escapeHtml(cTier || 'A')} • TFT Academy</span>
                           <span class="badge-sample">${escapeHtml(ms.levelling || '')}</span>`
                        : '';

                      const pc = comp.powerCondition;
                      const pcMeta = pc?.type ? getPowerConditionMeta(pc.type) : null;
                      const powerBadgeHtml = pcMeta
                        ? `<span class="power-badge ${pcMeta.className}">${pcMeta.label}</span>`
                        : '';
                      const powerNoteHtml = pc?.note
                        ? `<div class="power-note-box power-note-${escapeHtml(pcMeta?.type || 'both')}">
                            <strong style="color:#f8fafc;">⚡ Điều kiện sức mạnh:</strong>
                            ${escapeHtml(pc.note)}
                          </div>`
                        : '';

                      const rerollIds = getCompRerollTargets(comp);
                      const rerollChamps = rerollIds.map((id) => champMap.get(id)).filter(Boolean);
                      const rerollHtml = rerollChamps.length
                        ? `<div class="reroll-strip">
                            <div class="reroll-strip-left">
                              <strong style="font-size:12px; color:#fde047;">🎲 Roll 3★:</strong>
                              ${rerollChamps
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
                          </div>`
                        : '';

                      return `
                        <div class="card" style="background:var(--bg-elevated); padding:13px;">
                          <div class="flex-between" style="margin-bottom:8px;">
                            <div class="flex-row">
                              <strong style="font-size:15px;">${escapeHtml(comp.name)}</strong>
                              ${tagBadge}
                              ${powerBadgeHtml}
                              ${metaPills}
                            </div>
                            ${
                              matched.length
                                ? `<span style="color:#6ee7b7;font-size:12px;font-weight:700;">Khớp ${matched.length} yếu tố</span>`
                                : ''
                            }
                          </div>

                          <div style="background:var(--bg-root); padding:8px 10px; border-radius:8px; border-left:3px solid var(--accent-gold); margin-bottom:9px; font-size:13px;">
                            <strong style="color:#fde047;">Điều kiện chốt bài:</strong>
                            ${escapeHtml(comp.condition || 'Chưa ghi điều kiện cụ thể.')}
                          </div>

                          ${powerNoteHtml}
                          ${rerollHtml}

                          <div class="flex-between">
                            <div class="flex-row">${carryHtml}${bisHtml}</div>
                            <div class="flex-row">
                              <button class="btn-sm btn-cyan" data-cb-copy="${escapeHtml(comp.id)}">📋 Copy Mã Team Planner</button>
                              <button class="btn-sm btn-primary" data-cb-open="${escapeHtml(comp.id)}">Mở giáo án</button>
                            </div>
                          </div>
                        </div>
                      `;
                    })
                    .join('')
                : `<div class="muted" style="padding:24px;text-align:center;">
                    Chưa có bài nào trong kho khớp hoàn toàn với các món bạn vừa chọn. Hãy thử bỏ bớt món hoặc sang tab <strong>Meta &amp; Giáo Án</strong> để bổ sung điều kiện chốt bài cho đội hình của bạn!
                  </div>`
            }
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-cb-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.category = btn.dataset.cbCat;
        local.search = '';
        render();
      });
    });

    const searchInput = document.getElementById('cbSearchInput');
    if (searchInput) {
      const applySearch = (el) => {
        local.search = el.value;
        const pos = el.selectionStart;
        render();
        const next = document.getElementById('cbSearchInput');
        if (next) {
          next.focus();
          if (typeof pos === 'number') next.setSelectionRange(pos, pos);
        }
      };
      searchInput.addEventListener('input', (e) => {
        if (e.isComposing) return;
        applySearch(e.target);
      });
      searchInput.addEventListener('compositionend', (e) => applySearch(e.target));
    }

    const quickResetBtn = document.getElementById('cbQuickReset');
    if (quickResetBtn) {
      quickResetBtn.addEventListener('click', () => {
        local.search = '';
        Object.values(local.selected).forEach((s) => s.clear());
        render();
      });
    }

    const clearBtn = document.getElementById('cbClearAll');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        Object.values(local.selected).forEach((s) => s.clear());
        render();
      });
    }

    root.querySelectorAll('[data-cb-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [cat, id] = btn.dataset.cbRemove.split(':');
        local.selected[cat]?.delete(id);
        render();
      });
    });

    root.querySelectorAll('[data-cb-pick]').forEach((tile) => {
      tile.addEventListener('click', () => {
        const id = tile.dataset.cbPick;
        const set = local.selected[local.category];
        if (set.has(id)) set.delete(id);
        else set.add(id);
        render();
      });
    });

    root.querySelectorAll('[data-cb-copy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const comp = window.TFT_HUB.state.comps.find((c) => c.id === btn.dataset.cbCopy);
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

    root.querySelectorAll('[data-cb-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.TFT_HUB.state.focusedCompId = btn.dataset.cbOpen;
        switchTab('meta');
      });
    });
  }

  window.TFT_HUB.tabs.chotbai = { render };
})();
