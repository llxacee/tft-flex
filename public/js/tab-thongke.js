(() => {
  const local = {
    category: 'all',
    search: '',
    sortBy: 'avp',
    sortDir: 'asc',
    loading: false,
  };

  const CATEGORIES = [
    { id: 'all', label: '✨ Tất cả' },
    { id: 'emblems', label: '🛡️ Ấn' },
    { id: 'items', label: '⚔️ Trang bị' },
    { id: 'artifacts', label: '🔮 Tạo tác' },
    { id: 'radiant', label: '🌟 Ánh Sáng' },
  ];

  const SORTS = [
    { id: 'avp', label: 'Hạng TB (AVP)', defaultDir: 'asc' },
    { id: 'winRate', label: 'WR (Top 1)', defaultDir: 'desc' },
    { id: 'top4Rate', label: 'Tỉ lệ Top 4', defaultDir: 'desc' },
    { id: 'pickRate', label: '% Được chọn', defaultDir: 'desc' },
    { id: 'count', label: 'Lượt ghép', defaultDir: 'desc' },
  ];

  const CAT_LABELS = {
    emblems: { text: 'Ấn', cls: 'cat-pill-emblems' },
    items: { text: 'Trang bị', cls: 'cat-pill-items' },
    artifacts: { text: 'Tạo tác', cls: 'cat-pill-artifacts' },
    radiant: { text: 'Ánh Sáng', cls: 'cat-pill-radiant' },
  };

  function formatNumber(n) {
    return Number(n || 0).toLocaleString('vi-VN');
  }

  function formatTimeVi(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
    } catch {
      return '';
    }
  }

  function getFilteredRows(allItems) {
    const { normalizeVi } = window.TFT_HUB.helpers;
    const nq = normalizeVi(local.search);
    const list = allItems.filter((it) => {
      if (local.category !== 'all' && it.category !== local.category) return false;
      if (nq) {
        const hay = normalizeVi(`${it.name} ${it.traitName || ''}`);
        if (!hay.includes(nq)) return false;
      }
      return true;
    });

    const dir = local.sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const va = Number(a[local.sortBy]) || 0;
      const vb = Number(b[local.sortBy]) || 0;
      if (va !== vb) return (va - vb) * dir;
      return a.avp - b.avp;
    });
    return list;
  }

  function renderKpisHtml(rows) {
    const { escapeHtml, iconUrl, tipAttrs } = window.TFT_HUB.helpers;
    if (!rows.length) {
      return `<div class="muted" style="padding:10px;">Không có dữ liệu phù hợp với bộ lọc hiện tại.</div>`;
    }
    const bestWr = [...rows].sort((a, b) => b.winRate - a.winRate || a.avp - b.avp)[0];
    const mostPicked = [...rows].sort((a, b) => b.pickRate - a.pickRate)[0];
    const bestAvp = [...rows].sort((a, b) => a.avp - b.avp || b.winRate - a.winRate)[0];

    const card = (title, item, highlightHtml, subHtml) => `
      <div class="stats-kpi-card" ${tipAttrs('item', item.apiName)}>
        <div class="stats-kpi-title">${title}</div>
        <div class="flex-row" style="gap:10px;align-items:center;flex-wrap:nowrap;">
          <img class="stats-kpi-icon" src="${iconUrl(item.iconPath, item.name)}" />
          <div style="min-width:0;flex:1;">
            <div class="stats-kpi-name">${escapeHtml(item.name)}</div>
            <div class="stats-kpi-metric">${highlightHtml}</div>
            <div class="muted" style="font-size:11.5px;">${subHtml}</div>
          </div>
        </div>
      </div>
    `;

    return `
      <div class="stats-kpi-grid">
        ${card(
          '🏆 WR (Top 1) cao nhất',
          bestWr,
          `<span style="color:#6ee7b7;">${bestWr.winRate}% WR</span>`,
          `Hạng TB: ${bestWr.avp.toFixed(2)} • Top 4: ${bestWr.top4Rate}%`
        )}
        ${card(
          '🔥 Được chọn nhiều nhất',
          mostPicked,
          `<span style="color:#fde047;">${mostPicked.pickRate}%</span> <span class="muted" style="font-size:11.5px;font-weight:600;">(~${mostPicked.perGame}/trận)</span>`,
          `${formatNumber(mostPicked.count)} lượt • WR ${mostPicked.winRate}%`
        )}
        ${card(
          '⭐ Hạng TB (AVP) tốt nhất',
          bestAvp,
          `<span style="color:#67e8f9;">${bestAvp.avp.toFixed(2)} AVP</span>`,
          `Top 4: ${bestAvp.top4Rate}% • WR: ${bestAvp.winRate}%`
        )}
      </div>
    `;
  }

  function renderTableHtml(rows) {
    const { escapeHtml, iconUrl, tipAttrs, getGameMaps } = window.TFT_HUB.helpers;
    if (!rows.length) {
      return `<div class="muted" style="padding:28px;text-align:center;">Không tìm thấy Ấn, Trang bị hoặc Tạo tác phù hợp.</div>`;
    }
    const { allItemsMap } = getGameMaps();
    const maxPick = Math.max(1, ...rows.map((r) => r.pickRate));
    const maxWr = Math.max(1, ...rows.map((r) => r.winRate));

    const arrowFor = (col) => (local.sortBy === col ? (local.sortDir === 'asc' ? ' ▲' : ' ▼') : '');
    const activeTh = (col) => (local.sortBy === col ? 'stats-th-active' : '');

    return `
      <div class="stats-table-wrap">
        <table class="stats-table">
          <thead>
            <tr>
              <th style="width:40px;text-align:center;">#</th>
              <th style="width:52px;text-align:center;">Hạng</th>
              <th>Tên Ấn / Trang bị / Tạo tác / Ánh Sáng</th>
              <th class="stats-sort-th ${activeTh('avp')}" data-tk-th="avp" style="text-align:right;">Hạng TB${arrowFor('avp')}</th>
              <th class="stats-sort-th ${activeTh('winRate')}" data-tk-th="winRate" style="text-align:right;">WR (Top 1)${arrowFor('winRate')}</th>
              <th class="stats-sort-th ${activeTh('top4Rate')}" data-tk-th="top4Rate" style="text-align:right;">Top 4%${arrowFor('top4Rate')}</th>
              <th class="stats-sort-th ${activeTh('pickRate')}" data-tk-th="pickRate" style="text-align:right;">% Được chọn${arrowFor('pickRate')}</th>
              <th class="stats-sort-th col-count-hide-sm ${activeTh('count')}" data-tk-th="count" style="text-align:right;">Lượt ghép${arrowFor('count')}</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((row, idx) => {
                const avpColor = row.avp <= 4.0 ? '#6ee7b7' : row.avp <= 4.35 ? '#fde047' : '#fda4af';
                const wrBarPct = Math.min(100, Math.round((row.winRate / maxWr) * 100));
                const pickBarPct = Math.min(100, Math.round((row.pickRate / maxPick) * 100));
                const catMeta = CAT_LABELS[row.category] || CAT_LABELS.items;

                const recipeHtml =
                  Array.isArray(row.composition) && row.composition.length === 2
                    ? `<span class="stats-recipe">
                        ${row.composition
                          .map((cid) => {
                            const comp = allItemsMap.get(cid);
                            return comp
                              ? `<img src="${iconUrl(comp.iconPath, comp.name)}" alt="${escapeHtml(comp.name)}" />`
                              : '';
                          })
                          .join('')}
                      </span>`
                    : '';

                return `
                  <tr>
                    <td style="text-align:center;color:var(--text-secondary);font-weight:700;">${idx + 1}</td>
                    <td style="text-align:center;"><span class="review-grade-pill grade-${escapeHtml(row.tier || 'B')}">${escapeHtml(row.tier || 'B')}</span></td>
                    <td>
                      <div class="stats-item-cell" ${tipAttrs('item', row.apiName)}>
                        <img class="stats-item-icon" src="${iconUrl(row.iconPath, row.name)}" />
                        <div style="min-width:0;flex:1;">
                          <div class="stats-item-name">${escapeHtml(row.name)}</div>
                          <div class="flex-row" style="gap:5px;margin-top:2px;">
                            <span class="stats-cat-chip ${catMeta.cls}">${catMeta.text}</span>
                            ${recipeHtml}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td style="text-align:right;font-weight:900;color:${avpColor};font-variant-numeric:tabular-nums;">
                      ${row.avp.toFixed(2)}
                    </td>
                    <td style="text-align:right;font-variant-numeric:tabular-nums;">
                      <div style="font-weight:800;color:#6ee7b7;">${row.winRate.toFixed(1)}%</div>
                      <div class="stats-mini-bar"><span style="width:${wrBarPct}%;background:#10b981;"></span></div>
                    </td>
                    <td style="text-align:right;font-weight:700;color:#e2e8f0;font-variant-numeric:tabular-nums;">
                      ${row.top4Rate.toFixed(1)}%
                    </td>
                    <td style="text-align:right;font-variant-numeric:tabular-nums;">
                      <div style="font-weight:800;color:#67e8f9;">${row.pickRate.toFixed(2)}%</div>
                      <div class="stats-mini-bar"><span style="width:${pickBarPct}%;background:#06b6d4;"></span></div>
                    </td>
                    <td class="col-count-hide-sm" style="text-align:right;color:var(--text-secondary);font-variant-numeric:tabular-nums;">
                      ${formatNumber(row.count)}
                    </td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function updateDynamicContent(allItems) {
    const rows = getFilteredRows(allItems);
    const kpiWrap = document.getElementById('tkKpis');
    const tableWrap = document.getElementById('tkTableWrap');
    const countEl = document.getElementById('tkResultCount');
    if (kpiWrap) kpiWrap.innerHTML = renderKpisHtml(rows);
    if (tableWrap) {
      tableWrap.innerHTML = renderTableHtml(rows);
      tableWrap.querySelectorAll('[data-tk-th]').forEach((th) => {
        th.addEventListener('click', () => handleSortChange(th.dataset.tkTh, allItems));
      });
    }
    if (countEl) {
      countEl.textContent = `Đang hiện ${rows.length}/${allItems.length} mục (rê chuột vào từng món để xem chi tiết & công thức ghép)`;
    }
  }

  function handleSortChange(colId, allItems) {
    if (local.sortBy === colId) {
      local.sortDir = local.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      const def = SORTS.find((s) => s.id === colId);
      local.sortBy = colId;
      local.sortDir = def ? def.defaultDir : 'desc';
    }
    document.querySelectorAll('[data-tk-sort]').forEach((btn) => {
      const active = btn.dataset.tkSort === local.sortBy;
      btn.classList.toggle('active', active);
      const base = SORTS.find((s) => s.id === btn.dataset.tkSort)?.label || btn.dataset.tkSort;
      btn.textContent = active ? `${base} ${local.sortDir === 'asc' ? '▲' : '▼'}` : base;
    });
    updateDynamicContent(allItems);
  }

  async function render() {
    const root = document.getElementById('tab-thongke');
    if (!root) return;
    const { escapeHtml, apiJson, showToast } = window.TFT_HUB.helpers;
    let stats = window.TFT_HUB.state.itemStats;

    if (!stats?.synced && !local.autoFetchAttempted && !local.loading) {
      local.autoFetchAttempted = true;
      local.loading = true;
      root.innerHTML = `<div class="card" style="padding:36px;text-align:center;"><span class="muted">⏳ Đang tải bảng chỉ số WR &amp; tỉ lệ chọn mới nhất...</span></div>`;
      try {
        stats = await apiJson('/api/item-stats');
        window.TFT_HUB.state.itemStats = stats;
      } catch {
        stats = { synced: false, items: [] };
      } finally {
        local.loading = false;
      }
    }

    const allItems = Array.isArray(stats?.items) ? stats.items : [];
    const countsByCat = {
      all: allItems.length,
      emblems: allItems.filter((x) => x.category === 'emblems').length,
      items: allItems.filter((x) => x.category === 'items').length,
      artifacts: allItems.filter((x) => x.category === 'artifacts').length,
      radiant: allItems.filter((x) => x.category === 'radiant').length,
    };

    const syncTime = formatTimeVi(stats?.fetchedAt || stats?.updatedAt);
    const totalGames = Number(stats?.totalGames) || 0;

    root.innerHTML = `
      <div class="stack-md">
        <div class="card stack-md">
          <div class="flex-between" style="flex-wrap:wrap;gap:10px;">
            <div>
              <h3 style="margin:0;color:#f8fafc;">📊 Chỉ số WR &amp; % Được chọn — Ấn, Trang bị, Tạo tác &amp; Ánh Sáng</h3>
              <div class="muted" style="margin-top:3px;">
                ${
                  totalGames
                    ? `Tổng hợp từ <strong>${formatNumber(totalGames)}</strong> trận Xếp hạng thực tế (${escapeHtml(stats?.setName || 'Mùa 19')})${syncTime ? ` • Cập nhật lúc ${escapeHtml(syncTime)}` : ''}`
                    : 'Bấm nút bên cạnh để tải bảng chỉ số xếp hạng mới nhất.'
                }
              </div>
            </div>
            <button id="tkRefreshBtn" class="btn-cyan" ${local.loading ? 'disabled' : ''}>
              ${local.loading ? '⏳ Đang tải chỉ số...' : '🔄 Cập nhật chỉ số mới nhất'}
            </button>
          </div>

          <div class="flex-between" style="flex-wrap:wrap;gap:10px;">
            <div class="pill-row">
              ${CATEGORIES.map(
                (c) =>
                  `<button class="pill-btn ${local.category === c.id ? 'active' : ''}" data-tk-cat="${c.id}">${c.label} (${countsByCat[c.id] || 0})</button>`
              ).join('')}
            </div>
            <div class="search-bar-row" style="max-width:360px;flex:1;min-width:220px;">
              <input id="tkSearch" type="text" value="${escapeHtml(local.search)}" placeholder="Tìm tên Ấn, Trang bị, Tạo tác, Ánh Sáng..." />
              <button id="tkQuickReset" type="button" class="btn-sm btn-danger btn-quick-clear" title="Xóa tìm kiếm và bộ lọc">✕ Xóa lọc</button>
            </div>
          </div>

          <div class="flex-between" style="flex-wrap:wrap;gap:8px;">
            <div class="flex-row">
              <span class="muted" style="font-weight:700;">Sắp xếp theo:</span>
              ${SORTS.map((s) => {
                const active = local.sortBy === s.id;
                const label = active ? `${s.label} ${local.sortDir === 'asc' ? '▲' : '▼'}` : s.label;
                return `<button class="pill-btn ${active ? 'active' : ''}" data-tk-sort="${s.id}">${escapeHtml(label)}</button>`;
              }).join('')}
            </div>
            <span id="tkResultCount" class="muted" style="font-size:12px;"></span>
          </div>
        </div>

        <div id="tkKpis"></div>
        <div id="tkTableWrap" class="card" style="padding:0;overflow:hidden;"></div>
      </div>
    `;

    updateDynamicContent(allItems);

    root.querySelectorAll('[data-tk-cat]').forEach((btn) =>
      btn.addEventListener('click', () => {
        local.category = btn.dataset.tkCat;
        root.querySelectorAll('[data-tk-cat]').forEach((b) => b.classList.toggle('active', b === btn));
        updateDynamicContent(allItems);
      })
    );

    root.querySelectorAll('[data-tk-sort]').forEach((btn) =>
      btn.addEventListener('click', () => handleSortChange(btn.dataset.tkSort, allItems))
    );

    document.getElementById('tkSearch').addEventListener('input', (e) => {
      local.search = e.target.value;
      updateDynamicContent(allItems);
    });

    const tkQuickReset = document.getElementById('tkQuickReset');
    if (tkQuickReset) {
      tkQuickReset.addEventListener('click', () => {
        local.search = '';
        local.category = 'all';
        const tkEl = document.getElementById('tkSearch');
        if (tkEl) tkEl.value = '';
        root.querySelectorAll('[data-tk-cat]').forEach((b) =>
          b.classList.toggle('active', b.dataset.tkCat === 'all')
        );
        updateDynamicContent(allItems);
      });
    }

    document.getElementById('tkRefreshBtn').addEventListener('click', async () => {
      local.autoFetchAttempted = true;
      local.loading = true;
      render();
      try {
        const fresh = await apiJson('/api/item-stats/sync', { method: 'POST', body: '{}' });
        window.TFT_HUB.state.itemStats = fresh;
        showToast(`Đã cập nhật chỉ số WR & tỉ lệ chọn (${formatNumber(fresh.totalGames)} trận)!`, 'good');
      } catch (err) {
        showToast(err.message || 'Không thể cập nhật chỉ số.', 'danger');
      } finally {
        local.loading = false;
        render();
      }
    });
  }

  window.TFT_HUB.tabs.thongke = { render };
})();
