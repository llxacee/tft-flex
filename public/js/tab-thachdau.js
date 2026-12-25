(() => {
  const RADAR_REGIONS = [
    { id: 'VN2', label: 'VN2 — Việt Nam', flag: '🇻🇳' },
    { id: 'KR', label: 'KR — Hàn Quốc', flag: '🇰🇷' },
    { id: 'NA1', label: 'NA1 — Bắc Mỹ', flag: '🇺🇸' },
  ];

  const WATCHLIST_REGIONS = [
    { id: 'VN2', label: 'VN2 — Việt Nam' },
    { id: 'KR', label: 'KR — Hàn Quốc' },
    { id: 'NA1', label: 'NA1 — Bắc Mỹ' },
    { id: 'SG2', label: 'SG2 — Đông Nam Á' },
    { id: 'TW2', label: 'TW2 — Đài Loan' },
    { id: 'JP1', label: 'JP1 — Nhật Bản' },
    { id: 'OC1', label: 'OC1 — Châu Đại Dương' },
    { id: 'EUW1', label: 'EUW1 — Tây Âu' },
  ];

  const AUG_RARITY_FILTERS = [
    { id: 'ALL', label: 'Tất cả' },
    { id: 'Bạc', label: 'Bạc' },
    { id: 'Vàng', label: 'Vàng' },
    { id: 'Kim Cương', label: 'Kim Cương' },
  ];

  const local = {
    mode: 'radar', // 'radar' | 'augments' | 'watchlist'
    radarRegion: 'VN2',
    radarDays: 2,
    watchlistRegion: 'VN2',
    watchlistCount: 15,
    watchlistRiotId: '',
    augSearch: '',
    augRarity: 'ALL',
    expandedPlayers: new Set(),
    loaded: false,
    loadingState: false,
    refreshingRadar: false,
    watchlistBusy: false,
    syncingPlayerKey: '',
    state: {
      updatedAt: null,
      patch: '',
      source: 'MetaTFT Public API',
      radarByRegion: {},
      augmentTiers: [],
      watchlist: [],
    },
  };

  function H() {
    return window.TFT_HUB.helpers;
  }

  function formatTimeAgo(iso) {
    if (!iso) return 'Chưa có';
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return 'Chưa có';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return 'Vừa xong';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút trước`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ trước`;
    return new Date(ts).toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function avpClass(avp) {
    const n = Number(avp);
    if (!Number.isFinite(n) || n <= 0) return 'td-avp-neutral';
    if (n <= 4.0) return 'td-avp-good';
    if (n <= 4.4) return 'td-avp-cyan';
    return 'td-avp-warn';
  }

  function placementClass(rank) {
    const n = Number(rank) || 8;
    if (n === 1) return 'td-rank-1';
    if (n <= 4) return 'td-rank-top4';
    return 'td-rank-bot4';
  }

  async function loadChallengerState(forceRender = true) {
    if (local.loadingState) return;
    local.loadingState = true;
    try {
      const data = await H().apiJson('/api/challenger/state', { timeoutMs: 20000 });
      local.state = {
        updatedAt: data.updatedAt || null,
        patch: data.patch || '',
        source: data.source || 'MetaTFT Public API',
        radarByRegion: data.radarByRegion && typeof data.radarByRegion === 'object' ? data.radarByRegion : {},
        augmentTiers: Array.isArray(data.augmentTiers) ? data.augmentTiers : [],
        watchlist: Array.isArray(data.watchlist) ? data.watchlist : [],
      };
      local.loaded = true;
      if (!local.state.radarByRegion[local.radarRegion]) {
        const avail = RADAR_REGIONS.map((r) => r.id).find(
          (id) => (local.state.radarByRegion[id]?.matchesAnalyzed || 0) > 0
        );
        if (avail) local.radarRegion = avail;
      }
    } catch (err) {
      H().showToast(err?.message || 'Không tải được dữ liệu Thách Đấu.', 'danger');
    } finally {
      local.loadingState = false;
      if (forceRender && window.TFT_HUB.state.activeTab === 'thachdau') {
        render();
      }
    }
  }

  function isPlayerFollowed(riotId, region) {
    const low = String(riotId || '').trim().toLowerCase();
    if (!low) return false;
    return (local.state.watchlist || []).some(
      (w) =>
        String(w.riotId || '').trim().toLowerCase() === low &&
        (!region || String(w.region || '').toUpperCase() === String(region).toUpperCase())
    );
  }

  async function refreshRadar(regionOnly = null) {
    if (local.refreshingRadar) return;
    local.refreshingRadar = true;
    render();
    try {
      const payload = regionOnly ? { region: regionOnly, days: local.radarDays } : {};
      const res = await H().apiJson('/api/challenger/radar/refresh', {
        method: 'POST',
        timeoutMs: 30000,
        body: JSON.stringify(payload),
      });
      local.state = {
        ...local.state,
        updatedAt: res.updatedAt || new Date().toISOString(),
        patch: res.patch || local.state.patch,
        source: res.source || local.state.source,
        radarByRegion: res.radarByRegion && typeof res.radarByRegion === 'object'
          ? { ...local.state.radarByRegion, ...res.radarByRegion }
          : local.state.radarByRegion,
        augmentTiers: Array.isArray(res.augmentTiers) && res.augmentTiers.length
          ? res.augmentTiers
          : local.state.augmentTiers,
        watchlist: Array.isArray(res.watchlist) ? res.watchlist : local.state.watchlist,
      };
      H().showToast(
        regionOnly
          ? `Đã cập nhật Radar ${regionOnly} mới nhất từ MetaTFT!`
          : 'Đã làm mới toàn bộ Radar Thách Đấu!',
        'good'
      );
    } catch (err) {
      H().showToast(err?.message || 'Không thể làm mới Radar lúc này.', 'danger');
    } finally {
      local.refreshingRadar = false;
      render();
    }
  }

  async function addOrSyncPlayer(riotId, region, isAdd = true) {
    const cleanId = String(riotId || '').trim();
    if (!cleanId || !cleanId.includes('#')) {
      H().showToast('Vui lòng nhập Riot ID đúng dạng TênInGame#Tag.', 'danger');
      return false;
    }
    const normReg = String(region || 'VN2').toUpperCase();
    local.watchlistBusy = true;
    local.syncingPlayerKey = `${normReg}:${cleanId.toLowerCase()}`;
    render();
    try {
      const endpoint = isAdd ? '/api/challenger/watchlist/add' : '/api/challenger/watchlist/sync';
      const res = await H().apiJson(endpoint, {
        method: 'POST',
        timeoutMs: 30000,
        body: JSON.stringify({
          riotId: cleanId,
          region: normReg,
          count: local.watchlistCount,
        }),
      });
      if (Array.isArray(res.watchlist)) {
        local.state.watchlist = res.watchlist;
      }
      if (res.player) {
        const key = res.player.id || res.player.puuid || res.player.riotId;
        if (key) local.expandedPlayers.add(key);
      }
      local.watchlistRiotId = '';
      H().showToast(
        isAdd
          ? `Đã thêm ${res.player?.riotId || cleanId} (${normReg}) vào Watchlist!`
          : `Đã cập nhật lịch sử trận của ${res.player?.riotId || cleanId}!`,
        'good'
      );
      return true;
    } catch (err) {
      H().showToast(err?.message || 'Không thể tải hồ sơ tuyển thủ.', 'danger');
      return false;
    } finally {
      local.watchlistBusy = false;
      local.syncingPlayerKey = '';
      render();
    }
  }

  async function syncAllPlayers() {
    if (local.watchlistBusy || !(local.state.watchlist || []).length) return;
    local.watchlistBusy = true;
    local.syncingPlayerKey = '__ALL__';
    render();
    try {
      const res = await H().apiJson('/api/challenger/watchlist/sync', {
        method: 'POST',
        timeoutMs: 60000,
        body: JSON.stringify({ syncAll: true, count: local.watchlistCount }),
      });
      if (Array.isArray(res.watchlist)) {
        local.state.watchlist = res.watchlist;
      }
      const errCount = Array.isArray(res.errors) ? res.errors.length : 0;
      H().showToast(
        errCount > 0
          ? `Đã cập nhật Watchlist (${errCount} tuyển thủ tạm chưa phản hồi).`
          : 'Đã cập nhật toàn bộ Watchlist thành công!',
        errCount > 0 ? 'info' : 'good'
      );
    } catch (err) {
      H().showToast(err?.message || 'Không thể đồng bộ Watchlist.', 'danger');
    } finally {
      local.watchlistBusy = false;
      local.syncingPlayerKey = '';
      render();
    }
  }

  async function removePlayer(targetId, displayName) {
    if (!targetId) return;
    local.watchlistBusy = true;
    render();
    try {
      const res = await H().apiJson(`/api/challenger/watchlist/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
      });
      if (Array.isArray(res.watchlist)) {
        local.state.watchlist = res.watchlist;
      }
      local.expandedPlayers.delete(targetId);
      H().showToast(`Đã bỏ theo dõi ${displayName || targetId}.`, 'info');
    } catch (err) {
      H().showToast(err?.message || 'Không thể xóa tuyển thủ.', 'danger');
    } finally {
      local.watchlistBusy = false;
      render();
    }
  }

  function renderHeader() {
    const { escapeHtml } = H();
    const s = local.state;
    const augCount = (s.augmentTiers || []).reduce((sum, g) => sum + (g.augments?.length || 0), 0);

    return `
      <div class="card td-key-card">
        <div class="td-key-top">
          <div class="td-key-info">
            <div class="td-key-title-row">
              <span class="td-title-icon">👑</span>
              <strong>Thách Đấu Live</strong>
              <span class="td-key-badge td-key-valid">🟢 Không cần Riot Key</span>
              ${s.patch ? `<span class="td-mono-chip">Bản ${escapeHtml(s.patch)}</span>` : ''}
              <span class="td-mono-chip">Nguồn: ${escapeHtml(s.source || 'MetaTFT Public API')}</span>
            </div>
            <div class="muted td-key-sub">
              Tự động tổng hợp hằng ngày qua dữ liệu công khai (cào sẵn 1 ngày/lần) • Cập nhật gần nhất: <strong>${escapeHtml(formatTimeAgo(s.updatedAt))}</strong>
            </div>
          </div>
          <div class="flex-row" style="gap:8px;flex-wrap:wrap;">
            <button id="tdRefreshAllBtn" type="button" class="btn-cyan btn-sm" ${local.refreshingRadar ? 'disabled' : ''}>
              ${local.refreshingRadar ? '⏳ Đang làm mới...' : '⟳ Làm mới Radar'}
            </button>
          </div>
        </div>
      </div>

      <div class="subtab-bar td-mode-bar" role="tablist">
        <button type="button" class="subtab-btn ${local.mode === 'radar' ? 'active' : ''}" data-td-mode="radar">
          📡 Radar Khu Vực
        </button>
        <button type="button" class="subtab-btn ${local.mode === 'augments' ? 'active' : ''}" data-td-mode="augments">
          ✨ Xếp Hạng Lõi${augCount ? ` (${augCount})` : ''}
        </button>
        <button type="button" class="subtab-btn ${local.mode === 'watchlist' ? 'active' : ''}" data-td-mode="watchlist">
          👀 Watchlist Cao Thủ (${(s.watchlist || []).length})
        </button>
      </div>
    `;
  }

  function renderUnitPill(u) {
    const { escapeHtml, iconUrl, costClass, tipAttrs } = H();
    const stars = u.tier >= 3 ? '★★★' : u.tier === 2 ? '★★' : '';
    const itemsHtml = (u.items || [])
      .slice(0, 3)
      .map(
        (it) =>
          `<img class="td-mini-item" src="${escapeHtml(iconUrl(it.iconPath, it.name))}" alt="${escapeHtml(it.name)}" ${tipAttrs('item', it.apiName)} />`
      )
      .join('');
    return `
      <div class="td-unit-chip" ${tipAttrs('champion', u.apiName)}>
        <div class="td-unit-avatar ${costClass(u.cost)}">
          <img src="${escapeHtml(iconUrl(u.iconPath, u.name))}" alt="${escapeHtml(u.name)}" />
          ${stars ? `<span class="td-unit-stars ${u.tier >= 3 ? 'star-3' : 'star-2'}">${stars}</span>` : ''}
        </div>
        ${itemsHtml ? `<div class="td-unit-items">${itemsHtml}</div>` : ''}
        <div class="td-unit-name">${escapeHtml(u.name)}</div>
      </div>
    `;
  }

  function renderRadarView() {
    const { escapeHtml, iconUrl, costClass, tipAttrs } = H();
    const radar = local.state.radarByRegion?.[local.radarRegion] || null;
    const compsList = window.TFT_HUB.state.comps || [];
    const compIdSet = new Set(compsList.map((c) => c.id));

    const regionBarHtml = `
      <div class="card td-controls-card">
        <div class="flex-between" style="flex-wrap:wrap;gap:10px;">
          <div class="td-region-pills">
            ${RADAR_REGIONS.map(
              (r) => `<button type="button" class="td-region-pill ${local.radarRegion === r.id ? 'active' : ''}" data-td-region="${r.id}">${r.flag} ${escapeHtml(r.label)}</button>`
            ).join('')}
          </div>
          <div class="flex-row" style="gap:8px;flex-wrap:wrap;">
            <select id="tdRadarDays" aria-label="Khung thời gian" style="width:auto;">
              <option value="1" ${local.radarDays === 1 ? 'selected' : ''}>24 giờ gần đây</option>
              <option value="2" ${local.radarDays === 2 ? 'selected' : ''}>48 giờ gần đây</option>
              <option value="7" ${local.radarDays === 7 ? 'selected' : ''}>7 ngày gần đây</option>
            </select>
            <button id="tdRefreshRegionBtn" type="button" class="btn-primary btn-sm" ${local.refreshingRadar ? 'disabled' : ''}>
              ${local.refreshingRadar ? '⏳ Đang tải...' : `📡 Cập nhật ${escapeHtml(local.radarRegion)}`}
            </button>
          </div>
        </div>
      </div>
    `;

    if (!radar || (!radar.matchesAnalyzed && !(radar.topComps || []).length && !(radar.topPlayers || []).length)) {
      return `
        ${regionBarHtml}
        <div class="card td-empty-state">
          <div style="font-size:28px;margin-bottom:6px;">📡</div>
          <div style="font-weight:700;font-size:15px;">Chưa có dữ liệu Radar cho ${escapeHtml(local.radarRegion)}</div>
          <div class="muted" style="margin-top:6px;">Bấm <strong>Cập nhật ${escapeHtml(local.radarRegion)}</strong> để kéo dữ liệu mới nhất trực tiếp từ MetaTFT (không cần API key).</div>
        </div>
      `;
    }

    const statsBarHtml = `
      <div class="td-summary-grid">
        <div class="card td-stat-box">
          <div class="muted">Máy chủ</div>
          <div class="td-stat-val">${escapeHtml(radar.region)} <span class="td-stat-sub">(${escapeHtml(radar.windowHours || 48)}h)</span></div>
        </div>
        <div class="card td-stat-box">
          <div class="muted">Trận Thách Đấu</div>
          <div class="td-stat-val">${Number(radar.matchesAnalyzed || 0).toLocaleString('vi-VN')}</div>
        </div>
        <div class="card td-stat-box">
          <div class="muted">Bàn cờ phân tích</div>
          <div class="td-stat-val">${Number(radar.boardsAnalyzed || 0).toLocaleString('vi-VN')}</div>
        </div>
        <div class="card td-stat-box">
          <div class="muted">Cập nhật lúc</div>
          <div class="td-stat-val" style="font-size:15px;">${escapeHtml(formatTimeAgo(radar.scannedAt))}</div>
        </div>
      </div>
    `;

    const compsHtml = (radar.topComps || []).length
      ? `<div class="td-comps-grid">
          ${radar.topComps
            .map((c) => {
              const hasGuide = c.compId && compIdSet.has(c.compId);
              const traitsHtml = (c.coreTraits || [])
                .map(
                  (tr) => `
                    <span class="td-trait-pill" ${tipAttrs('trait', tr.name)}>
                      ${tr.iconPath ? `<img src="${escapeHtml(iconUrl(tr.iconPath, tr.name))}" alt="" />` : ''}
                      ${tr.avgUnits ? `${tr.avgUnits} ` : ''}${escapeHtml(tr.name)}
                    </span>
                  `
                )
                .join('');
              const unitsHtml = (c.coreUnits || [])
                .map(
                  (u) => `
                    <div class="td-core-unit ${u.isCarry ? 'is-carry' : ''}" ${tipAttrs('champion', u.apiName)}>
                      <div class="td-unit-avatar ${costClass(u.cost)}">
                        <img src="${escapeHtml(iconUrl(u.iconPath, u.name))}" alt="${escapeHtml(u.name)}" />
                      </div>
                      <span class="td-core-unit-name">${escapeHtml(u.name)}</span>
                    </div>
                  `
                )
                .join('');
              const itemsHtml = (c.topItems || [])
                .map(
                  (it) =>
                    `<img class="td-comp-item" src="${escapeHtml(iconUrl(it.iconPath, it.name))}" alt="${escapeHtml(it.name)}" ${tipAttrs('item', it.apiName)} />`
                )
                .join('');
              return `
                <article class="card td-comp-card">
                  <div class="td-comp-head">
                    <div style="min-width:0;">
                      <div class="td-comp-title">${escapeHtml(c.name)}</div>
                      <div class="td-traits-row">${traitsHtml}</div>
                    </div>
                    <span class="td-avp-badge ${avpClass(c.avp)}">AVP ${Number(c.avp || 0).toFixed(2)}</span>
                  </div>
                  <div class="td-comp-metrics">
                    <span>Top 4: <strong>${Number(c.top4Rate || 0).toFixed(1)}%</strong></span>
                    <span>Top 1: <strong>${Number(c.winRate || 0).toFixed(1)}%</strong></span>
                    <span>Mẫu: <strong>${Number(c.count || 0).toLocaleString('vi-VN')}</strong></span>
                  </div>
                  <div class="td-core-units-row">${unitsHtml}</div>
                  <div class="td-comp-foot">
                    <div class="td-comp-items">${itemsHtml}</div>
                    ${
                      hasGuide
                        ? `<button type="button" class="btn-sm btn-cyan" data-td-open-comp="${escapeHtml(c.compId)}">Mở giáo án</button>`
                        : ''
                    }
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>`
      : `<div class="muted">Chưa có đội hình đủ mẫu cho máy chủ này.</div>`;

    const itemsHtml = (radar.topItems || []).length
      ? `<div class="td-items-grid">
          ${radar.topItems
            .slice(0, 18)
            .map(
              (it) => `
                <div class="td-item-row" ${tipAttrs('item', it.apiName)}>
                  <img src="${escapeHtml(iconUrl(it.iconPath, it.name))}" alt="${escapeHtml(it.name)}" />
                  <div class="td-item-meta">
                    <div class="td-item-name">${escapeHtml(it.name)}</div>
                    <div class="muted" style="font-size:11px;">Top 4: ${Number(it.top4Rate || 0).toFixed(0)}% • ${Number(it.count || 0).toLocaleString('vi-VN')} lượt</div>
                  </div>
                  <span class="td-avp-mini ${avpClass(it.avp)}">${Number(it.avp || 0).toFixed(2)}</span>
                </div>
              `
            )
            .join('')}
        </div>`
      : `<div class="muted">Chưa có dữ liệu trang bị cho máy chủ này.</div>`;

    const playersHtml = (radar.topPlayers || []).length
      ? `<div class="td-table-wrap">
          <table class="td-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Tuyển thủ</th>
                <th>Hạng &amp; LP</th>
                <th>Tổng trận</th>
                <th>AVP 20 trận</th>
                <th>Biến động LP</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${radar.topPlayers
                .map((p) => {
                  const canFollow = p.riotId && p.riotId.includes('#');
                  const followed = canFollow && isPlayerFollowed(p.riotId, radar.region);
                  const lpDelta = p.recentLpChange;
                  const lpHtml =
                    lpDelta != null
                      ? `<span class="${lpDelta >= 0 ? 'td-delta-pos' : 'td-delta-neg'}">${lpDelta >= 0 ? '+' : ''}${lpDelta} LP</span>`
                      : `<span class="muted">—</span>`;
                  return `
                    <tr>
                      <td><strong>#${p.rankIndex}</strong></td>
                      <td><strong>${escapeHtml(p.riotId)}</strong></td>
                      <td>${escapeHtml(p.tierVi || 'Thách Đấu')} <span class="td-lp-text">${Number(p.lp || 0).toLocaleString('vi-VN')} LP</span></td>
                      <td>${Number(p.gamesTotal || (p.wins || 0) + (p.losses || 0)).toLocaleString('vi-VN')}</td>
                      <td>${p.recentAvp != null ? `<span class="td-avp-mini ${avpClass(p.recentAvp)}">${Number(p.recentAvp).toFixed(2)}</span>` : `<span class="muted">${p.recentTop4Rate != null ? `Top4 ${p.recentTop4Rate}%` : '—'}</span>`}</td>
                      <td>${lpHtml}</td>
                      <td style="text-align:right;">
                        ${
                          canFollow
                            ? `<button type="button" class="btn-sm ${followed ? '' : 'btn-cyan'}" data-td-follow-id="${escapeHtml(p.riotId)}" data-td-follow-region="${escapeHtml(radar.region)}" ${followed || local.watchlistBusy ? 'disabled' : ''}>
                                ${followed ? '✓ Đang theo dõi' : '+ Theo dõi'}
                              </button>`
                            : ''
                        }
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>`
      : `<div class="muted">Chưa có bảng xếp hạng cho máy chủ này.</div>`;

    return `
      ${regionBarHtml}
      ${statsBarHtml}
      <div class="card stack-sm">
        <div class="flex-between" style="flex-wrap:wrap;gap:6px;">
          <h3 style="margin:0;">🔥 Đội hình Thách Đấu mạnh nhất — ${escapeHtml(radar.region)}</h3>
          <span class="muted" style="font-size:12px;">Sắp xếp theo AVP (mẫu lớn từ MetaTFT Public API)</span>
        </div>
        ${compsHtml}
      </div>
      <div class="card stack-sm">
        <div class="flex-between" style="flex-wrap:wrap;gap:6px;">
          <h3 style="margin:0;">⚔️ Trang bị &amp; Ấn hiệu quả nhất — ${escapeHtml(radar.region)}</h3>
          <span class="muted" style="font-size:12px;">Không gồm mảnh lẻ</span>
        </div>
        ${itemsHtml}
      </div>
      <div class="card stack-sm">
        <div class="flex-between" style="flex-wrap:wrap;gap:6px;">
          <h3 style="margin:0;">🏆 Top ${Math.min(20, (radar.topPlayers || []).length)} Thách Đấu ${escapeHtml(radar.region)}</h3>
          <span class="muted" style="font-size:12px;">Nguồn BXH: ${escapeHtml(radar.leaderboardSource || 'MetaTFT')} • Bấm "+ Theo dõi" để đưa vào Watchlist</span>
        </div>
        ${playersHtml}
      </div>
    `;
  }

  function renderAugmentsView() {
    const { escapeHtml, iconUrl, normalizeVi, tipAttrs } = H();
    const groups = local.state.augmentTiers || [];
    if (!groups.length) {
      return `
        <div class="card td-empty-state">
          <div style="font-size:28px;margin-bottom:6px;">✨</div>
          <div style="font-weight:700;font-size:15px;">Chưa có bảng Xếp Hạng Lõi</div>
          <div class="muted" style="margin-top:6px;">Bấm <strong>Làm mới Radar</strong> ở góc trên để tải danh sách Tier Lõi từ tuyển thủ Thách Đấu.</div>
        </div>
      `;
    }

    const q = normalizeVi(local.augSearch);
    const author = groups[0]?.author || 'Challenger MetaTFT';
    const tierColors = {
      S: '#fbbf24',
      A: '#22d3ee',
      B: '#34d399',
      C: '#94a3b8',
      D: '#f87171',
    };

    const filterBar = `
      <div class="card td-controls-card">
        <div class="flex-between" style="flex-wrap:wrap;gap:10px;">
          <div>
            <strong style="color:#f8fafc;">✨ Bảng Xếp Hạng Lõi (Chọn lọc bởi ${escapeHtml(author)})</strong>
            <div class="muted" style="font-size:12px;">Riot đã ẩn tỉ lệ thắng Lõi toàn cầu — bảng này tổng hợp Tier S/A/B/C/D từ tuyển thủ Thách Đấu để tra cứu nhanh.</div>
          </div>
          <div class="flex-row" style="gap:8px;flex-wrap:wrap;">
            <input id="tdAugSearch" type="text" value="${escapeHtml(local.augSearch)}" placeholder="Tìm tên lõi..." style="width:190px;" />
            <div class="td-region-pills">
              ${AUG_RARITY_FILTERS.map(
                (rf) => `<button type="button" class="td-region-pill ${local.augRarity === rf.id ? 'active' : ''}" data-td-aug-rarity="${escapeHtml(rf.id)}">${escapeHtml(rf.label)}</button>`
              ).join('')}
            </div>
          </div>
        </div>
      </div>
    `;

    const tiersHtml = groups
      .map((grp) => {
        const filtered = (grp.augments || []).filter((a) => {
          if (local.augRarity !== 'ALL' && String(a.rarityVi || '') !== local.augRarity) return false;
          if (q && !normalizeVi(a.name).includes(q)) return false;
          return true;
        });
        if (!filtered.length) return '';
        const clr = tierColors[grp.tier] || '#94a3b8';
        return `
          <div class="card td-aug-tier-row">
            <div class="td-aug-tier-badge" style="color:${clr};border-color:${clr};">${escapeHtml(grp.tier)}</div>
            <div class="td-aug-tier-list">
              ${filtered
                .map(
                  (a) => `
                    <div class="td-aug-pill" ${tipAttrs('augment', a.apiName)}>
                      <img src="${escapeHtml(iconUrl(a.iconPath, a.name))}" alt="${escapeHtml(a.name)}" />
                      <div class="td-aug-pill-text">
                        <span class="td-aug-pill-name">${escapeHtml(a.name)}</span>
                        ${a.rarityVi ? `<span class="muted" style="font-size:10.5px;">${escapeHtml(a.rarityVi)}</span>` : ''}
                      </div>
                    </div>
                  `
                )
                .join('')}
            </div>
          </div>
        `;
      })
      .filter(Boolean)
      .join('');

    return `${filterBar}${tiersHtml || `<div class="card td-empty-state"><div class="muted">Không tìm thấy lõi nào khớp bộ lọc.</div></div>`}`;
  }

  function renderWatchlistView() {
    const { escapeHtml, iconUrl, tipAttrs } = H();
    const list = local.state.watchlist || [];
    const compIdSet = new Set((window.TFT_HUB.state.comps || []).map((c) => c.id));

    const formHtml = `
      <div class="card td-controls-card">
        <form id="tdWatchForm" class="td-controls-row">
          <div class="td-field" style="flex:2;min-width:210px;">
            <label>Riot ID (TênInGame#Tag)</label>
            <input id="tdWatchRiotId" type="text" value="${escapeHtml(local.watchlistRiotId)}" placeholder="Ví dụ: YBY1#YBY2 hoặc na1kxhnahp#6677" autocomplete="off" />
          </div>
          <div class="td-field" style="min-width:155px;">
            <label>Máy chủ</label>
            <select id="tdWatchRegion">
              ${WATCHLIST_REGIONS.map(
                (r) => `<option value="${r.id}" ${local.watchlistRegion === r.id ? 'selected' : ''}>${escapeHtml(r.label)}</option>`
              ).join('')}
            </select>
          </div>
          <div class="td-field" style="min-width:110px;">
            <label>Số trận</label>
            <select id="tdWatchCount">
              <option value="10" ${local.watchlistCount === 10 ? 'selected' : ''}>10 trận</option>
              <option value="15" ${local.watchlistCount === 15 ? 'selected' : ''}>15 trận</option>
              <option value="20" ${local.watchlistCount === 20 ? 'selected' : ''}>20 trận</option>
            </select>
          </div>
          <div class="td-field td-field-action" style="flex-direction:row;gap:8px;align-items:flex-end;">
            <button type="submit" class="btn-primary" ${local.watchlistBusy ? 'disabled' : ''}>
              ${local.watchlistBusy && local.syncingPlayerKey !== '__ALL__' ? '⏳ Đang tải...' : '+ Theo dõi'}
            </button>
            ${
              list.length
                ? `<button id="tdSyncAllWatchBtn" type="button" class="btn-cyan" ${local.watchlistBusy ? 'disabled' : ''}>
                    ${local.syncingPlayerKey === '__ALL__' ? '⏳ Đang cập nhật...' : '⟳ Cập nhật tất cả'}
                  </button>`
                : ''
            }
          </div>
        </form>
        <div class="muted" style="font-size:12px;margin-top:6px;">
          Tra cứu trực tiếp qua dữ liệu công khai MetaTFT (+ fallback Tactics.tools) — <strong>không cần Riot API Key</strong>.
        </div>
      </div>
    `;

    if (!list.length) {
      return `
        ${formHtml}
        <div class="card td-empty-state">
          <div style="font-size:28px;margin-bottom:6px;">👀</div>
          <div style="font-weight:700;font-size:15px;">Danh sách theo dõi đang trống</div>
          <div class="muted" style="margin-top:6px;">Nhập Riot ID bất kỳ ở trên hoặc bấm <strong>"+ Theo dõi"</strong> ngay trong BXH Top 20 bên tab <strong>Radar Khu Vực</strong>.</div>
        </div>
      `;
    }

    const cardsHtml = list
      .map((p) => {
        const key = p.id || p.puuid || p.riotId;
        const expanded = local.expandedPlayers.has(key);
        const recentMatches = Array.isArray(p.recentMatches) ? p.recentMatches : [];
        const sigItems = Array.isArray(p.signatureItems) ? p.signatureItems : [];
        const topComps = Array.isArray(p.topComps)
          ? p.topComps
          : Array.isArray(p.stats?.favoriteComps)
            ? p.stats.favoriteComps
            : [];
        const gamesCount = Number(p.games ?? p.stats?.games ?? recentMatches.length);
        const avpVal = Number(p.avp ?? p.stats?.avp ?? 0);
        const top4Val = Number(p.top4Rate ?? p.stats?.top4Rate ?? 0);
        const winVal = Number(p.winRate ?? p.stats?.winRate ?? 0);
        const playerSyncing = local.syncingPlayerKey === `${String(p.region || '').toUpperCase()}:${String(p.riotId || '').toLowerCase()}`;

        return `
          <article class="card td-player-card">
            <div class="td-player-head">
              <div style="min-width:0;">
                <div class="flex-row" style="gap:8px;flex-wrap:wrap;align-items:center;">
                  <strong style="font-size:16px;color:#f8fafc;">${escapeHtml(p.riotId)}</strong>
                  <span class="td-mono-chip">${escapeHtml(p.region || 'VN2')}</span>
                  ${p.rankText ? `<span class="riot-badge" style="font-size:11.5px;">${escapeHtml(p.rankText)}</span>` : ''}
                  ${p.source ? `<span class="muted" style="font-size:11px;">(${escapeHtml(p.source)})</span>` : ''}
                </div>
                <div class="muted" style="font-size:12px;margin-top:4px;">
                  ${gamesCount} trận gần nhất •
                  AVP <strong class="${avpClass(avpVal)}">${avpVal.toFixed(2)}</strong> •
                  Top 4: <strong>${top4Val.toFixed(1)}%</strong> •
                  Top 1: <strong>${winVal.toFixed(1)}%</strong>
                  ${p.lastSyncedAt ? ` • Đồng bộ ${escapeHtml(formatTimeAgo(p.lastSyncedAt))}` : ''}
                </div>
              </div>
              <div class="flex-row" style="gap:6px;flex-wrap:wrap;">
                ${p.profileUrl ? `<a class="btn-sm" href="${escapeHtml(p.profileUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;background:var(--bg-elevated);border:1px solid var(--border-subtle);padding:5px 9px;border-radius:7px;color:#bae6fd;font-weight:600;">↗ Hồ sơ</a>` : ''}
                <button type="button" class="btn-sm btn-cyan" data-td-sync-id="${escapeHtml(p.riotId)}" data-td-sync-region="${escapeHtml(p.region || 'VN2')}" ${local.watchlistBusy ? 'disabled' : ''}>
                  ${playerSyncing ? '⏳...' : '⟳ Cập nhật'}
                </button>
                <button type="button" class="btn-sm" data-td-toggle-player="${escapeHtml(key)}">
                  ${expanded ? '▲ Thu gọn trận' : `▼ Xem ${recentMatches.length} trận`}
                </button>
                <button type="button" class="btn-sm btn-danger" data-td-remove-id="${escapeHtml(key)}" data-td-remove-name="${escapeHtml(p.riotId)}" ${local.watchlistBusy ? 'disabled' : ''}>
                  ✕
                </button>
              </div>
            </div>

            ${
              topComps.length || sigItems.length
                ? `<div class="td-player-summary-strip">
                    ${
                      topComps.length
                        ? `<div class="flex-row" style="gap:5px;flex-wrap:wrap;">
                            <span class="muted" style="font-size:11.5px;">Hay chơi:</span>
                            ${topComps.map((tc) => `<span class="td-mono-chip">${escapeHtml(tc.name)} (${tc.count})</span>`).join('')}
                          </div>`
                        : ''
                    }
                    ${
                      sigItems.length
                        ? `<div class="flex-row" style="gap:4px;align-items:center;">
                            <span class="muted" style="font-size:11.5px;">Đồ tủ:</span>
                            ${sigItems.map((it) => `<img class="td-comp-item" src="${escapeHtml(iconUrl(it.iconPath, it.name))}" alt="${escapeHtml(it.name)}" ${tipAttrs('item', it.apiName)} />`).join('')}
                          </div>`
                        : ''
                    }
                  </div>`
                : ''
            }

            ${
              expanded
                ? `<div class="td-matches-list">
                    ${
                      recentMatches.length
                        ? recentMatches
                            .map((m) => {
                              const hasGuide = m.matchedCompId && compIdSet.has(m.matchedCompId);
                              return `
                                <div class="td-match-row">
                                  <div class="td-match-meta">
                                    <span class="td-rank-badge ${placementClass(m.placement)}">Top ${m.placement}</span>
                                    <div>
                                      <div style="font-weight:700;font-size:13px;color:#f8fafc;">${escapeHtml(m.compName || 'Đội hình linh hoạt')}</div>
                                      <div class="muted" style="font-size:11.5px;">
                                        Cấp ${m.level || 8}${(m.lastRoundLabel || m.roundLabel) && (m.lastRoundLabel || m.roundLabel) !== '—' ? ` • Vòng ${escapeHtml(m.lastRoundLabel || m.roundLabel)}` : ''}
                                        ${m.avgLobbyRating ? ` • Lobby ${escapeHtml(m.avgLobbyRating)}` : ''}
                                        ${m.createdAt || m.gameDatetime ? ` • ${escapeHtml(formatTimeAgo(m.createdAt || new Date(m.gameDatetime).toISOString()))}` : ''}
                                      </div>
                                    </div>
                                  </div>
                                  <div class="td-match-units">
                                    ${(m.units || []).slice(0, 10).map((u) => renderUnitPill(u)).join('')}
                                  </div>
                                  ${
                                    hasGuide
                                      ? `<button type="button" class="btn-sm btn-cyan" data-td-open-comp="${escapeHtml(m.matchedCompId)}" style="flex-shrink:0;">Giáo án</button>`
                                      : ''
                                  }
                                </div>
                              `;
                            })
                            .join('')
                        : `<div class="muted" style="padding:10px;">Chưa có lịch sử trận gần đây.</div>`
                    }
                  </div>`
                : ''
            }
          </article>
        `;
      })
      .join('');

    return `${formHtml}<div class="stack-md">${cardsHtml}</div>`;
  }

  function bindEvents(root) {
    document.getElementById('tdRefreshAllBtn')?.addEventListener('click', () => refreshRadar(null));

    root.querySelectorAll('[data-td-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.mode = btn.dataset.tdMode;
        render();
      });
    });

    root.querySelectorAll('[data-td-region]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.radarRegion = btn.dataset.tdRegion;
        render();
      });
    });

    document.getElementById('tdRadarDays')?.addEventListener('change', (e) => {
      local.radarDays = Number(e.target.value) || 2;
    });

    document.getElementById('tdRefreshRegionBtn')?.addEventListener('click', () => {
      refreshRadar(local.radarRegion);
    });

    root.querySelectorAll('[data-td-open-comp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.TFT_HUB.state.focusedCompId = btn.dataset.tdOpenComp;
        H().switchTab('meta');
      });
    });

    root.querySelectorAll('[data-td-follow-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        addOrSyncPlayer(btn.dataset.tdFollowId, btn.dataset.tdFollowRegion, true);
      });
    });

    // Augments view events
    const augSearch = document.getElementById('tdAugSearch');
    if (augSearch) {
      augSearch.addEventListener('input', (e) => {
        const val = e.target.value;
        const pos = e.target.selectionStart;
        local.augSearch = val;
        render();
        const nextInput = document.getElementById('tdAugSearch');
        if (nextInput) {
          nextInput.focus();
          try { nextInput.setSelectionRange(pos, pos); } catch {}
        }
      });
    }
    root.querySelectorAll('[data-td-aug-rarity]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.augRarity = btn.dataset.tdAugRarity;
        render();
      });
    });

    // Watchlist view events
    const watchInput = document.getElementById('tdWatchRiotId');
    if (watchInput) {
      watchInput.addEventListener('input', (e) => {
        local.watchlistRiotId = e.target.value;
      });
    }
    document.getElementById('tdWatchRegion')?.addEventListener('change', (e) => {
      local.watchlistRegion = e.target.value;
    });
    document.getElementById('tdWatchCount')?.addEventListener('change', (e) => {
      local.watchlistCount = Number(e.target.value) || 15;
    });
    document.getElementById('tdWatchForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      addOrSyncPlayer(local.watchlistRiotId, local.watchlistRegion, true);
    });
    document.getElementById('tdSyncAllWatchBtn')?.addEventListener('click', () => syncAllPlayers());

    root.querySelectorAll('[data-td-sync-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        addOrSyncPlayer(btn.dataset.tdSyncId, btn.dataset.tdSyncRegion, false);
      });
    });
    root.querySelectorAll('[data-td-toggle-player]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.tdTogglePlayer;
        if (local.expandedPlayers.has(key)) local.expandedPlayers.delete(key);
        else local.expandedPlayers.add(key);
        render();
      });
    });
    root.querySelectorAll('[data-td-remove-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        removePlayer(btn.dataset.tdRemoveId, btn.dataset.tdRemoveName);
      });
    });
  }

  function render() {
    const root = document.getElementById('tab-thachdau');
    if (!root) return;

    if (!local.loaded && !local.loadingState) {
      root.innerHTML = `<div class="card" style="padding:36px;text-align:center;"><span class="muted">⏳ Đang tải dữ liệu Thách Đấu công khai...</span></div>`;
      loadChallengerState(true);
      return;
    }

    const bodyHtml =
      local.mode === 'augments'
        ? renderAugmentsView()
        : local.mode === 'watchlist'
          ? renderWatchlistView()
          : renderRadarView();

    root.innerHTML = `<div class="stack-md">${renderHeader()}${bodyHtml}</div>`;
    bindEvents(root);
  }

  window.TFT_HUB.tabs.thachdau = { render };
})();
