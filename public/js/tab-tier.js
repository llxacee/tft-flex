(() => {
  const local = {
    category: 'champions',
    search: '',
    costFilter: 'ALL',
  };

  const CATEGORIES = [
    { id: 'champions', label: '🧙 Tướng' },
    { id: 'items', label: '⚔️ Trang bị' },
    { id: 'augments', label: '✨ Lõi nâng cấp' },
    { id: 'emblems', label: '🛡️ Ấn' },
    { id: 'artifacts', label: '🔮 Tạo tác' },
  ];

  function getCatalog(cat) {
    const gd = window.TFT_HUB.state.gameData || {};
    if (cat === 'champions') return gd.champions || [];
    if (cat === 'items') return gd.completedItems || [];
    if (cat === 'augments') return gd.augments || [];
    if (cat === 'emblems') return gd.emblems || [];
    return gd.artifacts || [];
  }

  async function saveCategoryTiers(catMap) {
    const { apiJson, showToast } = window.TFT_HUB.helpers;
    const prev = window.TFT_HUB.state.tiers[local.category];
    window.TFT_HUB.state.tiers[local.category] = catMap;
    try {
      await apiJson('/api/tiers', {
        method: 'PUT',
        body: JSON.stringify({ [local.category]: catMap }),
      });
      showToast('Đã lưu bảng Tier!', 'good');
      render();
    } catch (err) {
      window.TFT_HUB.state.tiers[local.category] = prev;
      render();
      showToast(err.message || 'Không thể lưu bảng Tier.', 'danger');
    }
  }

  function openTierItemModal(item) {
    const { escapeHtml, iconUrl, openModal, closeModal } = window.TFT_HUB.helpers;
    const catMap = { ...(window.TFT_HUB.state.tiers[local.category] || {}) };
    const current = catMap[item.apiName] || { tier: '', note: '' };

    const box = openModal(`
      <div class="stack-md">
        <div class="flex-between">
          <div class="flex-row">
            <img src="${iconUrl(item.iconPath, item.name)}" style="width:42px;height:42px;border-radius:8px;" />
            <div>
              <h3 style="margin:0;">${escapeHtml(item.name)}</h3>
              <div class="muted">${item.cost ? `${item.cost} vàng • ${(item.traits || []).join(', ')}` : escapeHtml(item.desc || '')}</div>
            </div>
          </div>
          <button id="tiClose" class="btn-sm">Đóng</button>
        </div>

        <div>
          <div style="font-weight:700; margin-bottom:6px;">Chọn nhanh hạng Tier:</div>
          <div class="flex-row">
            ${['S', 'A', 'B', 'C']
              .map(
                (t) =>
                  `<button class="pill-btn ${current.tier === t ? 'active' : ''}" data-ti-tier="${t}" style="min-width:52px;font-weight:800;">Hạng ${t}</button>`
              )
              .join('')}
            <button class="pill-btn ${!current.tier ? 'active' : ''}" data-ti-tier="">Bỏ hạng</button>
          </div>
        </div>

        <div class="stack-sm">
          <label style="font-weight:700;">Ghi chú ngắn (tùy chọn)</label>
          <input id="tiNote" type="text" value="${escapeHtml(current.note || '')}" placeholder="Ví dụ: Chỉ lấy khi có đồ phép / Đang rất mạnh..." />
        </div>

        <div class="flex-between">
          <span></span>
          <button id="tiSave" class="btn-primary">Lưu thay đổi</button>
        </div>
      </div>
    `);

    let chosenTier = current.tier || '';
    box.querySelectorAll('[data-ti-tier]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chosenTier = btn.dataset.tiTier;
        box.querySelectorAll('[data-ti-tier]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    box.querySelector('#tiClose').addEventListener('click', closeModal);
    box.querySelector('#tiSave').addEventListener('click', async () => {
      const note = box.querySelector('#tiNote').value.trim();
      if (!chosenTier) {
        delete catMap[item.apiName];
      } else {
        catMap[item.apiName] = { tier: chosenTier, note };
      }
      closeModal();
      await saveCategoryTiers(catMap);
    });
  }

  function openQuickImportModal() {
    const { escapeHtml, normalizeVi, openModal, closeModal } = window.TFT_HUB.helpers;
    const catalog = getCatalog(local.category);

    const box = openModal(`
      <div class="stack-md">
        <div class="flex-between">
          <h3 style="margin:0;">📥 Nhập nhanh bảng Tier (${CATEGORIES.find((c) => c.id === local.category)?.label})</h3>
          <button id="qiClose" class="btn-sm">Đóng</button>
        </div>
        <div class="muted">
          Dán danh sách theo từng dòng dạng <code>S: Tên 1, Tên 2</code> hoặc <code>A: Tên 3, Tên 4</code>. Ứng dụng sẽ tự khớp tên tiếng Việt với dữ liệu bản vá hiện tại.
        </div>
        <textarea id="qiText" rows="7" placeholder="Ví dụ:&#10;S: Kiếm Tử Thần, Cuồng Đao Guinsoo&#10;A: Huyết Kiếm, Bùa Xanh&#10;B: Giáp Máu Warmog"></textarea>
        <div id="qiPreview" class="muted" style="background:var(--bg-root);padding:10px;border-radius:8px;max-height:140px;overflow-y:auto;">Nhập danh sách để xem trước kết quả nhận diện...</div>
        <div class="flex-between">
          <label class="flex-row" style="cursor:pointer;">
            <input id="qiReplace" type="checkbox" style="width:auto;" />
            <span>Xóa xếp hạng cũ của mục này trước khi nhập</span>
          </label>
          <button id="qiApply" class="btn-primary">Áp dụng bảng Tier</button>
        </div>
      </div>
    `);

    function parseInput(raw) {
      const matches = [];
      const unmatched = [];
      for (const line of raw.split(/\r?\n/)) {
        const m = line.trim().match(/^([SABC])\s*[:\-]\s*(.+)$/i);
        if (!m) continue;
        const tier = m[1].toUpperCase();
        const names = m[2].split(/[,;|]+/).map((s) => s.trim()).filter(Boolean);
        for (const n of names) {
          const nn = normalizeVi(n);
          const found =
            catalog.find((it) => normalizeVi(it.name) === nn) ||
            catalog.find((it) => normalizeVi(it.name).includes(nn));
          if (found) matches.push({ tier, item: found });
          else unmatched.push(n);
        }
      }
      return { matches, unmatched };
    }

    box.querySelector('#qiText').addEventListener('input', (e) => {
      const { matches, unmatched } = parseInput(e.target.value);
      box.querySelector('#qiPreview').innerHTML = `
        <div style="color:#6ee7b7;">✓ Nhận diện được <strong>${matches.length}</strong> mục: ${matches.map((m) => `[${m.tier}] ${escapeHtml(m.item.name)}`).join(', ') || 'Chưa có'}</div>
        ${unmatched.length ? `<div style="color:#fda4af;margin-top:4px;">Không khớp: ${unmatched.map(escapeHtml).join(', ')}</div>` : ''}
      `;
    });

    box.querySelector('#qiClose').addEventListener('click', closeModal);
    box.querySelector('#qiApply').addEventListener('click', async () => {
      const { matches } = parseInput(box.querySelector('#qiText').value);
      if (!matches.length) {
        window.TFT_HUB.helpers.showToast('Chưa nhận diện được mục hợp lệ nào.', 'danger');
        return;
      }
      const replace = box.querySelector('#qiReplace').checked;
      const next = replace ? {} : { ...(window.TFT_HUB.state.tiers[local.category] || {}) };
      for (const m of matches) {
        next[m.item.apiName] = { tier: m.tier, note: next[m.item.apiName]?.note || '' };
      }
      closeModal();
      await saveCategoryTiers(next);
    });
  }

  function render() {
    const root = document.getElementById('tab-tier');
    if (!root) return;
    const { escapeHtml, normalizeVi, iconUrl, costClass, tipAttrs } = window.TFT_HUB.helpers;
    const tipType = local.category === 'champions' ? 'champion' : local.category === 'augments' ? 'augment' : 'item';

    const catalog = getCatalog(local.category);
    const catMap = window.TFT_HUB.state.tiers[local.category] || {};
    const catalogByApi = new Map(catalog.map((it) => [it.apiName, it]));

    const grouped = { S: [], A: [], B: [], C: [] };
    for (const [apiName, info] of Object.entries(catMap)) {
      const item = catalogByApi.get(apiName);
      if (item && grouped[info.tier]) {
        grouped[info.tier].push({ item, note: info.note || '' });
      }
    }

    const nq = normalizeVi(local.search);
    const unranked = catalog.filter((it) => {
      if (catMap[it.apiName]?.tier) return false;
      if (local.category === 'champions' && local.costFilter !== 'ALL' && Number(it.cost) !== Number(local.costFilter)) {
        return false;
      }
      if (nq && !normalizeVi(it.name).includes(nq)) return false;
      return true;
    });

    root.innerHTML = `
      <div class="stack-md">
        <div class="card">
          <div class="flex-between" style="flex-wrap:wrap; margin-bottom:12px;">
            <div class="pill-row">
              ${CATEGORIES.map(
                (c) =>
                  `<button class="pill-btn ${local.category === c.id ? 'active' : ''}" data-tr-cat="${c.id}">${c.label}</button>`
              ).join('')}
            </div>
            <button id="trQuickImport" class="btn-cyan">📥 Nhập nhanh bảng Tier</button>
          </div>

          ${['S', 'A', 'B', 'C']
            .map(
              (tier) => `
            <div class="tier-row">
              <div class="tier-label tier-${tier}">${tier}</div>
              <div class="tier-dropzone" data-tr-zone="${tier}">
                ${
                  grouped[tier].length
                    ? grouped[tier]
                        .map(
                          ({ item, note }) => `
                      <div class="tier-card-item ${item.cost ? costClass(item.cost) : ''}" draggable="true" data-tr-item="${escapeHtml(item.apiName)}" ${tipAttrs(tipType, item.apiName)}>
                        <img class="${item.cost ? costClass(item.cost) : ''}" src="${iconUrl(item.iconPath, item.name)}" />
                        <div>
                          <div style="font-size:12.5px;font-weight:700;">${escapeHtml(item.name)}</div>
                          ${note ? `<div class="tier-card-note">${escapeHtml(note)}</div>` : ''}
                        </div>
                      </div>
                    `
                        )
                        .join('')
                    : `<span class="muted">Kéo thẻ xuống đây hoặc bấm vào món bên dưới để xếp vào hạng ${tier}</span>`
                }
              </div>
            </div>
          `
            )
            .join('')}
        </div>

        <div class="card stack-md">
          <div class="flex-between" style="flex-wrap:wrap;">
            <strong>📦 Chưa xếp hạng (${unranked.length}) — Bấm hoặc kéo lên S / A / B / C</strong>
            <div class="flex-row">
              ${
                local.category === 'champions'
                  ? `<div class="pill-row">
                      ${['ALL', '1', '2', '3', '4', '5', ...(catalog.some((c) => Number(c.cost) === 7) ? ['7'] : [])]
                        .map(
                          (cf) =>
                            `<button class="btn-sm ${local.costFilter === cf ? 'btn-primary' : ''}" data-tr-cost="${cf}">${cf === 'ALL' ? 'Mọi giá' : `${cf}v`}</button>`
                        )
                        .join('')}
                    </div>`
                  : ''
              }
              <div class="search-bar-row" style="width:auto;min-width:260px;flex:1;max-width:340px;">
                <input id="trSearch" type="text" placeholder="Tìm tên tiếng Việt..." value="${escapeHtml(local.search)}" />
                <button id="trQuickReset" type="button" class="btn-sm btn-danger btn-quick-clear" title="Xóa tìm kiếm và bộ lọc giá">✕ Xóa lọc</button>
              </div>
            </div>
          </div>

          <div class="icon-grid" data-tr-zone="" style="max-height:300px;">
            ${unranked
              .slice(0, 180)
              .map(
                (it) => `
              <div class="icon-tile ${it.cost ? costClass(it.cost) : ''}" draggable="true" data-tr-item="${escapeHtml(it.apiName)}" ${tipAttrs(tipType, it.apiName)}>
                <img class="${it.cost ? costClass(it.cost) : ''}" src="${iconUrl(it.iconPath, it.name)}" loading="lazy" />
                <span>${escapeHtml(it.name)}</span>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-tr-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.category = btn.dataset.trCat;
        local.search = '';
        local.costFilter = 'ALL';
        render();
      });
    });

    root.querySelectorAll('[data-tr-cost]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.costFilter = btn.dataset.trCost;
        render();
      });
    });

    const trSearch = document.getElementById('trSearch');
    const applyTrSearch = (el) => {
      local.search = el.value;
      const pos = el.selectionStart;
      render();
      const next = document.getElementById('trSearch');
      if (next) {
        next.focus();
        if (typeof pos === 'number') next.setSelectionRange(pos, pos);
      }
    };
    trSearch.addEventListener('input', (e) => {
      if (e.isComposing) return;
      applyTrSearch(e.target);
    });
    trSearch.addEventListener('compositionend', (e) => applyTrSearch(e.target));

    const trQuickReset = document.getElementById('trQuickReset');
    if (trQuickReset) {
      trQuickReset.addEventListener('click', () => {
        local.search = '';
        local.costFilter = 'ALL';
        render();
      });
    }

    document.getElementById('trQuickImport').addEventListener('click', openQuickImportModal);

    // Click to rank / note
    root.querySelectorAll('[data-tr-item]').forEach((el) => {
      el.addEventListener('click', () => {
        const item = catalogByApi.get(el.dataset.trItem);
        if (item) openTierItemModal(item);
      });
      el.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/plain', el.dataset.trItem);
      });
    });

    // Dropzones
    root.querySelectorAll('[data-tr-zone]').forEach((zone) => {
      zone.addEventListener('dragover', (e) => {
        e.preventDefault();
        zone.classList.add('drag-over');
      });
      zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
      zone.addEventListener('drop', async (e) => {
        e.preventDefault();
        zone.classList.remove('drag-over');
        const apiName = e.dataTransfer.getData('text/plain');
        if (!apiName || !catalogByApi.has(apiName)) return;
        const targetTier = zone.dataset.trZone;
        const next = { ...catMap };
        if (!targetTier) {
          delete next[apiName];
        } else {
          next[apiName] = { tier: targetTier, note: next[apiName]?.note || '' };
        }
        await saveCategoryTiers(next);
      });
    });
  }

  window.TFT_HUB.tabs.tier = { render };
})();
