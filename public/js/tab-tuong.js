(() => {
  const local = {
    search: '',
    costFilter: 'all',
    sortBy: 'avp',
    sortDir: 'asc',
    selectedUnit: null,
    itemCategory: 'all',
    itemSort: 'avp',
    showLowSample: false,
    loadingList: false,
    loadingDetailFor: null,
    detailError: null,
    autoFetchAttempted: false,
  };

  const COST_FILTERS = [
    { id: 'all', label: 'Tất cả' },
    { id: '1', label: '1 vàng' },
    { id: '2', label: '2 vàng' },
    { id: '3', label: '3 vàng' },
    { id: '4', label: '4 vàng' },
    { id: '5', label: '5+ vàng' },
  ];

  const SORTS = [
    { id: 'avp', label: 'Hạng TB (AVP)', defaultDir: 'asc' },
    { id: 'winRate', label: 'WR (Top 1)', defaultDir: 'desc' },
    { id: 'top4Rate', label: 'Top 4%', defaultDir: 'desc' },
    { id: 'pickRate', label: '% Chọn', defaultDir: 'desc' },
    { id: 'cost', label: 'Giá vàng', defaultDir: 'desc' },
  ];

  const ITEM_CATEGORIES = [
    { id: 'items', label: '⚔️ Đồ thường', shortLabel: 'Đồ thường', emptyText: 'Chưa có dữ liệu đồ thường cho tướng này.' },
    { id: 'radiant', label: '🌟 Đồ Ánh Sáng', shortLabel: 'Đồ Ánh Sáng', emptyText: 'Chưa có dữ liệu Đồ Ánh Sáng cho tướng này.' },
    { id: 'artifacts', label: '🔮 Tạo Tác', shortLabel: 'Tạo Tác', emptyText: 'Chưa có dữ liệu Tạo Tác cho tướng này.' },
    { id: 'emblems', label: '🛡️ Ấn Tộc / Hệ', shortLabel: 'Ấn', emptyText: 'Chưa có dữ liệu Ấn phù hợp cho tướng này.' },
  ];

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

  function avpColor(avp) {
    if (avp <= 4.0) return '#6ee7b7';
    if (avp <= 4.35) return '#fde047';
    return '#fda4af';
  }

  function deltaBadgeHtml(delta) {
    const num = Number(delta) || 0;
    const cls = num <= -0.15 ? 'delta-good' : num <= 0.15 ? 'delta-mid' : 'delta-bad';
    const sign = num > 0 ? `+${num.toFixed(2)}` : num.toFixed(2);
    return `<span class="${cls}" title="Mức cải thiện hạng trung bình khi lắp món này">${sign}</span>`;
  }

  function getFilteredUnits(allUnits) {
    const { normalizeVi } = window.TFT_HUB.helpers;
    const nq = normalizeVi(local.search);
    const list = (allUnits || []).filter((u) => {
      if (local.costFilter !== 'all') {
        const targetCost = Number(local.costFilter);
        if (targetCost >= 5) {
          if (Number(u.cost) < 5) return false;
        } else if (Number(u.cost) !== targetCost) {
          return false;
        }
      }
      if (nq) {
        const hay = normalizeVi(`${u.name} ${(u.traits || []).join(' ')}`);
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

  function renderKpisHtml(units) {
    const { escapeHtml, iconUrl, costClass, tipAttrs } = window.TFT_HUB.helpers;
    if (!units.length) {
      return `<div class="muted" style="padding:10px;">Không có tướng nào khớp với bộ lọc hiện tại.</div>`;
    }

    const bestWr = [...units].sort((a, b) => b.winRate - a.winRate || a.avp - b.avp)[0];
    const bestAvp = [...units].sort((a, b) => a.avp - b.avp || b.winRate - a.winRate)[0];
    const mostPicked = [...units].sort((a, b) => b.pickRate - a.pickRate)[0];

    const card = (title, u, metricHtml, subHtml) => `
      <div class="stats-kpi-card" style="cursor:pointer;" data-tu-pick="${escapeHtml(u.apiName)}" ${tipAttrs('champion', u.apiName)}>
        <div class="stats-kpi-title">${title}</div>
        <div class="flex-row" style="gap:10px;align-items:center;flex-wrap:nowrap;">
          <img class="stats-kpi-icon ${costClass(u.cost)}" src="${iconUrl(u.iconPath, u.name)}" />
          <div style="min-width:0;flex:1;">
            <div class="stats-kpi-name">${escapeHtml(u.name)} <span class="muted" style="font-size:11px;">(${u.cost}v)</span></div>
            <div class="stats-kpi-metric">${metricHtml}</div>
            <div class="muted" style="font-size:11.5px;">${subHtml}</div>
          </div>
        </div>
      </div>
    `;

    return `
      <div class="stats-kpi-grid">
        ${card(
          '🏆 Tướng WR (Top 1) cao nhất',
          bestWr,
          `<span style="color:#6ee7b7;">${bestWr.winRate.toFixed(1)}% WR</span>`,
          `Hạng TB: ${bestWr.avp.toFixed(2)} • Top 4: ${bestWr.top4Rate.toFixed(1)}%`
        )}
        ${card(
          '⭐ Tướng Hạng TB (AVP) tốt nhất',
          bestAvp,
          `<span style="color:#67e8f9;">${bestAvp.avp.toFixed(2)} AVP</span>`,
          `WR: ${bestAvp.winRate.toFixed(1)}% • Top 4: ${bestAvp.top4Rate.toFixed(1)}%`
        )}
        ${card(
          '🔥 Tướng được dùng nhiều nhất',
          mostPicked,
          `<span style="color:#fde047;">${mostPicked.pickRate.toFixed(1)}%</span> <span class="muted" style="font-size:11.5px;font-weight:600;">(~${mostPicked.perGame}/trận)</span>`,
          `AVP ${mostPicked.avp.toFixed(2)} • WR ${mostPicked.winRate.toFixed(1)}%`
        )}
      </div>
    `;
  }

  function renderUnitRowsHtml(units) {
    const { escapeHtml, iconUrl, costClass, tipAttrs } = window.TFT_HUB.helpers;
    if (!units.length) {
      return `<div class="muted" style="padding:24px;text-align:center;">Không tìm thấy tướng nào phù hợp.</div>`;
    }
    return units
      .map((u) => {
        const active = local.selectedUnit === u.apiName;
        const avpClr = avpColor(u.avp);
        return `
          <div class="tuong-row ${active ? 'active' : ''}" data-tu-pick="${escapeHtml(u.apiName)}">
            <div style="text-align:center;">
              <span class="review-grade-pill grade-${escapeHtml(u.tier || 'B')}">${escapeHtml(u.tier || 'B')}</span>
            </div>
            <img class="tuong-row-avatar ${costClass(u.cost)}" ${tipAttrs('champion', u.apiName)} src="${iconUrl(u.iconPath, u.name)}" loading="lazy" />
            <div style="min-width:0;">
              <div class="tuong-row-name">${escapeHtml(u.name)} <span class="muted" style="font-size:11px;font-weight:700;">(${u.cost}v)</span></div>
              <div class="tuong-row-sub">${escapeHtml((u.traits || []).join(' • '))}</div>
            </div>
            <div class="tuong-row-metrics">
              <div style="font-size:13px;font-weight:900;color:${avpClr};">AVP ${u.avp.toFixed(2)}</div>
              <div style="font-size:11.5px;color:#6ee7b7;font-weight:700;">WR ${u.winRate.toFixed(1)}% <span class="muted">• T4 ${u.top4Rate.toFixed(0)}%</span></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function getCategoryItemsSorted(detail, catId) {
    const raw = detail?.categories?.[catId] || [];
    const pool = local.showLowSample ? [...raw] : raw.filter((r) => r.isReliable);
    const list = pool.length ? pool : [...raw];
    list.sort((a, b) => {
      if (local.itemSort === 'count') {
        if (b.count !== a.count) return b.count - a.count;
        return a.avp - b.avp;
      }
      if (!local.showLowSample && a.isReliable !== b.isReliable) {
        return a.isReliable ? -1 : 1;
      }
      if (a.avp !== b.avp) return a.avp - b.avp;
      return b.count - a.count;
    });
    return list;
  }

  function renderCategoryCardHtml(detail, cat) {
    const { escapeHtml, iconUrl, tipAttrs } = window.TFT_HUB.helpers;
    const allRows = detail?.categories?.[cat.id] || [];
    const rows = getCategoryItemsSorted(detail, cat.id).slice(0, 8);
    return `
      <div class="tuong-cat-card">
        <div class="tuong-cat-header">
          <strong style="font-size:13.5px;">${cat.label} (${allRows.length})</strong>
          ${
            allRows.length
              ? `<button class="btn-sm" data-tu-cat="${cat.id}" style="padding:2px 8px;font-size:11px;">Xem tất cả</button>`
              : ''
          }
        </div>
        ${
          rows.length
            ? `<div class="stack-sm" style="gap:5px;">
                ${rows
                  .map(
                    (it) => `
                  <div class="tuong-cat-item-row" ${tipAttrs('item', it.apiName)}>
                    <img src="${iconUrl(it.iconPath, it.name)}" loading="lazy" />
                    <div style="min-width:0;">
                      <div class="tuong-cat-item-name">${escapeHtml(it.name)}</div>
                      <div class="tuong-cat-item-meta">${formatNumber(it.count)} trận • WR ${it.winRate.toFixed(1)}%${!it.isReliable ? ' • <em>ít mẫu</em>' : ''}</div>
                    </div>
                    <div class="tuong-cat-item-stats">
                      <div style="font-size:12.5px;font-weight:900;color:${avpColor(it.avp)};">${it.avp.toFixed(2)}</div>
                      <div style="font-size:11px;">${deltaBadgeHtml(it.delta)}</div>
                    </div>
                  </div>
                `
                  )
                  .join('')}
              </div>`
            : `<div class="muted" style="padding:14px 4px;text-align:center;">${cat.emptyText}</div>`
        }
      </div>
    `;
  }

  function renderCategoryTableHtml(detail, cat) {
    const { escapeHtml, iconUrl, tipAttrs, getGameMaps } = window.TFT_HUB.helpers;
    const rows = getCategoryItemsSorted(detail, cat.id);
    if (!rows.length) {
      return `<div class="muted" style="padding:24px;text-align:center;">${cat.emptyText}</div>`;
    }
    const { allItemsMap } = getGameMaps();
    return `
      <div class="stats-table-wrap">
        <table class="stats-table">
          <thead>
            <tr>
              <th style="width:40px;text-align:center;">#</th>
              <th>${cat.label}</th>
              <th style="text-align:right;">Hạng TB (AVP)</th>
              <th style="text-align:right;">Delta</th>
              <th style="text-align:right;">WR (Top 1)</th>
              <th style="text-align:right;">Top 4%</th>
              <th class="col-count-hide-sm" style="text-align:right;">Lượt ghép</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((row, idx) => {
                const recipeHtml =
                  Array.isArray(row.composition) && row.composition.length === 2
                    ? `<span class="stats-recipe">
                        ${row.composition
                          .map((cid) => {
                            const comp = allItemsMap.get(cid);
                            return comp ? `<img src="${iconUrl(comp.iconPath, comp.name)}" alt="${escapeHtml(comp.name)}" />` : '';
                          })
                          .join('')}
                      </span>`
                    : '';
                return `
                  <tr>
                    <td style="text-align:center;color:var(--text-secondary);font-weight:700;">${idx + 1}</td>
                    <td>
                      <div class="stats-item-cell" ${tipAttrs('item', row.apiName)}>
                        <img class="stats-item-icon" src="${iconUrl(row.iconPath, row.name)}" loading="lazy" />
                        <div style="min-width:0;flex:1;">
                          <div class="stats-item-name">${escapeHtml(row.name)}${!row.isReliable ? ' <span class="muted" style="font-size:11px;">(ít mẫu)</span>' : ''}</div>
                          ${recipeHtml ? `<div class="flex-row" style="margin-top:2px;">${recipeHtml}</div>` : ''}
                        </div>
                      </div>
                    </td>
                    <td style="text-align:right;font-weight:900;color:${avpColor(row.avp)};font-variant-numeric:tabular-nums;">${row.avp.toFixed(2)}</td>
                    <td style="text-align:right;font-variant-numeric:tabular-nums;">${deltaBadgeHtml(row.delta)}</td>
                    <td style="text-align:right;font-weight:800;color:#6ee7b7;font-variant-numeric:tabular-nums;">${row.winRate.toFixed(1)}%</td>
                    <td style="text-align:right;font-weight:700;color:#e2e8f0;font-variant-numeric:tabular-nums;">${row.top4Rate.toFixed(1)}%</td>
                    <td class="col-count-hide-sm" style="text-align:right;color:var(--text-secondary);font-variant-numeric:tabular-nums;">${formatNumber(row.count)}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderDetailHtml() {
    const { escapeHtml, iconUrl, costClass, tipAttrs } = window.TFT_HUB.helpers;
    const stats = window.TFT_HUB.state.unitStats;
    const summaryUnit = (stats?.units || []).find((u) => u.apiName === local.selectedUnit);
    if (!summaryUnit) {
      return `<div class="muted" style="padding:36px;text-align:center;">Chọn một tướng ở danh sách bên trái để xem chỉ số WR, hạng trung bình và toàn bộ trang bị tướng cầm được.</div>`;
    }

    const detail = window.TFT_HUB.state.unitDetails[summaryUnit.apiName];
    const isLoading = local.loadingDetailFor === summaryUnit.apiName;

    const matchingComps = (window.TFT_HUB.state.comps || []).filter(
      (c) =>
        (c.board || []).some((u) => u.championApiName === summaryUnit.apiName) ||
        (c.carries || []).includes(summaryUnit.apiName)
    );

    const traitBadges = (summaryUnit.traits || [])
      .map(
        (tr) =>
          `<span class="badge-sample" style="color:#cbd5e1;" ${tipAttrs('trait', tr)}>${escapeHtml(tr)}</span>`
      )
      .join('');

    const headerHtml = `
      <div class="tuong-detail-header">
        <div class="flex-row" style="gap:12px;">
          <img class="tuong-detail-avatar ${costClass(summaryUnit.cost)}" ${tipAttrs('champion', summaryUnit.apiName)} src="${iconUrl(summaryUnit.iconPath, summaryUnit.name)}" />
          <div>
            <div class="flex-row" style="gap:8px;">
              <h3 style="margin:0;font-size:19px;">${escapeHtml(summaryUnit.name)}</h3>
              <span class="review-grade-pill grade-${escapeHtml(summaryUnit.tier || 'B')}">Hạng ${escapeHtml(summaryUnit.tier || 'B')}</span>
              <span class="badge-sample" style="color:#fde047;">${summaryUnit.cost} Vàng</span>
              ${summaryUnit.role ? `<span class="muted">${escapeHtml(summaryUnit.role)}</span>` : ''}
            </div>
            <div class="flex-row" style="gap:5px;margin-top:6px;">${traitBadges}</div>
          </div>
        </div>
        ${
          detail
            ? `<button id="tuRefreshDetail" class="btn-sm btn-cyan">🔄 Tải lại tướng này</button>`
            : ''
        }
      </div>

      <div class="tuong-stat-grid">
        <div class="tuong-stat-pill">
          <div class="tuong-stat-label">Hạng TB (AVP)</div>
          <div class="tuong-stat-val" style="color:${avpColor(summaryUnit.avp)};">${summaryUnit.avp.toFixed(2)}</div>
        </div>
        <div class="tuong-stat-pill">
          <div class="tuong-stat-label">WR (Top 1)</div>
          <div class="tuong-stat-val" style="color:#6ee7b7;">${summaryUnit.winRate.toFixed(1)}%</div>
        </div>
        <div class="tuong-stat-pill">
          <div class="tuong-stat-label">Tỉ lệ Top 4</div>
          <div class="tuong-stat-val" style="color:#e2e8f0;">${summaryUnit.top4Rate.toFixed(1)}%</div>
        </div>
        <div class="tuong-stat-pill">
          <div class="tuong-stat-label">% Được chọn</div>
          <div class="tuong-stat-val" style="color:#67e8f9;">${summaryUnit.pickRate.toFixed(2)}%</div>
        </div>
        <div class="tuong-stat-pill">
          <div class="tuong-stat-label">Số trận thống kê</div>
          <div class="tuong-stat-val" style="color:#cbd5e1;">${formatNumber(summaryUnit.count)}</div>
        </div>
      </div>

      ${
        matchingComps.length
          ? `<div class="flex-row" style="gap:6px;background:var(--bg-elevated);padding:8px 10px;border-radius:9px;border:1px solid var(--border-subtle);">
              <span class="muted" style="font-weight:700;">📋 Giáo án dùng ${escapeHtml(summaryUnit.name)}:</span>
              ${matchingComps
                .slice(0, 5)
                .map(
                  (c) =>
                    `<button class="btn-sm" data-tu-comp="${escapeHtml(c.id)}">${escapeHtml(c.name)}</button>`
                )
                .join('')}
            </div>`
          : ''
      }
    `;

    if (isLoading && !detail) {
      return `
        ${headerHtml}
        <div class="card" style="background:var(--bg-elevated);padding:32px;text-align:center;">
          <span class="muted">⏳ Đang tải bộ đồ thường, Đồ Ánh Sáng, Tạo Tác và Ấn cho <strong>${escapeHtml(summaryUnit.name)}</strong>...</span>
        </div>
      `;
    }

    if (local.detailError && !detail) {
      return `
        ${headerHtml}
        <div class="card stack-sm" style="background:var(--bg-elevated);padding:24px;text-align:center;">
          <div style="color:#fda4af;">${escapeHtml(local.detailError)}</div>
          <div><button id="tuRetryDetail" class="btn-sm btn-primary">Thử tải lại</button></div>
        </div>
      `;
    }

    if (!detail) {
      return headerHtml;
    }

    const starsHtml = (detail.starStats || []).length
      ? `<div class="stack-sm">
          <strong style="font-size:13px;color:#fde047;">★ Phong độ theo cấp sao (${escapeHtml(summaryUnit.name)})</strong>
          <div class="tuong-star-strip">
            ${detail.starStats
              .map(
                (st) => `
              <div class="tuong-star-chip">
                <strong style="color:#fde047;">${'★'.repeat(st.star)}</strong>
                <span>AVP <strong style="color:${avpColor(st.avp)};">${st.avp.toFixed(2)}</strong></span>
                <span>WR <strong style="color:#6ee7b7;">${st.winRate.toFixed(1)}%</strong></span>
                <span>T4 <strong>${st.top4Rate.toFixed(1)}%</strong></span>
                <span class="muted">(${formatNumber(st.count)})</span>
              </div>
            `
              )
              .join('')}
          </div>
        </div>`
      : '';

    const buildsHtml = (detail.topBuilds || []).length
      ? `<div class="stack-sm">
          <strong style="font-size:13.5px;color:#67e8f9;">🎯 Top Bộ 3 Đồ Mạnh Nhất Cho ${escapeHtml(summaryUnit.name)}</strong>
          <div class="tuong-builds-grid">
            ${detail.topBuilds
              .slice(0, 4)
              .map(
                (b) => `
              <div class="tuong-build-card">
                <div class="tuong-build-icons">
                  ${b.items
                    .map(
                      (it) =>
                        `<img ${tipAttrs('item', it.apiName)} src="${iconUrl(it.iconPath, it.name)}" title="${escapeHtml(it.name)}" />`
                    )
                    .join('')}
                </div>
                <div style="text-align:right;font-variant-numeric:tabular-nums;min-width:0;">
                  <div style="font-size:13px;font-weight:900;color:${avpColor(b.avp)};">AVP ${b.avp.toFixed(2)} ${deltaBadgeHtml(b.delta)}</div>
                  <div style="font-size:11.5px;color:#6ee7b7;font-weight:700;">WR ${b.winRate.toFixed(1)}% <span class="muted">• ${formatNumber(b.count)} trận</span></div>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        </div>`
      : '';

    const catPillsHtml = `
      <div class="pill-row">
        <button class="pill-btn ${local.itemCategory === 'all' ? 'active' : ''}" data-tu-cat="all">✨ Cả 4 nhóm</button>
        ${ITEM_CATEGORIES.map((c) => {
          const cnt = (detail.categories?.[c.id] || []).length;
          return `<button class="pill-btn ${local.itemCategory === c.id ? 'active' : ''}" data-tu-cat="${c.id}">${c.label} (${cnt})</button>`;
        }).join('')}
      </div>
    `;

    const controlsHtml = `
      <div class="flex-between" style="flex-wrap:wrap;gap:8px;">
        <div class="pill-row">
          <button class="pill-btn ${local.itemSort === 'avp' ? 'active' : ''}" data-tu-isort="avp">⭐ Xếp theo Hạng TB tốt nhất</button>
          <button class="pill-btn ${local.itemSort === 'count' ? 'active' : ''}" data-tu-isort="count">🔥 Xếp theo nhiều lượt ghép nhất</button>
        </div>
        <label class="flex-row" style="gap:6px;cursor:pointer;font-size:12px;color:var(--text-secondary);">
          <input id="tuLowSampleToggle" type="checkbox" style="width:auto;" ${local.showLowSample ? 'checked' : ''} />
          <span>Hiện cả đồ ít lượt ghép</span>
        </label>
      </div>
    `;

    let itemsContentHtml = '';
    if (local.itemCategory === 'all') {
      itemsContentHtml = `
        <div class="tuong-item-cats-grid">
          ${ITEM_CATEGORIES.map((cat) => renderCategoryCardHtml(detail, cat)).join('')}
        </div>
      `;
    } else {
      const cat = ITEM_CATEGORIES.find((c) => c.id === local.itemCategory) || ITEM_CATEGORIES[0];
      itemsContentHtml = renderCategoryTableHtml(detail, cat);
    }

    return `
      ${headerHtml}
      ${starsHtml}
      ${buildsHtml}
      <div class="stack-sm">
        <div class="flex-between" style="flex-wrap:wrap;gap:6px;">
          <strong style="font-size:14px;">🎒 Tất cả Trang bị ${escapeHtml(summaryUnit.name)} cầm được</strong>
          <span class="muted" style="font-size:11.5px;">Delta âm (xanh) = giúp cải thiện hạng mạnh hơn mức trung bình của tướng</span>
        </div>
        ${catPillsHtml}
        ${controlsHtml}
        ${itemsContentHtml}
      </div>
    `;
  }

  function wireDetailEvents() {
    const { switchTab } = window.TFT_HUB.helpers;
    const detailPanel = document.getElementById('tuDetailPanel');
    if (!detailPanel) return;

    detailPanel.querySelectorAll('[data-tu-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.itemCategory = btn.dataset.tuCat;
        refreshDetailPanel();
      });
    });

    detailPanel.querySelectorAll('[data-tu-isort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.itemSort = btn.dataset.tuIsort;
        refreshDetailPanel();
      });
    });

    const lowToggle = detailPanel.querySelector('#tuLowSampleToggle');
    if (lowToggle) {
      lowToggle.addEventListener('change', () => {
        local.showLowSample = lowToggle.checked;
        refreshDetailPanel();
      });
    }

    detailPanel.querySelectorAll('[data-tu-comp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.TFT_HUB.state.focusedCompId = btn.dataset.tuComp;
        switchTab('meta');
      });
    });

    const retryBtn = detailPanel.querySelector('#tuRetryDetail');
    if (retryBtn && local.selectedUnit) {
      retryBtn.addEventListener('click', () => loadUnitDetail(local.selectedUnit, true));
    }
    const refreshBtn = detailPanel.querySelector('#tuRefreshDetail');
    if (refreshBtn && local.selectedUnit) {
      refreshBtn.addEventListener('click', () => loadUnitDetail(local.selectedUnit, true));
    }
  }

  function refreshDetailPanel() {
    const detailPanel = document.getElementById('tuDetailPanel');
    if (!detailPanel) return;
    detailPanel.innerHTML = renderDetailHtml();
    wireDetailEvents();
  }

  async function loadUnitDetail(unitApiName, force = false) {
    if (!unitApiName) return;
    const { apiJson } = window.TFT_HUB.helpers;
    const cache = window.TFT_HUB.state.unitDetails || {};
    if (!force && cache[unitApiName]) {
      local.detailError = null;
      refreshDetailPanel();
      return;
    }

    local.loadingDetailFor = unitApiName;
    local.detailError = null;
    refreshDetailPanel();

    try {
      const detail = await apiJson(`/api/unit-stats/detail?unit=${encodeURIComponent(unitApiName)}`);
      window.TFT_HUB.state.unitDetails = { ...(window.TFT_HUB.state.unitDetails || {}), [unitApiName]: detail };
      if (local.selectedUnit === unitApiName) {
        local.detailError = null;
      }
    } catch (err) {
      if (local.selectedUnit === unitApiName) {
        local.detailError = err.message || 'Không thể tải dữ liệu đồ của tướng này.';
      }
    } finally {
      if (local.loadingDetailFor === unitApiName) {
        local.loadingDetailFor = null;
      }
      if (local.selectedUnit === unitApiName) {
        refreshDetailPanel();
      }
    }
  }

  function selectUnit(apiName, scrollIntoView = false) {
    if (!apiName) return;
    local.selectedUnit = apiName;
    local.detailError = null;

    document.querySelectorAll('#tab-tuong .tuong-row').forEach((el) => {
      el.classList.toggle('active', el.dataset.tuPick === apiName);
    });

    loadUnitDetail(apiName, false);
    if (scrollIntoView && window.innerWidth <= 1020) {
      document.getElementById('tuDetailPanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function updateListAndKpis() {
    const allUnits = window.TFT_HUB.state.unitStats?.units || [];
    const filtered = getFilteredUnits(allUnits);
    const kpiWrap = document.getElementById('tuKpis');
    const listWrap = document.getElementById('tuListWrap');
    const countEl = document.getElementById('tuCountText');

    if (kpiWrap) {
      kpiWrap.innerHTML = renderKpisHtml(filtered);
      kpiWrap.querySelectorAll('[data-tu-pick]').forEach((el) => {
        el.addEventListener('click', () => selectUnit(el.dataset.tuPick, true));
      });
    }
    if (listWrap) {
      listWrap.innerHTML = renderUnitRowsHtml(filtered);
      listWrap.querySelectorAll('[data-tu-pick]').forEach((el) => {
        el.addEventListener('click', () => selectUnit(el.dataset.tuPick, true));
      });
    }
    if (countEl) {
      countEl.textContent = `Đang hiện ${filtered.length}/${allUnits.length} tướng`;
    }

    if (filtered.length && !filtered.some((u) => u.apiName === local.selectedUnit)) {
      selectUnit(filtered[0].apiName, false);
    }
  }

  async function render() {
    const root = document.getElementById('tab-tuong');
    if (!root) return;
    const { escapeHtml, apiJson, showToast } = window.TFT_HUB.helpers;
    let stats = window.TFT_HUB.state.unitStats;

    if (!stats?.synced && !local.autoFetchAttempted && !local.loadingList) {
      local.autoFetchAttempted = true;
      local.loadingList = true;
      root.innerHTML = `<div class="card" style="padding:36px;text-align:center;"><span class="muted">⏳ Đang tải chỉ số WR &amp; trang bị cho toàn bộ tướng...</span></div>`;
      try {
        stats = await apiJson('/api/unit-stats');
        window.TFT_HUB.state.unitStats = stats;
      } catch {
        stats = { synced: false, units: [] };
      } finally {
        local.loadingList = false;
      }
    }

    const allUnits = stats?.units || [];
    const filtered = getFilteredUnits(allUnits);

    if (filtered.length && (!local.selectedUnit || !allUnits.some((u) => u.apiName === local.selectedUnit))) {
      local.selectedUnit = filtered[0].apiName;
    }

    root.innerHTML = `
      <div class="stack-md">
        <div class="card stack-md">
          <div class="flex-between">
            <div>
              <h2 style="margin:0;font-size:18px;">🦸 Tướng &amp; Đồ Chuẩn — WR &amp; Hạng Trung Bình</h2>
              <div class="muted" style="margin-top:3px;">
                ${
                  stats?.synced
                    ? `Thống kê từ <strong>${formatNumber(stats.totalGames)} trận Rank thực tế</strong> (${escapeHtml(stats.setName || '')}${stats.patch ? ` • Bản ${escapeHtml(stats.patch)}` : ''})${stats.fetchedAt ? ` • Cập nhật ${formatTimeVi(stats.fetchedAt)}` : ''}`
                    : 'Chưa có dữ liệu chỉ số tướng. Bấm nút bên phải để tải từ máy chủ thống kê.'
                }
              </div>
            </div>
            <button id="tuSyncBtn" class="btn-cyan" ${local.loadingList ? 'disabled' : ''}>
              ${local.loadingList ? '⏳ Đang tải...' : '🔄 Cập nhật chỉ số tướng'}
            </button>
          </div>

          <div id="tuKpis">${renderKpisHtml(filtered)}</div>
        </div>

        <div class="tuong-layout">
          <div class="card stack-md">
            <div class="card-title">
              <span>📋 Danh sách Tướng</span>
              <span id="tuCountText" class="muted">Đang hiện ${filtered.length}/${allUnits.length} tướng</span>
            </div>

            <input id="tuSearchInput" type="text" placeholder="Tìm nhanh tên tướng hoặc tộc/hệ..." value="${escapeHtml(local.search)}" />

            <div class="pill-row">
              ${COST_FILTERS.map(
                (cf) =>
                  `<button class="pill-btn ${local.costFilter === cf.id ? 'active' : ''}" data-tu-cost="${cf.id}">${cf.label}</button>`
              ).join('')}
            </div>

            <div class="pill-row">
              ${SORTS.map((s) => {
                const active = local.sortBy === s.id;
                const arrow = active ? (local.sortDir === 'asc' ? ' ▲' : ' ▼') : '';
                return `<button class="pill-btn ${active ? 'active' : ''}" data-tu-sort="${s.id}" style="font-size:12px;padding:4px 10px;">${s.label}${arrow}</button>`;
              }).join('')}
            </div>

            <div id="tuListWrap" class="tuong-list-wrap">${renderUnitRowsHtml(filtered)}</div>
          </div>

          <div id="tuDetailPanel" class="card stack-md">${renderDetailHtml()}</div>
        </div>
      </div>
    `;

    wireDetailEvents();

    const syncBtn = document.getElementById('tuSyncBtn');
    if (syncBtn) {
      syncBtn.addEventListener('click', async () => {
        local.loadingList = true;
        syncBtn.disabled = true;
        syncBtn.textContent = '⏳ Đang tải...';
        try {
          const fresh = await apiJson('/api/unit-stats/sync', { method: 'POST', body: '{}' });
          window.TFT_HUB.state.unitStats = fresh;
          window.TFT_HUB.state.unitDetails = {};
          showToast(`Đã cập nhật chỉ số cho ${fresh.units?.length || 0} tướng!`, 'good');
          local.loadingList = false;
          render();
        } catch (err) {
          local.loadingList = false;
          showToast(err.message || 'Không thể tải chỉ số tướng mới nhất.', 'danger');
          syncBtn.disabled = false;
          syncBtn.textContent = '🔄 Cập nhật chỉ số tướng';
        }
      });
    }

    const searchInput = document.getElementById('tuSearchInput');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        if (e.isComposing) return;
        local.search = e.target.value;
        updateListAndKpis();
      });
      searchInput.addEventListener('compositionend', (e) => {
        local.search = e.target.value;
        updateListAndKpis();
      });
    }

    root.querySelectorAll('[data-tu-cost]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.costFilter = btn.dataset.tuCost;
        root.querySelectorAll('[data-tu-cost]').forEach((b) =>
          b.classList.toggle('active', b.dataset.tuCost === local.costFilter)
        );
        updateListAndKpis();
      });
    });

    root.querySelectorAll('[data-tu-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const colId = btn.dataset.tuSort;
        if (local.sortBy === colId) {
          local.sortDir = local.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          const def = SORTS.find((s) => s.id === colId);
          local.sortBy = colId;
          local.sortDir = def ? def.defaultDir : 'desc';
        }
        root.querySelectorAll('[data-tu-sort]').forEach((b) => {
          const act = b.dataset.tuSort === local.sortBy;
          b.classList.toggle('active', act);
          const base = SORTS.find((s) => s.id === b.dataset.tuSort)?.label || b.dataset.tuSort;
          b.textContent = act ? `${base} ${local.sortDir === 'asc' ? '▲' : '▼'}` : base;
        });
        updateListAndKpis();
      });
    });

    root.querySelectorAll('#tuKpis [data-tu-pick], #tuListWrap [data-tu-pick]').forEach((el) => {
      el.addEventListener('click', () => selectUnit(el.dataset.tuPick, true));
    });

    if (local.selectedUnit && !window.TFT_HUB.state.unitDetails?.[local.selectedUnit]) {
      loadUnitDetail(local.selectedUnit, false);
    }
  }

  window.TFT_HUB.tabs.tuong = { render };
})();
