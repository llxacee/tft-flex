(() => {
  const VALID_WIDGETS = new Set(['pinned-comp', 'carousel-items', 'loot-table']);
  const params = new URLSearchParams(window.location.search);
  const ACTIVE_WIDGET = VALID_WIDGETS.has(params.get('widget')) ? params.get('widget') : null;

  const SETTING_GROUPS = [
    {
      id: 'group-board',
      title: '1. Đội hình & trang bị',
      desc: 'Các widget theo dõi bài đã chốt và mảnh đồ cần nhặt.',
      items: [
        { key: 'pinnedBoard', label: 'Bảng đội hình đã ghim', desc: 'Thanh ngang mini dàn tướng + đồ chuẩn ở rìa màn hình' },
        { key: 'carouselGuide', label: 'Chọn đồ đi chợ (S/A/B)', desc: 'Thẻ gợi ý mảnh ưu tiên + đồ ghép + chủ lực cầm đồ' },
        { key: 'autoBenchItems', label: 'Tự đọc Tủ đồ & Đồ trên tướng', desc: 'Tự quét cả hàng chờ 2D lẫn đồ lắp dưới thanh máu xanh của tướng bạn' },
      ],
    },
    {
      id: 'group-choice',
      title: '2. Chọn lõi, kho đồ & nổ hũ',
      desc: 'Huy hiệu S/A/B/C tự động dán trực tiếp và bảng phần thưởng.',
      items: [
        { key: 'augmentTier', label: 'Hạng lõi nâng cấp khi chọn lõi', desc: 'Gắn badge S/A/B/C dưới từng thẻ 3 Lõi (tự ẩn khi thu gọn)' },
        { key: 'armoryTier', label: 'Hạng trang bị khi chọn kho đồ', desc: 'Gắn badge S/A/B/C góc trên trái từng ô Kho Vũ Khí' },
        { key: 'lootTable', label: 'Thẻ Quà Nổ Hũ', desc: 'Hiện bảng mốc thưởng & tỉ lệ % của Mùa 19' },
        { key: 'autoLootPopup', label: 'Tự bung Nổ Hũ theo Tộc Hệ', desc: 'Tự chuyển tab & mở Quà Nổ Hũ khi bật True Damage / Hyperpop / 8-Bit' },
      ],
    },
    {
      id: 'group-shop',
      title: '3. Cửa hàng & tướng',
      desc: 'Khoanh sáng tướng trong 5 ô Shop thuộc bài đã ghim.',
      items: [
        { key: 'shopHighlight', label: 'Viền sáng tướng trong cửa hàng', desc: 'Nổi bật tướng chủ lực / khung đội hình trên 5 ô Shop' },
        { key: 'starCue', label: 'Đánh dấu hiệu ứng nâng sao (2★/3★)', desc: 'Gắn dấu nâng sao khi ô Shop có hiệu ứng nâng cấp của Riot' },
      ],
    },
  ];

  const ui = {
    lootTables: null,
    activeLootTab: null,
    lootRange: 'all', // 'all' | 'low' | 'high'
    sse: null,
    initialized: false,
    modalOpen: false,
    lastCvStatus: null,
    lastRenderVersion: -1,
  };

  function postHostMessage(payload) {
    try {
      if (window.chrome?.webview?.postMessage) {
        window.chrome.webview.postMessage(payload);
        return true;
      }
    } catch {}
    return false;
  }

  function getSettings() {
    const def = window.TFT_PIVOT_CALC?.DEFAULT_OVERLAY_SETTINGS || {
      pinnedBoard: true,
      autoBenchItems: true,
      carouselGuide: true,
      augmentTier: true,
      armoryTier: true,
      lootTable: false,
      autoLootPopup: true,
      shopHighlight: true,
      starCue: true,
      lockHotkey: 'Alt+L',
      exclusiveFullscreenDetected: false,
    };
    const cur = window.TFT_HUB?.state?.liveState?.overlaySettings;
    return cur ? { ...def, ...cur } : { ...def };
  }

  async function ensureLootTables() {
    if (ui.lootTables && Array.isArray(ui.lootTables.tables) && ui.lootTables.tables.length) {
      return ui.lootTables;
    }
    try {
      const res = await window.TFT_HUB.helpers.apiJson('/api/loot-tables');
      if (res && Array.isArray(res.tables)) {
        ui.lootTables = res;
        if (!ui.activeLootTab && res.tables[0]) ui.activeLootTab = res.tables[0].id;
        return res;
      }
    } catch {}
    return { setName: 'TFT', tables: [] };
  }

  async function updateOverlaySetting(patch) {
    const curSnap = window.TFT_HUB.state.liveState || {};
    const curSettings = getSettings();
    const nextSettings = { ...curSettings, ...(patch.overlaySettings || {}) };
    if (/^f9$/i.test(String(nextSettings.lockHotkey || ''))) {
      nextSettings.lockHotkey = 'Alt+L';
      window.TFT_HUB.helpers.showToast('Không dùng phím F9 vì trùng phím khóa viền chuột TFT (đã giữ Alt+L).', 'warn');
    }

    const body = {
      ...(patch.opacity !== undefined ? { opacity: patch.opacity } : {}),
      ...(patch.resetLayout ? { resetLayout: true } : {}),
      ...(patch.widgetLayout ? { widgetLayout: patch.widgetLayout } : {}),
      overlaySettings: nextSettings,
    };

    try {
      const res = await window.TFT_HUB.helpers.apiJson('/api/hud/state', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (res?.hudState) {
        const merged = {
          ...curSnap,
          hudOpacity: res.hudState.opacity,
          hudPinned: res.hudState.pinned,
          overlaySettings: res.hudState.overlaySettings,
          widgetLayout: res.hudState.widgetLayout,
        };
        window.TFT_HUB.helpers.setLiveState(merged);
      }
      if (ACTIVE_WIDGET) renderWidget();
      if (ui.modalOpen) renderOverlaySettingsModal();
    } catch (err) {
      window.TFT_HUB.helpers.showToast(err?.message || 'Không lưu được cài đặt Overlay.', 'danger');
    }
  }

  function formatChanceLabel(chance) {
    if (chance === null || chance === undefined || Number.isNaN(Number(chance))) return '—';
    const num = Number(chance);
    if (num >= 100) return '100%';
    return `${num % 1 === 0 ? num.toFixed(0) : num.toFixed(1)}%`;
  }

  function buildLootContentHtml(data, { compact = false } = {}) {
    const { escapeHtml } = window.TFT_HUB.helpers;
    const tables = data?.tables || [];
    if (!tables.length) {
      return `<div class="muted" style="padding:14px;text-align:center;">Chưa có dữ liệu Quà Nổ Hũ cho mùa hiện tại.</div>`;
    }
    const active = tables.find((t) => t.id === ui.activeLootTab) || tables[0];
    ui.activeLootTab = active.id;

    const allTiers = Array.isArray(active.tiers) ? active.tiers : [];
    const showRangeTabs = compact && allTiers.length > 6;
    const mid = Math.ceil(allTiers.length / 2);
    const visibleTiers = !showRangeTabs || ui.lootRange === 'all'
      ? allTiers
      : ui.lootRange === 'high'
        ? allTiers.slice(mid)
        : allTiers.slice(0, mid);

    const rangeTabsHtml = showRangeTabs
      ? `<div class="ov-loot-tabs" style="margin-bottom:4px;gap:4px;">
          <button type="button" class="ov-loot-tab ${ui.lootRange === 'all' ? 'active' : ''}" data-ov-loot-range="all" style="font-size:10px;padding:2px 7px;">Tất cả (${allTiers.length})</button>
          <button type="button" class="ov-loot-tab ${ui.lootRange === 'low' ? 'active' : ''}" data-ov-loot-range="low" style="font-size:10px;padding:2px 7px;">Mốc đầu (1–${mid})</button>
          <button type="button" class="ov-loot-tab ${ui.lootRange === 'high' ? 'active' : ''}" data-ov-loot-range="high" style="font-size:10px;padding:2px 7px;">Mốc sau (${mid + 1}–${allTiers.length})</button>
        </div>`
      : '';

    return `
      <div class="ov-loot-tabs">
        ${tables
          .map(
            (t) => `<button type="button" class="ov-loot-tab ${t.id === active.id ? 'active' : ''}" data-ov-loot-tab="${escapeHtml(t.id)}">${escapeHtml(t.name.split('—')[0].trim())}</button>`
          )
          .join('')}
      </div>
      ${rangeTabsHtml}
      <div class="ov-loot-meta">
        <strong style="color:#fde047;">${escapeHtml(active.name)}</strong>
        ${!compact ? `<div class="muted" style="font-size:11.5px;margin-top:2px;">${escapeHtml(active.mechanic || '')}</div>` : ''}
      </div>
      <div class="ov-loot-tiers ${compact ? 'is-compact' : ''}">
        ${visibleTiers
          .map(
            (tier) => `
          <div class="ov-loot-tier">
            <div class="ov-loot-tier-head">
              <span class="ov-loot-code">${escapeHtml(tier.code)}</span>
              <span class="ov-loot-thresh">${escapeHtml(tier.threshold)}</span>
              <span class="ov-loot-val">${escapeHtml(tier.approxValue || '')}</span>
            </div>
            <div class="ov-loot-rewards">
              ${(tier.rewards || [])
                .map(
                  (r) => `
                <div class="ov-loot-reward-row">
                  <span>${escapeHtml(r.label)}</span>
                  <strong class="ov-loot-chance">${formatChanceLabel(r.chance)}</strong>
                </div>
              `
                )
                .join('')}
            </div>
            ${tier.note && !compact ? `<div class="ov-loot-note">${escapeHtml(tier.note)}</div>` : ''}
          </div>
        `
          )
          .join('')}
      </div>
      ${data.disclaimer && !compact ? `<div class="muted" style="font-size:10.5px;margin-top:6px;">ℹ️ ${escapeHtml(data.disclaimer)}</div>` : ''}
    `;
  }

  async function openLootDrawerModal() {
    const data = await ensureLootTables();
    const { openModal } = window.TFT_HUB.helpers;
    const renderInside = () => {
      openModal(`
        <div class="stack-sm ov-loot-modal">
          <div class="flex-between">
            <div>
              <h3 style="margin:0;font-family:var(--font-display,'Chakra Petch',sans-serif);">🎁 Bảng Quà Nổ Hũ — ${window.TFT_HUB.helpers.escapeHtml(data.setName || 'TFT')}</h3>
              <div class="muted" style="font-size:12px;">Tra nhanh mốc phần thưởng không cần Alt-Tab</div>
            </div>
            <div class="flex-row" style="gap:6px;">
              <button type="button" class="btn-sm btn-cyan" id="ovPinLootWidget">${getSettings().lootTable ? '✓ Đang bật trên Overlay' : '📌 Hiện thẻ trên Overlay'}</button>
              <button type="button" class="btn-sm" id="ovCloseModalBtn">Đóng</button>
            </div>
          </div>
          ${buildLootContentHtml(data, { compact: false })}
        </div>
      `);
      document.getElementById('ovCloseModalBtn')?.addEventListener('click', () => window.TFT_HUB.helpers.closeModal());
      document.getElementById('ovPinLootWidget')?.addEventListener('click', async () => {
        await updateOverlaySetting({ overlaySettings: { lootTable: !getSettings().lootTable } });
        renderInside();
      });
      document.querySelectorAll('#appModalBox [data-ov-loot-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.activeLootTab = btn.dataset.ovLootTab;
          renderInside();
        });
      });
    };
    renderInside();
  }

  // Live Simulator helpers (dùng dữ liệu thật của mùa hiện tại để test SSE + Phase 2)
  function pickSampleFromList(list, count, preferredIds = []) {
    const out = [];
    const seen = new Set();
    for (const id of preferredIds) {
      const hit = list.find((x) => x.apiName === id);
      if (hit && !seen.has(hit.apiName)) {
        seen.add(hit.apiName);
        out.push(hit);
        if (out.length >= count) return out;
      }
    }
    const pool = list.filter((x) => !seen.has(x.apiName));
    while (out.length < count && pool.length > 0) {
      const idx = Math.floor(Math.random() * pool.length);
      out.push(pool.splice(idx, 1)[0]);
    }
    return out;
  }

  async function triggerSimulator(kind) {
    const gd = window.TFT_HUB.state.gameData || {};
    const comps = window.TFT_HUB.state.comps || [];
    const pinnedId = window.TFT_HUB.state.liveState?.pinnedCompId;
    const pinnedComp = comps.find((c) => c.id === pinnedId) || comps[0] || null;

    let payload;
    if (kind === 'augments') {
      const picks = pickSampleFromList(gd.augments || [], 3, pinnedComp?.angleTriggers?.augments || []);
      payload = {
        type: 'augments',
        visible: true,
        cards: picks.map((a, idx) => ({ idx, augApi: a.apiName, rarity: a.rarity || '' })),
      };
    } else if (kind === 'armory') {
      const pool = [...(gd.components || []), ...(gd.artifacts || []).slice(0, 6)];
      const picks = pickSampleFromList(pool, 4, pinnedComp?.angleTriggers?.components || []);
      payload = {
        type: 'armory',
        visible: true,
        items: picks.map((it, idx) => ({ idx, itemApi: it.apiName })),
      };
    } else if (kind === 'shop') {
      const preferred = [...(pinnedComp?.carries || []), ...((pinnedComp?.board || []).map((u) => u.championApiName))];
      const picks = pickSampleFromList(gd.champions || [], 5, preferred.slice(0, 2));
      payload = {
        type: 'shop',
        visible: true,
        slots: picks.map((c, idx) => ({
          idx,
          champApi: c.apiName,
          cost: Number(c.cost || 1),
          starCue: idx === 0,
        })),
      };
    } else if (kind === 'bench') {
      const compPicks = pickSampleFromList(gd.components || [], 3, pinnedComp?.angleTriggers?.components || []);
      const fullPicks = pickSampleFromList(gd.completedItems || [], 2, pinnedComp?.bisItems || []);
      const picks = [...compPicks, ...fullPicks];
      payload = {
        type: 'bench',
        visible: true,
        occupiedCol0: picks.length,
        slots: picks.map((it, idx) => ({ col: 0, row: idx, itemApi: it.apiName })),
        items: picks.map((it) => it.apiName),
      };
    } else if (kind === 'loot_trait') {
      payload = {
        type: 'traits',
        visible: true,
        traits: [
          { row: 0, traitApi: 'DA_TrueDamage19', tier: 'bronze', active: true, score: 0.91 },
          { row: 1, traitApi: 'DA_Mosher19', tier: 'bronze', active: true, score: 0.92 },
        ],
      };
    } else {
      payload = { type: 'clear' };
    }

    try {
      const snap = await window.TFT_HUB.helpers.apiJson('/api/live/cv-event', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (snap && snap.ok) {
        window.TFT_HUB.helpers.setLiveState(snap);
        ui.lastCvStatus = kind === 'clear' ? 'Đã ẩn toàn bộ sự kiện CV.' : `Đã giả lập "${kind}" (version ${snap.version}).`;
        window.TFT_HUB.helpers.showToast(ui.lastCvStatus, kind === 'clear' ? 'info' : 'good');
      }
      if (ui.modalOpen) renderOverlaySettingsModal();
    } catch (err) {
      window.TFT_HUB.helpers.showToast(err?.message || 'Lỗi giả lập CV.', 'danger');
    }
  }

  function buildSimulatorPreviewHtml() {
    const { escapeHtml } = window.TFT_HUB.helpers;
    const cv = window.TFT_HUB.state.liveState?.cvEvents || {};
    const parts = [];
    if (cv.augments?.visible && cv.augments.cards?.length) {
      parts.push(`<div><strong style="color:#d8b4fe;">3 Lõi:</strong> ${cv.augments.cards.map((c) => `<span class="ov-sim-pill">${escapeHtml(c.name || c.augApi)} <b>[${escapeHtml(c.tier || '?')}]</b></span>`).join(' ')}</div>`);
    }
    if (cv.armory?.visible && cv.armory.items?.length) {
      parts.push(`<div><strong style="color:#fde047;">Kho đồ:</strong> ${cv.armory.items.map((a) => `<span class="ov-sim-pill">${escapeHtml(a.name || a.itemApi)} <b>[${escapeHtml(a.tier || '?')}]</b></span>`).join(' ')}</div>`);
    }
    if (cv.shop?.visible && cv.shop.slots?.length) {
      parts.push(`<div><strong style="color:#67e8f9;">Shop 5 ô:</strong> ${cv.shop.slots.map((s) => `<span class="ov-sim-pill">${escapeHtml(s.name || s.champApi)}${s.starCue ? ' ★' : ''}${s.highlightRole ? ` (${escapeHtml(s.highlightRole)})` : ''}</span>`).join(' ')}</div>`);
    }
    if (cv.itemBench?.visible && cv.itemBench.slots?.length) {
      parts.push(`<div><strong style="color:#6ee7b7;">Tủ đồ:</strong> ${cv.itemBench.slots.map((b) => `<span class="ov-sim-pill">${escapeHtml(b.name || b.itemApi)}</span>`).join(' ')}</div>`);
    }
    if (cv.equipped?.visible && cv.equipped.items?.length) {
      parts.push(`<div><strong style="color:#fb923c;">Trên tướng:</strong> ${cv.equipped.items.map((e) => `<span class="ov-sim-pill">${escapeHtml(e.name || e.itemApi || e)}</span>`).join(' ')}</div>`);
    }
    if (cv.activeTraits?.visible && cv.activeTraits.traits?.length) {
      parts.push(`<div><strong style="color:#fbbf24;">Tộc Hệ:</strong> ${cv.activeTraits.traits.map((t) => `<span class="ov-sim-pill">${escapeHtml(t.name || t.traitApi)} [${escapeHtml(t.tier || 'inactive')}]</span>`).join(' ')}</div>`);
    }
    if (!parts.length) {
      return `<div class="muted" style="font-size:11.5px;">Chưa có sự kiện CV nào đang hiển thị. Bấm 1 nút giả lập bên trên để test SSE &amp; Overlay.</div>`;
    }
    return `<div class="ov-sim-preview stack-sm">${parts.join('')}</div>`;
  }

  function renderOverlaySettingsModal() {
    const { escapeHtml, openModal } = window.TFT_HUB.helpers;
    const s = getSettings();
    const opacity = window.TFT_HUB.state.liveState?.hudOpacity || 96;
    ui.modalOpen = true;

    const fullscreenBanner = s.exclusiveFullscreenDetected
      ? `<div class="ov-fullscreen-warn">⚠️ Phát hiện game đang chạy <strong>Exclusive Fullscreen</strong>. Hãy đổi trong cài đặt TFT sang <strong>Không viền (Borderless)</strong> hoặc <strong>Cửa sổ (Windowed)</strong> để hiển thị Overlay!</div>`
      : '';

    const groupsHtml = SETTING_GROUPS.map(
      (grp) => `
      <div class="ov-group">
        <div class="ov-group-head">
          <div class="ov-group-title">${escapeHtml(grp.title)}</div>
          <div class="muted" style="font-size:11.5px;">${escapeHtml(grp.desc)}</div>
        </div>
        <div class="ov-toggle-grid">
          ${grp.items
            .map((it) => {
              const on = Boolean(s[it.key]);
              return `
                <button type="button" class="ov-toggle-card ${on ? 'is-on' : 'is-off'}" data-ov-toggle="${escapeHtml(it.key)}">
                  <div class="ov-toggle-top">
                    <span class="ov-toggle-name">${escapeHtml(it.label)}</span>
                    <span class="ov-toggle-state">${on ? 'Đã bật' : 'Đã tắt'}</span>
                  </div>
                  <div class="ov-toggle-desc">${escapeHtml(it.desc)}</div>
                </button>
              `;
            })
            .join('')}
        </div>
      </div>
    `
    ).join('');

    openModal(`
      <div class="stack-md ov-settings-modal">
        <div class="flex-between">
          <div>
            <h3 style="margin:0;font-family:var(--font-display,'Chakra Petch',sans-serif);">🧩 Overlay Setting — TFT RACE</h3>
            <div class="muted" style="font-size:12px;">Bật/tắt từng lớp hiển thị • Phím tắt: <strong>F8</strong> (Cửa sổ to Mini HUD) • <strong>Alt+H</strong> (3 Widget nhỏ) • <strong>${escapeHtml(s.lockHotkey || 'Alt+L')}</strong> (Khóa chuột) • <strong>Ctrl+Alt+C</strong> (Hiệu chỉnh)</div>
          </div>
          <button type="button" class="btn-sm" id="ovCloseSettingsBtn">Đóng</button>
        </div>

        ${fullscreenBanner}
        ${groupsHtml}

        <div class="ov-controls-bar">
          <label class="flex-row" style="gap:7px;font-size:12px;color:#cbd5e1;">
            <span>Độ mờ:</span>
            <input id="ovOpacityRange" type="range" min="55" max="100" value="${opacity}" style="width:96px;padding:0;" />
            <strong id="ovOpacityText" class="cb-num" style="color:#22D3EE;min-width:34px;">${opacity}%</strong>
          </label>
          <label class="flex-row" style="gap:6px;font-size:12px;color:#cbd5e1;">
            <span>Phím khóa chuột:</span>
            <input id="ovHotkeyInput" type="text" value="${escapeHtml(s.lockHotkey || 'Alt+L')}" style="width:92px;padding:4px 7px;font-family:var(--font-mono,'JetBrains Mono',monospace);font-size:12px;" title="Tránh F9 vì trùng khóa viền chuột TFT" />
            <button type="button" class="btn-sm btn-cyan" id="ovSaveHotkeyBtn">Lưu</button>
          </label>
          <div class="flex-row" style="gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn-sm" id="ovResetLayoutBtn">↺ Đặt lại vị trí</button>
            <button type="button" class="btn-sm" id="ovResetCalibBtn" title="Xóa khung hiệu chỉnh tay và đưa về chuẩn 16:9">↺ Reset khung 16:9</button>
            <button type="button" class="btn-sm btn-cyan" id="ovOpenLootBtn">🎁 Bảng Nổ Hũ</button>
          </div>
        </div>

        <div class="ov-sim-box stack-sm">
          <div class="flex-between" style="flex-wrap:wrap;gap:6px;">
            <div>
              <strong style="font-size:13px;color:#67e8f9;">🧪 Live Simulator mini</strong>
              <span class="muted" style="font-size:11.5px;"> — Test luồng SSE &amp; Overlay không cần mở game</span>
            </div>
            <div class="flex-row" style="gap:6px;">
              <button type="button" class="btn-sm btn-primary" data-ov-sim="augments">✨ Mở 3 Lõi</button>
              <button type="button" class="btn-sm btn-cyan" data-ov-sim="armory">🛡️ Mở Kho Đồ</button>
              <button type="button" class="btn-sm btn-cyan" data-ov-sim="shop">🛒 Roll 5 ô Shop</button>
              <button type="button" class="btn-sm btn-cyan" data-ov-sim="bench">🎒 Quét Tủ đồ</button>
              <button type="button" class="btn-sm btn-cyan" data-ov-sim="loot_trait">🎁 Kích hoạt Nổ Hũ</button>
              <button type="button" class="btn-sm btn-danger" data-ov-sim="clear">✕ Ẩn / Xóa CV</button>
            </div>
          </div>
          ${buildSimulatorPreviewHtml()}
        </div>
      </div>
    `);

    document.getElementById('ovCloseSettingsBtn')?.addEventListener('click', () => {
      ui.modalOpen = false;
      window.TFT_HUB.helpers.closeModal();
    });
    document.querySelectorAll('#appModalBox [data-ov-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.ovToggle;
        updateOverlaySetting({ overlaySettings: { [key]: !getSettings()[key] } });
      });
    });
    const opRange = document.getElementById('ovOpacityRange');
    const opText = document.getElementById('ovOpacityText');
    let opTimer = null;
    if (opRange) {
      opRange.addEventListener('input', () => {
        const val = Number(opRange.value);
        if (opText) opText.textContent = `${val}%`;
        clearTimeout(opTimer);
        opTimer = setTimeout(() => updateOverlaySetting({ opacity: val }), 100);
      });
    }
    document.getElementById('ovSaveHotkeyBtn')?.addEventListener('click', () => {
      const val = (document.getElementById('ovHotkeyInput')?.value || '').trim() || 'Alt+L';
      updateOverlaySetting({ overlaySettings: { lockHotkey: val } });
      window.TFT_HUB.helpers.showToast(`Đã lưu phím khóa chuột: ${/^f9$/i.test(val) ? 'Alt+L' : val}`, 'good');
    });
    document.getElementById('ovResetLayoutBtn')?.addEventListener('click', () => {
      updateOverlaySetting({ resetLayout: true });
      window.TFT_HUB.helpers.showToast('Đã đặt lại tọa độ mặc định cho 3 widget!', 'info');
    });
    document.getElementById('ovResetCalibBtn')?.addEventListener('click', async () => {
      try {
        const res = await window.TFT_HUB.helpers.apiJson('/api/overlay/reset-calibration', { method: 'POST', body: '{}' });
        if (res && res.ok) {
          window.TFT_HUB.helpers.showToast('Đã đặt lại khung nhận diện về chuẩn 16:9!', 'good');
        } else {
          window.TFT_HUB.helpers.showToast('Không thể đặt lại khung lúc này (chỉ hỗ trợ trên bản Desktop).', 'danger');
        }
      } catch {
        window.TFT_HUB.helpers.showToast('Tính năng này chỉ dùng trên bản Desktop.', 'info');
      }
    });
    document.getElementById('ovOpenLootBtn')?.addEventListener('click', () => {
      ui.modalOpen = false;
      openLootDrawerModal();
    });
    document.querySelectorAll('#appModalBox [data-ov-sim]').forEach((btn) => {
      btn.addEventListener('click', () => triggerSimulator(btn.dataset.ovSim));
    });
  }

  // =========================================================================
  // WIDGET VIEWS (?widget=pinned-comp | carousel-items | loot-table)
  // =========================================================================
  function bindDragHandle(root) {
    const handle = root.querySelector('[data-wg-drag]');
    if (!handle) return;
    handle.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      postHostMessage({ type: 'drag_start', widget: ACTIVE_WIDGET });
    });
  }

  function renderPinnedCompWidget(root, snap) {
    const { escapeHtml, iconUrl, costClass } = window.TFT_HUB.helpers;
    const summary = snap?.derived?.pinnedCompSummary || null;
    const s = getSettings();

    if (!summary) {
      root.innerHTML = `
        <div class="wg-card wg-pinned-bar">
          <div class="wg-drag-handle" data-wg-drag title="Kéo để di chuyển">⋮⋮</div>
          <div class="wg-empty-text">Chưa chốt đội hình — bấm <strong>Đổi</strong> để chọn bài</div>
          <div class="wg-actions">
            <button type="button" class="wg-btn wg-btn-cyan" data-wg-action="open_app">Đổi</button>
            <button type="button" class="wg-btn" data-wg-action="toggle_loot">${s.lootTable ? '✓ Nổ Hũ' : '🎁 Nổ Hũ'}</button>
          </div>
        </div>
      `;
      return;
    }

    const boardUnits = (summary.board || []).slice(0, 10);
    const bisIcons = (summary.bisItems || []).slice(0, 4);

    root.innerHTML = `
      <div class="wg-card wg-pinned-bar">
        <div class="wg-drag-handle" data-wg-drag title="Kéo để di chuyển">⋮⋮</div>
        <div class="wg-pinned-title">
          <span class="wg-tier-chip">${escapeHtml(summary.tier || 'A')}</span>
          <span class="wg-comp-name">${escapeHtml(summary.name)}</span>
        </div>
        <div class="wg-units-strip">
          ${boardUnits
            .map((u) => {
              const starLv = Number(u.starLevel || 0);
              const tStar = Number(u.targetStar || 2);
              const done = Boolean(u.stopHighlight || (starLv > 0 && starLv >= tStar));
              const badge = done
                ? `<span style="position:absolute;left:0;right:0;bottom:0;font-size:8px;line-height:1.1;text-align:center;background:rgba(16,185,129,0.9);color:#052e16;font-weight:900;border-radius:0 0 3px 3px;">✓${starLv}★</span>`
                : starLv === 2
                  ? `<span style="position:absolute;left:0;right:0;bottom:0;font-size:8px;line-height:1.1;text-align:center;background:rgba(245,158,11,0.92);color:#111827;font-weight:900;border-radius:0 0 3px 3px;">★★</span>`
                  : u.isThreeStar
                    ? `<span class="wg-unit-stars">★★★</span>`
                    : '';
              const tip = done
                ? `${u.name} (${starLv}★ — đã tắt viền Shop, bấm để mở lại)`
                : `${u.name} (bấm đánh dấu ${tStar === 3 ? '2★/3★' : '2★'} để tắt viền Shop)`;
              return `
            <button type="button" class="wg-unit ${costClass(u.cost)} ${u.isCarry ? 'is-carry' : ''}" data-wg-toggle-star="${escapeHtml(u.championApiName)}" data-wg-max-star="${tStar}" style="padding:0;cursor:pointer;position:relative;${done ? 'opacity:0.42;filter:grayscale(0.6);' : ''}" title="${escapeHtml(tip)}">
              <img src="${iconUrl(u.iconPath, u.name)}" alt="${escapeHtml(u.name)}" />
              ${badge}
            </button>
          `;
            })
            .join('')}
        </div>
        ${
          bisIcons.length
            ? `<div class="wg-items-strip">
                ${bisIcons.map((it) => `<img src="${iconUrl(it.iconPath, it.name)}" alt="${escapeHtml(it.name)}" title="${escapeHtml(it.name)}" />`).join('')}
              </div>`
            : ''
        }
        <div class="wg-actions">
          <button type="button" class="wg-btn wg-btn-cyan" data-wg-action="open_app">Đổi</button>
          <button type="button" class="wg-btn ${s.lootTable ? 'wg-btn-active' : ''}" data-wg-action="toggle_loot">🎁 Nổ Hũ</button>
        </div>
      </div>
    `;
  }

  function renderCarouselWidget(root, snap) {
    const { escapeHtml, iconUrl } = window.TFT_HUB.helpers;
    const ownedSet = new Set(snap?.ownedItems?.components || []);
    const list = (snap?.derived?.carouselPriority || []).slice(0, 6);
    const craftable = (snap?.derived?.craftableNow || []).filter((c) => c.tag === 'bis' || c.tag === 'slam').slice(0, 3);
    const craftStrip = craftable.length
      ? `<div class="wg-craft-strip">
          <span class="wg-craft-label">⚡ Ghép ngay:</span>
          ${craftable
            .map(
              (c) => `<span class="wg-craft-chip" title="${escapeHtml(c.name)} — ${escapeHtml(c.reason)}"><img src="${iconUrl(c.iconPath, c.name)}" alt="${escapeHtml(c.name)}" /></span>`
            )
            .join('')}
        </div>`
      : '';

    const fullUnits = (snap?.derived?.unitProgress || []).filter((u) => u.isFull);
    const fullStrip = fullUnits.length
      ? `<div class="wg-craft-strip" style="padding:3px 6px;gap:4px;font-size:10px;color:#6ee7b7;flex-wrap:wrap;">
          <span>✓ Đủ đồ:</span>
          ${fullUnits.slice(0, 3).map((u) => `<span style="background:rgba(16,185,129,0.18);border:1px solid rgba(16,185,129,0.45);border-radius:6px;padding:1px 5px;font-weight:700;">${escapeHtml(u.name)} ${u.equippedCount}/${u.equippedCount >= 3 ? 3 : Math.max(u.equippedCount, u.targetCount || 3)}</span>`).join('')}
        </div>`
      : '';

    const sp = snap?.derived?.specialSuggestions || {};
    const spChips = [
      ...(sp.emblems || []).filter((x) => !x.owned).slice(0, 1).map((x) => ({ ...x, badge: 'Ấn', clr: '#f59e0b' })),
      ...(sp.artifacts || []).slice(0, 2).map((x) => ({ ...x, badge: 'TT', clr: '#a855f7' })),
      ...(sp.radiant || []).slice(0, 2).map((x) => ({ ...x, badge: 'AS', clr: '#38bdf8' })),
    ];
    const specialStrip = spChips.length
      ? `<div class="wg-craft-strip" style="padding:4px 6px;gap:5px;flex-wrap:wrap;">
          <span class="wg-craft-label" style="color:#c4b5fd;font-size:10px;">✨ Ấn/TT/AS:</span>
          ${spChips
            .map(
              (c) => `<span class="wg-craft-chip" style="position:relative;border-color:${c.clr};" title="[${c.badge}] ${escapeHtml(c.name)} — ${escapeHtml(c.reason)}"><img src="${iconUrl(c.iconPath, c.name)}" alt="${escapeHtml(c.name)}" /><span style="position:absolute;right:-3px;bottom:-3px;font-size:7.5px;line-height:1;padding:1px 2px;border-radius:3px;background:${c.clr};color:#0b1020;font-weight:900;">${escapeHtml(c.badge)}</span></span>`
            )
            .join('')}
        </div>`
      : '';

    root.innerHTML = `
      <div class="wg-card wg-carousel-card">
        <div class="wg-card-head" data-wg-drag title="Kéo để di chuyển">
          <span>⋮⋮ 🛒 Đi chợ (S/A/B)</span>
          <button type="button" class="wg-icon-btn" data-wg-action="close_widget" title="Ẩn thẻ">×</button>
        </div>
        ${fullStrip}
        ${craftStrip}
        ${specialStrip}
        <div class="wg-carousel-rows">
          ${
            list.length
              ? list
                  .map((it) => {
                    const picked = ownedSet.has(it.componentApi);
                    return `
                      <button type="button" class="wg-car-row ${it.canCraftNow ? 'can-craft' : ''} ${picked ? 'is-owned' : ''}" data-wg-toggle-comp="${escapeHtml(it.componentApi)}" title="Bấm để đánh dấu đã nhặt / bỏ">
                        <span class="cb-tier-pill cb-tier-${escapeHtml(it.tier)}">${escapeHtml(it.tier)}</span>
                        <img src="${iconUrl(it.iconPath, it.name)}" alt="${escapeHtml(it.name)}" />
                        <div class="wg-car-text">
                          <div class="wg-car-name">${escapeHtml(it.name)}${picked ? ' <span class="wg-owned-dot">• Đã có</span>' : ''}</div>
                          <div class="wg-car-reason">${escapeHtml(it.reason || '')}</div>
                        </div>
                      </button>
                    `;
                  })
                  .join('')
              : `<div class="muted" style="font-size:11px;padding:6px;">Chưa có gợi ý đi chợ.</div>`
          }
        </div>
      </div>
    `;
  }

  async function renderLootWidget(root) {
    const data = await ensureLootTables();
    const suggested = window.TFT_HUB.state.liveState?.derived?.suggestedLootTableId;
    if (suggested && data.tables?.some((t) => t.id === suggested)) {
      ui.activeLootTab = suggested;
    }
    const isSuggestedActive = Boolean(suggested && suggested === ui.activeLootTab);
    root.innerHTML = `
      <div class="wg-card wg-loot-card">
        <div class="wg-card-head" data-wg-drag title="Kéo để di chuyển">
          <span>⋮⋮ 🎁 Quà Nổ Hũ${isSuggestedActive ? ' <b style="color:#6ee7b7;">• Đang bật</b>' : ''}</span>
          <button type="button" class="wg-icon-btn" data-wg-action="close_widget" title="Ẩn thẻ">×</button>
        </div>
        <div class="wg-loot-body">
          ${buildLootContentHtml(data, { compact: true })}
        </div>
      </div>
    `;
  }

  async function renderWidget() {
    if (!ACTIVE_WIDGET) return;
    let root = document.getElementById('tftWidgetRoot');
    if (!root) {
      root = document.createElement('div');
      root.id = 'tftWidgetRoot';
      root.className = `wg-root wg-type-${ACTIVE_WIDGET}`;
      document.body.appendChild(root);
    }

    const snap = window.TFT_HUB.state.liveState || {};
    if (ACTIVE_WIDGET === 'pinned-comp') {
      renderPinnedCompWidget(root, snap);
    } else if (ACTIVE_WIDGET === 'carousel-items') {
      renderCarouselWidget(root, snap);
    } else if (ACTIVE_WIDGET === 'loot-table') {
      await renderLootWidget(root);
    }

    bindDragHandle(root);
    root.querySelectorAll('[data-wg-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const act = btn.dataset.wgAction;
        if (act === 'open_app') {
          if (!postHostMessage({ type: 'open_app', tab: 'chotbai' })) {
            window.open('/?tab=chotbai', '_blank');
          }
        } else if (act === 'toggle_loot') {
          await updateOverlaySetting({ overlaySettings: { lootTable: !getSettings().lootTable } });
        } else if (act === 'close_widget') {
          const mapKey = ACTIVE_WIDGET === 'carousel-items' ? 'carouselGuide' : ACTIVE_WIDGET === 'loot-table' ? 'lootTable' : 'pinnedBoard';
          await updateOverlaySetting({ overlaySettings: { [mapKey]: false } });
          postHostMessage({ type: 'widget_close', widget: ACTIVE_WIDGET });
        }
      });
    });

    root.querySelectorAll('[data-wg-toggle-star]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const api = btn.dataset.wgToggleStar;
        const maxStar = Number(btn.dataset.wgMaxStar) >= 3 ? 3 : 2;
        try {
          const nextSnap = await window.TFT_HUB.helpers.apiJson('/api/live/items', {
            method: 'POST',
            body: JSON.stringify({ toggleChampStar: api, maxStar }),
          });
          if (nextSnap?.ok) window.TFT_HUB.helpers.setLiveState(nextSnap);
          renderWidget();
        } catch {}
      });
    });

    root.querySelectorAll('[data-wg-toggle-comp]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const compApi = btn.dataset.wgToggleComp;
        const owned = window.TFT_HUB.state.liveState?.ownedItems?.components || [];
        const has = owned.includes(compApi);
        try {
          const nextSnap = await window.TFT_HUB.helpers.apiJson('/api/live/items', {
            method: 'POST',
            body: JSON.stringify(has ? { removeComponent: compApi } : { addComponent: compApi }),
          });
          if (nextSnap?.ok) window.TFT_HUB.helpers.setLiveState(nextSnap);
          renderWidget();
        } catch {}
      });
    });

    root.querySelectorAll('[data-ov-loot-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.activeLootTab = btn.dataset.ovLootTab;
        ui.lootRange = 'all';
        renderWidget();
      });
    });

    root.querySelectorAll('[data-ov-loot-range]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.lootRange = btn.dataset.ovLootRange;
        renderWidget();
      });
    });
  }

  function connectSse() {
    if (window.TFT_WEB_ADAPTER?.isWebMode || typeof EventSource !== 'function') return;
    if (ui.sse) return;
    try {
      const es = new EventSource('/api/hud/stream');
      ui.sse = es;
      es.addEventListener('live_update', (evt) => {
        try {
          const snap = JSON.parse(evt.data);
          if (!snap || typeof snap !== 'object') return;
          if (Number(snap.version || 0) === ui.lastRenderVersion) return;
          ui.lastRenderVersion = Number(snap.version || 0);
          if (snap.derived?.suggestedLootTableId) {
            ui.activeLootTab = snap.derived.suggestedLootTableId;
          }
          window.TFT_HUB.helpers.setLiveState(snap);
          if (ACTIVE_WIDGET) renderWidget();
          if (ui.modalOpen) renderOverlaySettingsModal();
        } catch {}
      });
    } catch {}
  }

  async function init() {
    if (ui.initialized) return;
    ui.initialized = true;

    // Bind header buttons (main app)
    document.getElementById('btnOpenOverlaySettings')?.addEventListener('click', () => {
      renderOverlaySettingsModal();
    });
    document.getElementById('btnOpenLootTable')?.addEventListener('click', () => {
      openLootDrawerModal();
    });

    // Clear modalOpen flag when clicking outside modal backdrop
    document.getElementById('appModal')?.addEventListener('click', (e) => {
      if (e.target.id === 'appModal') ui.modalOpen = false;
    });

    if (ACTIVE_WIDGET) {
      document.documentElement.classList.add('widget-mode');
      document.body.classList.add('widget-mode', `widget-${ACTIVE_WIDGET}`);
      await renderWidget();
    }

    // Đồng bộ giữa các tab trình duyệt ở Web mode
    if (window.TFT_WEB_ADAPTER?.isWebMode) {
      window.addEventListener('storage', (e) => {
        if (e.key && e.key.includes('tft_flex_v1_')) {
          window.TFT_HUB.helpers.apiJson('/api/live/state').then((snap) => {
            if (snap?.ok) {
              window.TFT_HUB.helpers.setLiveState(snap);
              if (ACTIVE_WIDGET) renderWidget();
            }
          }).catch(() => {});
        }
      });
    } else {
      connectSse();
    }
  }

  // Apply widget-mode early so main header never flashes before bootstrap completes
  if (ACTIVE_WIDGET) {
    document.documentElement.classList.add('widget-mode');
  }

  window.TFT_HUB.overlay = {
    ACTIVE_WIDGET,
    init,
    openSettings: renderOverlaySettingsModal,
    openLootTables: openLootDrawerModal,
    triggerSimulator,
    renderWidget,
  };
})();
