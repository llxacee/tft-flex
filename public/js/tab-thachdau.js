(() => {
  const RADAR_REGIONS = [
    { id: 'VN2', label: 'VN2 — Việt Nam' },
    { id: 'KR', label: 'KR — Hàn Quốc' },
    { id: 'NA1', label: 'NA1 — Bắc Mỹ' },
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

  const local = {
    mode: 'radar', // 'radar' | 'watchlist'
    radarRegion: 'VN2',
    topCount: 15,
    windowHours: 48,
    matchesPerPlayer: 6,
    watchlistRegion: 'VN2',
    watchlistCount: 15,
    watchlistRiotId: '',
    expandedPlayers: new Set(),
    loaded: false,
    loadingState: false,
    keySaving: false,
    watchlistBusy: false,
    pollTimer: null,
    state: {
      updatedAt: null,
      patch: '',
      radarByRegion: {},
      watchlist: [],
      cachedMatchCount: 0,
      hasRiotKey: false,
      maskedRiotKey: '',
      isWebFallback: false,
      keyStatus: {
        status: 'unknown',
        message: 'Đang kiểm tra...',
        lastCheckedAt: null,
        retryAfterSec: 0,
      },
      scanJob: {
        running: false,
        region: '',
        progress: null,
        lastError: '',
      },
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

  function avpBadgeClass(avp) {
    const n = Number(avp);
    if (!Number.isFinite(n) || n <= 0) return 'td-avp-neutral';
    if (n <= 4.0) return 'td-avp-good';
    if (n <= 4.4) return 'td-avp-cyan';
    return 'td-avp-warn';
  }

  function placementBadgeClass(rank) {
    const n = Number(rank) || 8;
    if (n === 1) return 'td-rank-1';
    if (n <= 4) return 'td-rank-top4';
    return 'td-rank-bot4';
  }

  function getKeyBadgeMeta(keyStatus, hasRiotKey) {
    const st = keyStatus?.status || (hasRiotKey ? 'unknown' : 'missing');
    if (st === 'valid') {
      return { cls: 'td-key-valid', icon: '🟢', label: 'Còn hạn' };
    }
    if (st === 'expired') {
      return { cls: 'td-key-expired', icon: '🔴', label: 'Hết hạn (401/403)' };
    }
    if (st === 'rate_limited') {
      return { cls: 'td-key-warn', icon: '🟡', label: 'Rate limit (429)' };
    }
    if (st === 'missing') {
      return { cls: 'td-key-missing', icon: '⚪', label: 'Chưa có key' };
    }
    return { cls: 'td-key-unknown', icon: '🔵', label: hasRiotKey ? 'Chưa kiểm tra' : 'Chưa có key' };
  }

  function stopStatusPolling() {
    if (local.pollTimer) {
      clearTimeout(local.pollTimer);
      local.pollTimer = null;
    }
  }

  function scheduleStatusPolling() {
    stopStatusPolling();
    if (!local.state.scanJob?.running) return;
    local.pollTimer = setTimeout(async () => {
      try {
        const res = await H().apiJson('/api/challenger/status');
        local.state.scanJob = res.scanJob || { running: false };
        if (res.keyStatus) local.state.keyStatus = res.keyStatus;
        if (typeof res.cachedMatchCount === 'number') {
          local.state.cachedMatchCount = res.cachedMatchCount;
        }

        if (local.state.scanJob.running) {
          render();
          scheduleStatusPolling();
        } else {
          const wasCancelled = Boolean(local.state.scanJob.cancelled || local.state.scanJob.progress?.stage === 'cancelled');
          const lastErr = local.state.scanJob.lastError;
          await loadChallengerState(true);
          if (lastErr) {
            H().showToast(lastErr, 'danger');
          } else if (wasCancelled) {
            H().showToast('Đã dừng quét Radar. Các trận đã tải vẫn được lưu trong cache.', 'info');
          } else {
            H().showToast('Đã hoàn tất quét Radar Thách Đấu!', 'good');
          }
        }
      } catch {
        stopStatusPolling();
      }
    }, 1200);
  }

  async function loadChallengerState(forceRender = true) {
    if (local.loadingState) return;
    local.loadingState = true;
    try {
      const data = await H().apiJson('/api/challenger/state');
      local.state = {
        ...local.state,
        ...data,
        radarByRegion: data.radarByRegion || {},
        watchlist: Array.isArray(data.watchlist) ? data.watchlist : [],
        scanJob: data.scanJob || { running: false, progress: null },
      };
      local.loaded = true;

      if (!local.state.radarByRegion[local.radarRegion]) {
        const available = Object.keys(local.state.radarByRegion).find(
          (r) => (local.state.radarByRegion[r]?.matchesAnalyzed || 0) > 0
        );
        if (available) local.radarRegion = available;
      }

      if (local.state.scanJob?.running) {
        scheduleStatusPolling();
      } else {
        stopStatusPolling();
      }
    } catch (err) {
      H().showToast(err.message || 'Không tải được dữ liệu Tab Thách Đấu.', 'danger');
    } finally {
      local.loadingState = false;
      if (forceRender && window.TFT_HUB.state.activeTab === 'thachdau') {
        render();
      }
    }
  }

  function renderQuickKeyBar() {
    const { escapeHtml } = H();
    const s = local.state;
    const badge = getKeyBadgeMeta(s.keyStatus, s.hasRiotKey);
    const isWeb = Boolean(window.TFT_WEB_ADAPTER?.isWebMode || s.isWebFallback);
    const statusMsg = s.keyStatus?.message || '';

    return `
      <div class="card td-key-card">
        <div class="td-key-top">
          <div class="td-key-info">
            <div class="td-key-title-row">
              <span class="td-title-icon">👑</span>
              <strong>Tracking Thách Đấu</strong>
              <span class="td-key-badge ${badge.cls}">${badge.icon} ${escapeHtml(badge.label)}</span>
              ${s.maskedRiotKey ? `<span class="td-mono-chip">Key: ${escapeHtml(s.maskedRiotKey)}</span>` : ''}
              <span class="td-mono-chip" title="Số trận đã cache trên máy để không bao giờ tải lại trận cũ">💾 Cache: ${Number(s.cachedMatchCount) || 0} trận</span>
            </div>
            <div class="muted td-key-sub">
              ${escapeHtml(statusMsg)}
              ${s.updatedAt ? ` • Cập nhật gần nhất: <strong>${escapeHtml(formatTimeAgo(s.updatedAt))}</strong>` : ''}
            </div>
          </div>
          <form id="tdKeyForm" class="td-key-form">
            <input id="tdRiotKeyInput" type="password" placeholder="Dán nhanh Riot API Key (RGAPI-...)" autocomplete="off" />
            <button type="submit" class="btn-primary btn-sm" ${local.keySaving ? 'disabled' : ''}>
              ${local.keySaving ? 'Đang kiểm tra...' : 'Lưu & Kiểm tra'}
            </button>
          </form>
        </div>
        ${
          isWeb
            ? `<div class="td-web-banner">
                🌐 <strong>Chế độ Web:</strong> Mặc định hiển thị dữ liệu snapshot mới nhất từ <code>challenger-track.json</code> ngay cả khi key hết hạn. Khi dán Riot API Key cá nhân ở trên, bạn có thể bấm <strong>Quét Radar Top BXH</strong> trực tiếp ngay trên trình duyệt (tự chia nhỏ lượt gọi + lưu cache trên máy).
              </div>`
            : ''
        }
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
    const s = local.state;
    const radar = s.radarByRegion?.[local.radarRegion] || null;
    const scanJob = s.scanJob || {};
    const prog = scanJob.progress || {};
    const pct = prog.total > 0 ? Math.min(100, Math.round((Number(prog.done || 0) / prog.total) * 100)) : 8;
    const compsList = window.TFT_HUB.state.comps || [];
    const compIdSet = new Set(compsList.map((c) => c.id));
    const watchlistPuuids = new Set((s.watchlist || []).map((w) => w.puuid));

    const controlsHtml = `
      <div class="card td-controls-card">
        <div class="td-controls-row">
          <div class="td-field">
            <label>Máy chủ</label>
            <select id="tdRadarRegion">
              ${RADAR_REGIONS.map(
                (r) => `<option value="${r.id}" ${local.radarRegion === r.id ? 'selected' : ''}>${escapeHtml(r.label)}</option>`
              ).join('')}
            </select>
          </div>
          <div class="td-field">
            <label>Top BXH</label>
            <select id="tdRadarTopCount">
              <option value="15" ${local.topCount === 15 ? 'selected' : ''}>Top 15 Thách Đấu</option>
              <option value="20" ${local.topCount === 20 ? 'selected' : ''}>Top 20 Thách Đấu</option>
            </select>
          </div>
          <div class="td-field">
            <label>Khung giờ</label>
            <select id="tdRadarHours">
              <option value="24" ${local.windowHours === 24 ? 'selected' : ''}>24 giờ gần đây</option>
              <option value="48" ${local.windowHours === 48 ? 'selected' : ''}>48 giờ gần đây</option>
            </select>
          </div>
          <div class="td-field">
            <label>Số trận / người</label>
            <select id="tdRadarPerPlayer">
              <option value="5" ${local.matchesPerPlayer === 5 ? 'selected' : ''}>5 trận</option>
              <option value="6" ${local.matchesPerPlayer === 6 ? 'selected' : ''}>6 trận</option>
              <option value="8" ${local.matchesPerPlayer === 8 ? 'selected' : ''}>8 trận</option>
            </select>
          </div>
          <div class="td-field td-field-action">
            <button id="btnRunRadarScan" type="button" class="btn-primary" ${scanJob.running ? 'disabled' : ''}>
              ${scanJob.running ? '⏳ Đang quét Radar...' : '📡 Quét Radar Top BXH'}
            </button>
          </div>
        </div>
        <div class="muted" style="font-size:12px;margin-top:6px;">
          Bộ điều tiết tốc độ tự động (~1.3s/request) + bỏ qua trận đã có trong cache local để tránh lỗi 429 và tối ưu hạn mức Riot Development Key.
        </div>
        ${
          scanJob.running
            ? `<div class="td-progress-wrap">
                <div class="flex-between" style="font-size:12.5px;margin-bottom:5px;gap:8px;flex-wrap:wrap;">
                  <span>${escapeHtml(prog.message || 'Đang đồng bộ dữ liệu từ Riot...')}</span>
                  <div class="flex-row" style="gap:6px;">
                    <span class="td-mono-chip">API: ${Number(prog.apiCalls || 0)} • Cache hit: ${Number(prog.cachedHits || 0)}</span>
                    ${
                      window.TFT_WEB_ADAPTER?.isWebMode || s.isWebFallback
                        ? `<button id="btnStopRadarScan" type="button" class="btn-sm btn-danger" ${scanJob.cancelled ? 'disabled' : ''}>■ Dừng quét</button>`
                        : ''
                    }
                  </div>
                </div>
                <div class="td-progress-track">
                  <div class="td-progress-fill" style="width:${pct}%"></div>
                </div>
              </div>`
            : ''
        }
      </div>
    `;

    if (!radar || !radar.matchesAnalyzed) {
      return `
        ${controlsHtml}
        <div class="card td-empty-state">
          <div style="font-size:28px;margin-bottom:6px;">📡</div>
          <div style="font-weight:700;font-size:15px;">Chưa có dữ liệu Radar cho máy chủ ${escapeHtml(local.radarRegion)}</div>
          <div class="muted" style="max-width:540px;margin:6px auto 0;">
            Nhập Riot API Key ở thanh phía trên (nếu chưa có) rồi bấm <strong>Quét Radar Top BXH</strong> để tổng hợp đội hình, trang bị và lõi mạnh nhất 24–48h gần đây.
          </div>
        </div>
      `;
    }

    const statsBarHtml = `
      <div class="td-summary-grid">
        <div class="card td-stat-box">
          <div class="muted">Tuyển thủ quét</div>
          <div class="td-stat-val">${Number(radar.playersScanned) || 0} <span class="td-stat-sub">(${escapeHtml(radar.region)})</span></div>
        </div>
        <div class="card td-stat-box">
          <div class="muted">Trận đã phân tích</div>
          <div class="td-stat-val">${Number(radar.matchesAnalyzed) || 0}</div>
        </div>
        <div class="card td-stat-box">
          <div class="muted">Bàn cờ Top BXH</div>
          <div class="td-stat-val">${Number(radar.boardsAnalyzed) || 0}</div>
        </div>
        <div class="card td-stat-box">
          <div class="muted">Thời điểm quét</div>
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
                  (tr) =>
                    `<span class="td-trait-pill" ${tipAttrs('trait', tr.apiName)}>
                      ${tr.iconPath ? `<img src="${escapeHtml(iconUrl(tr.iconPath, tr.name))}" alt="" />` : ''}
                      ${tr.avgUnits ? `${tr.avgUnits} ` : ''}${escapeHtml(tr.name)}
                    </span>`
                )
                .join('');
              const unitsHtml = (c.coreUnits || [])
                .map(
                  (u) =>
                    `<div class="td-core-unit ${u.isCarry ? 'is-carry' : ''}" ${tipAttrs('champion', u.apiName)}>
                      <div class="td-unit-avatar ${costClass(u.cost)}">
                        <img src="${escapeHtml(iconUrl(u.iconPath, u.name))}" alt="${escapeHtml(u.name)}" />
                      </div>
                      <span class="td-core-unit-name">${escapeHtml(u.name)}</span>
                    </div>`
                )
                .join('');
              const itemsHtml = (c.topItems || [])
                .map(
                  (it) =>
                    `<img class="td-comp-item-icon" src="${escapeHtml(iconUrl(it.iconPath, it.name))}" alt="${escapeHtml(it.name)}" ${tipAttrs('item', it.apiName)} />`
                )
                .join('');

              return `
                <div class="card td-comp-card">
                  <div class="flex-between" style="gap:8px;align-items:flex-start;">
                    <div>
                      <div class="td-comp-title">${escapeHtml(c.name)}</div>
                      <div class="td-comp-traits">${traitsHtml}</div>
                    </div>
                    <div class="td-metrics-pills">
                      <span class="td-avp-pill ${avpBadgeClass(c.avp)}">AVP ${c.avp}</span>
                      <span class="td-rate-pill">Top 4: ${c.top4Rate}%</span>
                      <span class="td-rate-pill">Win: ${c.winRate}%</span>
                      <span class="td-rate-pill">${c.count} trận</span>
                    </div>
                  </div>
                  <div class="td-core-units-row">${unitsHtml}</div>
                  <div class="flex-between" style="margin-top:8px;">
                    <div class="flex-row" style="gap:6px;">
                      <span class="muted" style="font-size:12px;">Đồ hay lắp:</span>
                      <div class="flex-row" style="gap:4px;">${itemsHtml || '<span class="muted">—</span>'}</div>
                    </div>
                    ${
                      hasGuide
                        ? `<button type="button" class="btn-sm btn-cyan td-open-comp-btn" data-comp-id="${escapeHtml(c.compId)}">Mở Giáo Án</button>`
                        : ''
                    }
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>`
      : '<div class="card muted">Chưa đủ dữ liệu tổng hợp đội hình.</div>';

    const itemsHtml = (radar.topItems || []).length
      ? `<div class="td-rank-list">
          ${radar.topItems
            .slice(0, 12)
            .map(
              (it, idx) => `
              <div class="td-rank-item" ${tipAttrs('item', it.apiName)}>
                <span class="td-rank-idx">#${idx + 1}</span>
                <img class="td-rank-icon" src="${escapeHtml(iconUrl(it.iconPath, it.name))}" alt="${escapeHtml(it.name)}" />
                <div class="td-rank-name">${escapeHtml(it.name)}</div>
                <div class="td-rank-stats">
                  <span class="td-avp-pill ${avpBadgeClass(it.avp)}">${it.avp}</span>
                  <span class="muted">${it.top4Rate}% T4 • ${it.count}x</span>
                </div>
              </div>`
            )
            .join('')}
        </div>`
      : '<div class="muted">Chưa có thống kê trang bị.</div>';

    const augsHtml = (radar.topAugments || []).length
      ? `<div class="td-rank-list">
          ${radar.topAugments
            .slice(0, 12)
            .map(
              (aug, idx) => `
              <div class="td-rank-item" ${tipAttrs('augment', aug.apiName)}>
                <span class="td-rank-idx">#${idx + 1}</span>
                <img class="td-rank-icon" src="${escapeHtml(iconUrl(aug.iconPath, aug.name))}" alt="${escapeHtml(aug.name)}" />
                <div class="td-rank-name">
                  ${escapeHtml(aug.name)}
                  ${aug.rarityVi ? `<span class="muted" style="font-size:11px;">(${escapeHtml(aug.rarityVi)})</span>` : ''}
                </div>
                <div class="td-rank-stats">
                  <span class="td-avp-pill ${avpBadgeClass(aug.avp)}">${aug.avp}</span>
                  <span class="muted">${aug.top4Rate}% T4 • ${aug.count}x</span>
                </div>
              </div>`
            )
            .join('')}
        </div>`
      : '<div class="muted" style="font-size:12.5px;">Riot Match API mùa hiện tại chưa trả mảng augments trong dữ liệu trận đấu.</div>';

    const playersHtml = (radar.topPlayers || []).length
      ? `<div class="card">
          <div class="flex-between" style="margin-bottom:10px;">
            <h3 style="margin:0;">🏆 Top ${radar.topPlayers.length} BXH Cao Nhất vừa quét (${escapeHtml(radar.region)})</h3>
            <span class="muted" style="font-size:12px;">Bấm "+ Theo dõi" để đưa thẳng vào Watchlist</span>
          </div>
          <div class="td-players-table-wrap">
            <table class="td-players-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Riot ID</th>
                  <th>Bậc Rank</th>
                  <th>Điểm LP</th>
                  <th>Thắng / Thua</th>
                  <th>Trận trong ${radar.windowHours}h</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                ${radar.topPlayers
                  .map((p) => {
                    const hasName = p.riotId && p.riotId.includes('#');
                    const alreadyWatched = watchlistPuuids.has(p.puuid);
                    const tierLabel = p.tierVi || (p.tier === 'GRANDMASTER' ? 'Đại Cao Thủ' : p.tier === 'MASTER' ? 'Cao Thủ' : p.tier === 'DIAMOND' ? 'Kim Cương' : 'Thách Đấu');
                    return `
                      <tr>
                        <td><strong>#${p.rankIndex}</strong></td>
                        <td><strong>${escapeHtml(p.riotId)}</strong></td>
                        <td><span class="td-rate-pill">${escapeHtml(tierLabel)}</span></td>
                        <td class="td-mono">${Number(p.lp) || 0} LP</td>
                        <td class="td-mono">${Number(p.wins) || 0}W / ${Number(p.losses) || 0}L</td>
                        <td class="td-mono">${Number(p.gamesInWindow) || 0}</td>
                        <td style="text-align:right;">
                          ${
                            alreadyWatched
                              ? '<span class="td-watched-tag">✓ Đang theo dõi</span>'
                              : hasName
                                ? `<button type="button" class="btn-sm btn-cyan td-follow-top-btn" data-riot-id="${escapeHtml(p.riotId)}" data-region="${escapeHtml(radar.region)}">+ Theo dõi</button>`
                                : '<span class="muted">—</span>'
                          }
                        </td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>`
      : '';

    return `
      ${controlsHtml}
      ${statsBarHtml}
      <div class="td-section-head">
        <h3>🔥 Top Đội Hình Leo Rank Mạnh Nhất</h3>
      </div>
      ${compsHtml}
      <div class="grid-2 td-two-col">
        <div class="card">
          <h3 style="margin:0 0 10px 0;">⚔️ Top Trang Bị Được Lắp Nhiều</h3>
          ${itemsHtml}
        </div>
        <div class="card">
          <h3 style="margin:0 0 10px 0;">✨ Top Lõi Công Nghệ</h3>
          ${augsHtml}
        </div>
      </div>
      ${playersHtml}
    `;
  }

  function renderWatchlistView() {
    const { escapeHtml, iconUrl, tipAttrs } = H();
    const list = local.state.watchlist || [];

    const formHtml = `
      <div class="card td-controls-card">
        <form id="tdWatchlistAddForm" class="td-controls-row">
          <div class="td-field" style="flex:1.6;min-width:210px;">
            <label>Riot ID (GameName#TagLine)</label>
            <input id="tdWatchRiotId" type="text" value="${escapeHtml(local.watchlistRiotId)}" placeholder="Ví dụ: Faker#VN2 hoặc Hide on bush#KR1" autocomplete="off" />
          </div>
          <div class="td-field">
            <label>Máy chủ</label>
            <select id="tdWatchRegion">
              ${WATCHLIST_REGIONS.map(
                (r) => `<option value="${r.id}" ${local.watchlistRegion === r.id ? 'selected' : ''}>${escapeHtml(r.label)}</option>`
              ).join('')}
            </select>
          </div>
          <div class="td-field">
            <label>Lịch sử kéo</label>
            <select id="tdWatchCount">
              <option value="10" ${local.watchlistCount === 10 ? 'selected' : ''}>10 trận gần nhất</option>
              <option value="15" ${local.watchlistCount === 15 ? 'selected' : ''}>15 trận gần nhất</option>
            </select>
          </div>
          <div class="td-field td-field-action" style="display:flex;flex-direction:row;gap:8px;align-items:flex-end;">
            <button type="submit" class="btn-primary" ${local.watchlistBusy ? 'disabled' : ''}>
              ${local.watchlistBusy ? '⏳ Đang kéo...' : '+ Theo dõi'}
            </button>
            ${
              list.length
                ? `<button id="btnSyncAllWatchlist" type="button" class="btn-cyan" ${local.watchlistBusy ? 'disabled' : ''}>↻ Cập nhật tất cả</button>`
                : ''
            }
          </div>
        </form>
      </div>
    `;

    if (!list.length) {
      return `
        ${formHtml}
        <div class="card td-empty-state">
          <div style="font-size:28px;margin-bottom:6px;">👀</div>
          <div style="font-weight:700;font-size:15px;">Watchlist chưa có tuyển thủ nào</div>
          <div class="muted" style="max-width:520px;margin:6px auto 0;">
            Nhập Riot ID dạng <code>GameName#TagLine</code> bên trên hoặc bấm <strong>+ Theo dõi</strong> từ bảng Radar Top BXH để xem AVP, Top 4%, bài đánh nhiều nhất và lịch sử 10–15 trận gần nhất.
          </div>
        </div>
      `;
    }

    const cardsHtml = list
      .map((p) => {
        const stats = p.stats || {};
        const isExpanded = local.expandedPlayers.has(p.id);
        const favCompsHtml = (stats.favoriteComps || [])
          .map(
            (fc) => `
            <span class="td-fav-comp-chip">
              <strong>${escapeHtml(fc.name)}</strong>
              <span class="muted">${fc.count} trận • AVP ${fc.avp}</span>
            </span>`
          )
          .join('');

        const matchesHtml = isExpanded
          ? `<div class="td-match-list">
              ${(p.recentMatches || [])
                .map((m) => {
                  const traitsHtml = (m.traits || [])
                    .slice(0, 4)
                    .map(
                      (tr) =>
                        `<span class="td-trait-pill" ${tipAttrs('trait', tr.apiName)}>${tr.numUnits} ${escapeHtml(tr.name)}</span>`
                    )
                    .join('');
                  const unitsHtml = (m.units || []).map(renderUnitPill).join('');
                  const augsHtml = (m.augments || []).length
                    ? `<div class="td-match-augs">
                        ${m.augments
                          .map(
                            (a) =>
                              `<span class="td-aug-chip" ${tipAttrs('augment', a.apiName)}>
                                ${a.iconPath ? `<img src="${escapeHtml(iconUrl(a.iconPath, a.name))}" alt="" />` : ''}
                                ${escapeHtml(a.name)}
                              </span>`
                          )
                          .join('')}
                      </div>`
                    : '';
                  return `
                    <div class="td-match-row">
                      <div class="td-match-head">
                        <div class="flex-row" style="gap:8px;flex-wrap:wrap;">
                          <span class="td-rank-pill ${placementBadgeClass(m.placement)}">#${m.placement}</span>
                          <strong style="font-size:14px;">${escapeHtml(m.compName || 'Đội hình tự do')}</strong>
                          <span class="muted" style="font-size:12px;">${escapeHtml(m.mode || 'Rank')} • Cấp ${m.level}${m.lastRoundLabel ? ` • Vòng ${escapeHtml(m.lastRoundLabel)}` : ''}</span>
                        </div>
                        <span class="muted" style="font-size:12px;">${escapeHtml(formatTimeAgo(m.gameDatetime))}</span>
                      </div>
                      <div class="td-match-traits">${traitsHtml}</div>
                      ${augsHtml}
                      <div class="td-match-units">${unitsHtml}</div>
                    </div>
                  `;
                })
                .join('')}
            </div>`
          : '';

        return `
          <div class="card td-watch-card">
            <div class="td-watch-header">
              <div>
                <div class="flex-row" style="gap:8px;flex-wrap:wrap;">
                  <strong style="font-size:16px;">${escapeHtml(p.riotId)}</strong>
                  <span class="td-region-badge">${escapeHtml(p.region)}</span>
                  <span class="riot-badge">${escapeHtml(p.rankText || 'Chưa xếp hạng')}</span>
                </div>
                <div class="muted" style="font-size:12px;margin-top:4px;">
                  Đồng bộ gần nhất: ${escapeHtml(formatTimeAgo(p.lastSyncedAt))} • ${Number(stats.games || 0)} trận gần đây
                </div>
              </div>
              <div class="flex-row" style="gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn-sm btn-cyan td-watch-sync-btn" data-riot-id="${escapeHtml(p.riotId)}" data-region="${escapeHtml(p.region)}" ${local.watchlistBusy ? 'disabled' : ''}>↻ Đồng bộ</button>
                <button type="button" class="btn-sm td-watch-toggle-btn" data-player-id="${escapeHtml(p.id)}">
                  ${isExpanded ? '▲ Thu gọn trận' : `▼ Xem ${(p.recentMatches || []).length} trận`}
                </button>
                <button type="button" class="btn-sm btn-danger td-watch-del-btn" data-player-id="${escapeHtml(p.id)}">Xóa</button>
              </div>
            </div>

            <div class="td-watch-kpis">
              <div class="td-kpi-box">
                <span class="muted">AVP</span>
                <strong class="td-avp-text ${avpBadgeClass(stats.avp)}">${stats.avp ?? '—'}</strong>
              </div>
              <div class="td-kpi-box">
                <span class="muted">Top 4%</span>
                <strong>${stats.top4Rate ?? 0}%</strong>
              </div>
              <div class="td-kpi-box">
                <span class="muted">Top 1%</span>
                <strong>${stats.winRate ?? 0}%</strong>
              </div>
              <div class="td-kpi-box td-kpi-fav">
                <span class="muted">Bài đánh nhiều nhất</span>
                <div class="td-fav-comps-row">${favCompsHtml || '<span class="muted">—</span>'}</div>
              </div>
            </div>

            ${matchesHtml}
          </div>
        `;
      })
      .join('');

    return `${formHtml}<div class="stack-md">${cardsHtml}</div>`;
  }

  function bindEvents(root) {
    const keyForm = root.querySelector('#tdKeyForm');
    if (keyForm) {
      keyForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const keyInput = root.querySelector('#tdRiotKeyInput');
        const rawKey = keyInput ? keyInput.value.trim() : '';
        local.keySaving = true;
        render();
        try {
          const region = local.mode === 'radar' ? local.radarRegion : local.watchlistRegion;
          const res = await H().apiJson('/api/challenger/key', {
            method: 'POST',
            body: JSON.stringify({
              ...(rawKey ? { riotApiKey: rawKey } : {}),
              region,
            }),
          });
          local.state.keyStatus = res.keyStatus || local.state.keyStatus;
          if (typeof res.hasRiotKey === 'boolean') local.state.hasRiotKey = res.hasRiotKey;
          if (typeof res.maskedRiotKey === 'string') local.state.maskedRiotKey = res.maskedRiotKey;
          if (res.settings) {
            window.TFT_HUB.state.settings = res.settings;
          }
          if (res.ok) {
            H().showToast('Riot API Key hợp lệ và đã được lưu!', 'good');
          } else {
            H().showToast(res.keyStatus?.message || 'Riot API Key chưa hợp lệ.', 'danger');
          }
        } catch (err) {
          H().showToast(err.message || 'Không thể kiểm tra Riot API Key.', 'danger');
        } finally {
          local.keySaving = false;
          render();
        }
      });
    }

    root.querySelectorAll('.td-subtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.mode = btn.dataset.mode === 'watchlist' ? 'watchlist' : 'radar';
        render();
      });
    });

    const radarRegionEl = root.querySelector('#tdRadarRegion');
    if (radarRegionEl) {
      radarRegionEl.addEventListener('change', () => {
        local.radarRegion = radarRegionEl.value;
        render();
      });
    }
    const topCountEl = root.querySelector('#tdRadarTopCount');
    if (topCountEl) {
      topCountEl.addEventListener('change', () => {
        local.topCount = Number(topCountEl.value) || 15;
      });
    }
    const hoursEl = root.querySelector('#tdRadarHours');
    if (hoursEl) {
      hoursEl.addEventListener('change', () => {
        local.windowHours = Number(hoursEl.value) || 48;
      });
    }
    const perPlayerEl = root.querySelector('#tdRadarPerPlayer');
    if (perPlayerEl) {
      perPlayerEl.addEventListener('change', () => {
        local.matchesPerPlayer = Number(perPlayerEl.value) || 6;
      });
    }

    const scanBtn = root.querySelector('#btnRunRadarScan');
    if (scanBtn) {
      scanBtn.addEventListener('click', async () => {
        try {
          const res = await H().apiJson('/api/challenger/radar/scan', {
            method: 'POST',
            body: JSON.stringify({
              region: local.radarRegion,
              topCount: local.topCount,
              windowHours: local.windowHours,
              matchesPerPlayer: local.matchesPerPlayer,
            }),
          });
          if (res.async && res.scanJob) {
            local.state.scanJob = res.scanJob;
            render();
            scheduleStatusPolling();
          } else {
            await loadChallengerState(true);
            H().showToast('Đã quét xong Radar Thách Đấu!', 'good');
          }
        } catch (err) {
          H().showToast(err.message || 'Không thể bắt đầu quét Radar.', 'danger');
          if (/chưa nhập mã/i.test(String(err?.message || ''))) {
            root.querySelector('#tdRiotKeyInput')?.focus();
          }
        }
      });
    }

    const stopBtn = root.querySelector('#btnStopRadarScan');
    if (stopBtn) {
      stopBtn.addEventListener('click', async () => {
        stopBtn.disabled = true;
        try {
          const res = await H().apiJson('/api/challenger/radar/cancel', { method: 'POST' });
          if (res?.scanJob) local.state.scanJob = res.scanJob;
        } catch {
          // Ignore safely if backend does not support cancel
        }
      });
    }

    root.querySelectorAll('.td-open-comp-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const compId = btn.dataset.compId;
        if (!compId) return;
        window.TFT_HUB.state.focusedCompId = compId;
        H().switchTab('meta');
      });
    });

    root.querySelectorAll('.td-follow-top-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const riotId = btn.dataset.riotId;
        const region = btn.dataset.region || local.radarRegion;
        if (!riotId || local.watchlistBusy) return;
        local.watchlistBusy = true;
        local.mode = 'watchlist';
        local.watchlistRiotId = riotId;
        local.watchlistRegion = region;
        render();
        try {
          const res = await H().apiJson('/api/challenger/watchlist/add', {
            method: 'POST',
            timeoutMs: 90000,
            body: JSON.stringify({ riotId, region, count: local.watchlistCount }),
          });
          local.state.watchlist = res.watchlist || local.state.watchlist;
          if (res.keyStatus) local.state.keyStatus = res.keyStatus;
          if (typeof res.cachedMatchCount === 'number') local.state.cachedMatchCount = res.cachedMatchCount;
          if (res.player?.id) local.expandedPlayers.add(res.player.id);
          local.watchlistRiotId = '';
          H().showToast(`Đã thêm ${riotId} vào Watchlist!`, 'good');
        } catch (err) {
          H().showToast(err.message || 'Không thể theo dõi tuyển thủ này.', 'danger');
        } finally {
          local.watchlistBusy = false;
          render();
        }
      });
    });

    const watchInputEl = root.querySelector('#tdWatchRiotId');
    if (watchInputEl) {
      watchInputEl.addEventListener('input', () => {
        local.watchlistRiotId = watchInputEl.value;
      });
    }
    const watchRegionEl = root.querySelector('#tdWatchRegion');
    if (watchRegionEl) {
      watchRegionEl.addEventListener('change', () => {
        local.watchlistRegion = watchRegionEl.value;
      });
    }
    const watchCountEl = root.querySelector('#tdWatchCount');
    if (watchCountEl) {
      watchCountEl.addEventListener('change', () => {
        local.watchlistCount = Number(watchCountEl.value) || 15;
      });
    }

    const addForm = root.querySelector('#tdWatchlistAddForm');
    if (addForm) {
      addForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const riotId = String(local.watchlistRiotId || '').trim();
        if (!riotId) {
          H().showToast('Vui lòng nhập Riot ID dạng GameName#TagLine.', 'danger');
          return;
        }
        local.watchlistBusy = true;
        render();
        try {
          const res = await H().apiJson('/api/challenger/watchlist/add', {
            method: 'POST',
            timeoutMs: 90000,
            body: JSON.stringify({
              riotId,
              region: local.watchlistRegion,
              count: local.watchlistCount,
            }),
          });
          local.state.watchlist = res.watchlist || local.state.watchlist;
          if (res.keyStatus) local.state.keyStatus = res.keyStatus;
          if (typeof res.cachedMatchCount === 'number') local.state.cachedMatchCount = res.cachedMatchCount;
          if (res.player?.id) local.expandedPlayers.add(res.player.id);
          local.watchlistRiotId = '';
          H().showToast(`Đã thêm ${res.player?.riotId || riotId} vào Watchlist!`, 'good');
        } catch (err) {
          H().showToast(err.message || 'Không thể thêm tuyển thủ vào Watchlist.', 'danger');
        } finally {
          local.watchlistBusy = false;
          render();
        }
      });
    }

    const syncAllBtn = root.querySelector('#btnSyncAllWatchlist');
    if (syncAllBtn) {
      syncAllBtn.addEventListener('click', async () => {
        if (local.watchlistBusy) return;
        local.watchlistBusy = true;
        render();
        try {
          const res = await H().apiJson('/api/challenger/watchlist/sync', {
            method: 'POST',
            timeoutMs: 180000,
            body: JSON.stringify({ syncAll: true, count: local.watchlistCount }),
          });
          local.state.watchlist = res.watchlist || local.state.watchlist;
          if (res.keyStatus) local.state.keyStatus = res.keyStatus;
          H().showToast('Đã đồng bộ lại toàn bộ Watchlist!', 'good');
        } catch (err) {
          H().showToast(err.message || 'Không thể đồng bộ toàn bộ Watchlist.', 'danger');
        } finally {
          local.watchlistBusy = false;
          render();
        }
      });
    }

    root.querySelectorAll('.td-watch-sync-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const riotId = btn.dataset.riotId;
        const region = btn.dataset.region || 'VN2';
        if (!riotId || local.watchlistBusy) return;
        local.watchlistBusy = true;
        render();
        try {
          const res = await H().apiJson('/api/challenger/watchlist/sync', {
            method: 'POST',
            timeoutMs: 90000,
            body: JSON.stringify({ riotId, region, count: local.watchlistCount }),
          });
          local.state.watchlist = res.watchlist || local.state.watchlist;
          if (res.keyStatus) local.state.keyStatus = res.keyStatus;
          if (typeof res.cachedMatchCount === 'number') local.state.cachedMatchCount = res.cachedMatchCount;
          H().showToast(`Đã cập nhật ${riotId}!`, 'good');
        } catch (err) {
          H().showToast(err.message || 'Không thể đồng bộ tuyển thủ.', 'danger');
        } finally {
          local.watchlistBusy = false;
          render();
        }
      });
    });

    root.querySelectorAll('.td-watch-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.playerId;
        if (!id) return;
        if (local.expandedPlayers.has(id)) local.expandedPlayers.delete(id);
        else local.expandedPlayers.add(id);
        render();
      });
    });

    root.querySelectorAll('.td-watch-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.playerId;
        if (!id) return;
        try {
          const res = await H().apiJson(`/api/challenger/watchlist/${encodeURIComponent(id)}`, {
            method: 'DELETE',
          });
          local.state.watchlist = res.watchlist || local.state.watchlist.filter((w) => w.id !== id);
          local.expandedPlayers.delete(id);
          H().showToast('Đã xóa tuyển thủ khỏi Watchlist.', 'good');
          render();
        } catch (err) {
          H().showToast(err.message || 'Không thể xóa tuyển thủ.', 'danger');
        }
      });
    });
  }

  function render() {
    const root = document.getElementById('tab-thachdau');
    if (!root) return;

    if (!local.loaded && !local.loadingState) {
      loadChallengerState(true);
    }

    const watchCount = (local.state.watchlist || []).length;
    root.innerHTML = `
      <div class="stack-md td-shell">
        ${renderQuickKeyBar()}
        <div class="td-subtabs">
          <button type="button" class="td-subtab-btn ${local.mode === 'radar' ? 'active' : ''}" data-mode="radar">
            📡 Radar Top BXH (VN2 / KR / NA1)
          </button>
          <button type="button" class="td-subtab-btn ${local.mode === 'watchlist' ? 'active' : ''}" data-mode="watchlist">
            👀 Watchlist Tuyển Thủ (${watchCount})
          </button>
        </div>
        ${local.mode === 'radar' ? renderRadarView() : renderWatchlistView()}
      </div>
    `;

    bindEvents(root);
  }

  window.TFT_HUB.tabs.thachdau = { render };
})();
