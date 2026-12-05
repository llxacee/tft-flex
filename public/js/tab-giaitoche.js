(() => {
  const TIER_LABEL_VI = {
    bronze: 'Đồng',
    silver: 'Bạc',
    gold: 'Vàng',
    prismatic: 'Kim Cương',
    unique: 'Độc nhất',
  };

  const local = {
    level: 8,
    lockedIds: new Set(),
    bonusTraits: {}, // { traitName: count }
    excludeFiveCost: false,
    excludeUniqueTraits: true,
    mode: 'trait_ladder', // 'trait_ladder' | 'max_bronze' | 'target_count'
    targetCount: 8,
    champSearch: '',
    champCostFilter: 'ALL',
    traitSearch: '',
    loading: false,
    solutionData: null,
  };

  function findThuHangAugment(gameData) {
    const augs = gameData?.augments || [];
    return (
      augs.find((a) => /TraitLadder/i.test(a.apiName)) ||
      augs.find((a) => /thứ hạng tộc hệ/i.test(a.name || '')) ||
      null
    );
  }

  function findEmblemIconForTrait(trait, emblems) {
    const { normalizeVi } = window.TFT_HUB.helpers;
    const nt = normalizeVi(trait.name);
    const match = (emblems || []).find((e) => {
      const ne = normalizeVi(e.name);
      return ne.includes(nt) || ne === `an ${nt}`;
    });
    return match ? match.iconPath : trait.iconPath;
  }

  function getLockedSlots(champMap) {
    let total = 0;
    for (const id of local.lockedIds) {
      const c = champMap.get(id);
      if (c) total += Number(c.slots) || 1;
    }
    return total;
  }

  async function runSolver() {
    const { apiJson, showToast } = window.TFT_HUB.helpers;
    local.loading = true;
    render();
    try {
      const data = await apiJson('/api/trait-solver', {
        method: 'POST',
        body: JSON.stringify({
          level: local.level,
          lockedChampionIds: Array.from(local.lockedIds),
          bonusTraits: local.bonusTraits,
          excludeFiveCost: local.excludeFiveCost,
          excludeUniqueTraits: local.excludeUniqueTraits,
          mode: local.mode,
          targetCount: local.targetCount,
        }),
      });
      local.solutionData = data;
    } catch (err) {
      showToast(err.message || 'Không thể tìm đội hình tối ưu.', 'danger');
    } finally {
      local.loading = false;
      render();
    }
  }

  async function saveSolutionAsComp(sol, idx) {
    const { apiJson, showToast, switchTab, normalizeVi } = window.TFT_HUB.helpers;
    const gd = window.TFT_HUB.state.gameData || {};
    const emblems = gd.emblems || [];

    const allUnits = [...sol.lockedChampions, ...sol.addedChampions];
    const frontline = [];
    const backline = [];

    for (const c of allUnits) {
      const isMelee = c.traits.some((t) => /đấu sĩ|tiên phong|vệ quân|dũng sĩ|tàn phá|sát thủ/i.test(t));
      if (isMelee || frontline.length < Math.ceil(allUnits.length / 2)) {
        frontline.push(c);
      } else {
        backline.push(c);
      }
    }

    const fCols = [1, 3, 5, 2, 4, 0, 6];
    const bCols = [0, 6, 3, 1, 5, 2, 4];
    const board = [];
    const lockedSet = new Set(sol.lockedChampions.map((c) => c.apiName));

    frontline.forEach((c, i) => {
      board.push({
        row: i < 4 ? 0 : 1,
        col: fCols[i % fCols.length],
        championApiName: c.apiName,
        items: [],
        isCarry: lockedSet.has(c.apiName),
      });
    });
    backline.forEach((c, i) => {
      board.push({
        row: i < 4 ? 3 : 2,
        col: bCols[i % bCols.length],
        championApiName: c.apiName,
        items: [],
        isCarry: lockedSet.has(c.apiName) || c.cost >= 4,
      });
    });

    const matchedEmblemIds = [];
    for (const [tName, cnt] of Object.entries(local.bonusTraits)) {
      if (cnt <= 0) continue;
      const nt = normalizeVi(tName);
      const em = emblems.find((e) => normalizeVi(e.name).includes(nt));
      if (em) matchedEmblemIds.push(em.apiName);
    }

    const carries = (
      sol.lockedChampions.length ? sol.lockedChampions : [...allUnits].sort((a, b) => b.cost - a.cost)
    )
      .slice(0, 2)
      .map((c) => c.apiName);

    const modeTitle =
      local.mode === 'max_bronze'
        ? 'Tối đa mốc Đồng'
        : local.mode === 'target_count'
          ? `Đủ ${local.targetCount} tộc/hệ`
          : 'Thứ Hạng Tộc Hệ';

    const traitSummaryText = sol.activeTraits
      .map((t) => `${t.name} (${t.count}/${t.minUnits} ${TIER_LABEL_VI[t.tier] || ''})`)
      .join(', ');

    const compPayload = {
      name: `[Giải Tộc Hệ #${idx + 1}] ${modeTitle} (${sol.summary.activeCount} mốc • Cấp ${local.level})`,
      tag: 'Anti-Meta',
      isSample: false,
      condition: `Kích ${sol.summary.activeCount} tộc/hệ: ${traitSummaryText}.`,
      angleTriggers: {
        emblems: matchedEmblemIds,
        artifacts: [],
        augments: [],
        components: [],
      },
      carries,
      earlyMidFrame: `Giữ khung ${sol.lockedChampions.map((c) => c.name).join(', ') || 'linh hoạt đầu game'}, mua thêm ${sol.addedChampions.map((c) => c.name).join(', ')} (${sol.summary.addedGoldCost} vàng).`,
      board,
      bisItems: [],
      slamItems: [],
      positioningTips: 'Ưu tiên giữ nguyên các tướng kích hệ trên sân, linh hoạt đảo góc chủ lực theo lobby.',
      teamPlannerCode: window.TFT_HUB.helpers.encodeTeamPlannerCode(allUnits.map((c) => c.apiName)),
    };

    try {
      const created = await apiJson('/api/comps', {
        method: 'POST',
        body: JSON.stringify(compPayload),
      });
      window.TFT_HUB.state.comps.unshift(created);
      window.TFT_HUB.state.focusedCompId = created.id;
      showToast('Đã lưu thành Giáo án mới!', 'good');
      switchTab('meta');
    } catch (err) {
      showToast(err.message || 'Không thể lưu giáo án.', 'danger');
    }
  }

  function render() {
    const root = document.getElementById('tab-giaitoche');
    if (!root) return;
    const { escapeHtml, normalizeVi, iconUrl, costClass, tipAttrs, getGameMaps } = window.TFT_HUB.helpers;
    const gd = window.TFT_HUB.state.gameData || {};
    const { champMap } = getGameMaps();

    const thuHangAug = findThuHangAugment(gd);
    const champions = gd.champions || [];
    const traits = gd.traits || [];
    const emblems = gd.emblems || [];

    const lockedSlots = getLockedSlots(champMap);
    const nqChamp = normalizeVi(local.champSearch);
    const filteredChamps = champions.filter((c) => {
      if (local.excludeFiveCost && Number(c.cost) >= 5 && !local.lockedIds.has(c.apiName)) return false;
      if (local.champCostFilter !== 'ALL' && Number(c.cost) !== Number(local.champCostFilter)) return false;
      if (nqChamp && !normalizeVi(c.name).includes(nqChamp) && !c.traits.some((t) => normalizeVi(t).includes(nqChamp))) {
        return false;
      }
      return true;
    });

    const nqTrait = normalizeVi(local.traitSearch);
    const selectableTraits = traits.filter((t) => {
      if (t.isUnique) return false;
      if (nqTrait && !normalizeVi(t.name).includes(nqTrait)) return false;
      return true;
    });

    const activeBonusList = Object.entries(local.bonusTraits).filter(([, cnt]) => cnt > 0);
    const solData = local.solutionData;

    root.innerHTML = `
      <div class="stack-md">
        <!-- Khung nhắc luật Thứ Hạng Tộc Hệ -->
        <div class="card" style="background: linear-gradient(90deg, rgba(226,180,75,0.12), rgba(6,182,212,0.08)); border-color: rgba(226,180,75,0.42); padding:12px 16px;">
          <div class="flex-row" style="align-items:flex-start;">
            ${
              thuHangAug
                ? `<img ${tipAttrs('augment', thuHangAug.apiName)} src="${iconUrl(thuHangAug.iconPath, thuHangAug.name)}" style="width:44px;height:44px;border-radius:9px;border:1px solid var(--accent-gold);flex-shrink:0;" />`
                : ''
            }
            <div>
              <div style="font-weight:800; color:#fde047; font-size:14.5px;">
                🧩 Luật lõi: ${escapeHtml(thuHangAug?.name || 'Thứ Hạng Tộc Hệ')} (${escapeHtml(gd.setName || 'TFT')} • Bản ${escapeHtml(gd.patch || 'Mới nhất')})
              </div>
              <div style="font-size:13px; color:#f1f5f9; margin-top:2px;">
                ${escapeHtml(
                  thuHangAug?.desc ||
                    'Triển khai các tộc/hệ không độc nhất để mở khóa phần thưởng theo từng mốc tăng dần.'
                )}
              </div>
              <div style="font-size:12.5px; color:#fca5a5; margin-top:4px;">
                🚫 Tướng bị giới hạn (không xuất hiện trong đề xuất): <strong>Ziggs, Kobuko, Lulu, Tristana, Seraphine</strong>
              </div>
            </div>
          </div>
        </div>

        <div class="grid-2" style="grid-template-columns: 0.95fr 1.25fr; align-items: start;">
          <!-- CỘT TRÁI: NHẬP NHANH TRẠNG THÁI -->
          <div class="card stack-md">
            <div class="card-title">
              <span>⚙️ Trạng thái bàn cờ hiện tại</span>
              <button id="gtResetAll" class="btn-sm btn-danger">↻ Làm mới nhanh</button>
            </div>

            <!-- 1. Cấp độ -->
            <div class="stack-sm">
              <div class="flex-between">
                <strong>1. Cấp độ hiện tại</strong>
                <span class="muted">Đã khóa: <strong>${lockedSlots} / ${local.level}</strong> ô sân</span>
              </div>
              <div class="pill-row">
                ${[5, 6, 7, 8, 9, 10]
                  .map(
                    (lv) =>
                      `<button class="pill-btn ${local.level === lv ? 'active' : ''}" data-gt-level="${lv}">Cấp ${lv}</button>`
                  )
                  .join('')}
              </div>
            </div>

            <!-- 2. Tướng bắt buộc giữ -->
            <div class="stack-sm">
              <div class="flex-between">
                <strong>2. Tướng bắt buộc giữ trên sân</strong>
                ${
                  local.lockedIds.size
                    ? `<button id="gtClearLocked" class="btn-sm btn-ghost">Xóa (${local.lockedIds.size})</button>`
                    : ''
                }
              </div>

              ${
                local.lockedIds.size
                  ? `<div class="flex-row" style="padding:7px; background:var(--bg-root); border-radius:8px;">
                      ${Array.from(local.lockedIds)
                        .map((id) => champMap.get(id))
                        .filter(Boolean)
                        .map(
                          (c) => `
                          <button class="btn-sm" data-gt-unlock="${escapeHtml(c.apiName)}" ${tipAttrs('champion', c.apiName)} style="display:inline-flex;align-items:center;gap:5px;border-color:var(--accent-gold);">
                            <img class="${costClass(c.cost)}" src="${iconUrl(c.iconPath, c.name)}" style="width:20px;height:20px;border-radius:4px;border:2px solid transparent;" />
                            <span>${escapeHtml(c.name)} ×</span>
                          </button>
                        `
                        )
                        .join('')}
                    </div>`
                  : `<div class="muted">Bấm vào tướng bên dưới để giữ lại chủ lực hoặc tướng 2 sao đang có.</div>`
              }

              <div class="flex-row">
                <div class="search-bar-row" style="flex:1;min-width:190px;">
                  <input id="gtChampSearch" type="text" placeholder="Tìm tên tướng hoặc tộc/hệ..." value="${escapeHtml(local.champSearch)}" />
                  <button id="gtChampSearchClear" type="button" class="btn-sm btn-danger btn-quick-clear" title="Xóa tìm kiếm tướng">✕</button>
                </div>
                <select id="gtCostFilter" style="width:98px;">
                  <option value="ALL" ${local.champCostFilter === 'ALL' ? 'selected' : ''}>Mọi giá</option>
                  ${[1, 2, 3, 4, 5, ...(champions.some((c) => Number(c.cost) === 7) ? [7] : [])]
                    .map((c) => `<option value="${c}" ${String(local.champCostFilter) === String(c) ? 'selected' : ''}>${c} vàng</option>`)
                    .join('')}
                </select>
              </div>

              <div class="icon-grid" style="max-height:190px;">
                ${filteredChamps
                  .map((c) => {
                    const isLocked = local.lockedIds.has(c.apiName);
                    return `
                      <div class="icon-tile ${costClass(c.cost)} ${isLocked ? 'selected' : ''}" data-gt-lock="${escapeHtml(c.apiName)}" ${tipAttrs('champion', c.apiName)}>
                        <img class="${costClass(c.cost)}" src="${iconUrl(c.iconPath, c.name)}" loading="lazy" />
                        <span>${escapeHtml(c.name)} (${c.cost}v)</span>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            </div>

            <!-- 3. Ấn tộc/hệ & Hình nộm / Golem -->
            <div class="stack-sm">
              <div class="flex-between">
                <strong>3. Ấn tộc/hệ &amp; Cộng dồn Hình nộm / Golem</strong>
                ${
                  activeBonusList.length
                    ? `<button id="gtClearBonuses" class="btn-sm btn-ghost">Xóa ấn</button>`
                    : ''
                }
              </div>

              ${
                activeBonusList.length
                  ? `<div class="flex-row" style="padding:7px; background:var(--bg-root); border-radius:8px;">
                      ${activeBonusList
                        .map(([name, cnt]) => {
                          const tr = traits.find((t) => t.name === name);
                          const ic = tr ? findEmblemIconForTrait(tr, emblems) : '';
                          return `
                            <span ${tipAttrs('trait', name)} style="display:inline-flex;align-items:center;gap:5px;padding:3px 7px;background:var(--bg-elevated);border:1px solid var(--accent-gold);border-radius:999px;font-size:12px;font-weight:700;">
                              ${ic ? `<img src="${iconUrl(ic, name)}" style="width:16px;height:16px;border-radius:3px;" />` : ''}
                              <span>${escapeHtml(name)} +${cnt}</span>
                              <button class="btn-sm" style="padding:0 5px;" data-gt-bonus-adj="${escapeHtml(name)}:-1">−</button>
                              <button class="btn-sm" style="padding:0 5px;" data-gt-bonus-adj="${escapeHtml(name)}:+1">+</button>
                            </span>
                          `;
                        })
                        .join('')}
                    </div>`
                  : `<div class="muted">Chọn ấn hoặc bấm + để cộng dồn nhiều ấn / tộc hệ từ Hình nộm.</div>`
              }

              <div class="search-bar-row">
                <input id="gtTraitSearch" type="text" placeholder="Tìm nhanh tên tộc/hệ hoặc ấn..." value="${escapeHtml(local.traitSearch)}" />
                <button id="gtTraitSearchClear" type="button" class="btn-sm btn-danger btn-quick-clear" title="Xóa tìm kiếm tộc/hệ">✕</button>
              </div>

              <div class="icon-grid" style="max-height:155px;">
                ${selectableTraits
                  .map((tr) => {
                    const cnt = local.bonusTraits[tr.name] || 0;
                    const ic = findEmblemIconForTrait(tr, emblems);
                    return `
                      <div class="icon-tile ${cnt > 0 ? 'selected' : ''}" data-gt-add-trait="${escapeHtml(tr.name)}" ${tipAttrs('trait', tr.name)}>
                        <img src="${iconUrl(ic, tr.name)}" loading="lazy" />
                        <span>${escapeHtml(tr.name)}${cnt > 0 ? ` (+${cnt})` : ''}</span>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            </div>

            <!-- 4. 2 nút gạt tùy chọn -->
            <div class="stack-sm">
              <label class="switch-row">
                <div>
                  <div style="font-weight:700;">Bỏ qua tướng 5 vàng</div>
                  <div class="muted">Tự bật khi chọn Cấp 7 trở xuống để tránh bài khó roll</div>
                </div>
                <input id="gtNo5Cost" class="toggle-switch" type="checkbox" ${local.excludeFiveCost ? 'checked' : ''} />
              </label>

              <label class="switch-row">
                <div>
                  <div style="font-weight:700;">Không tính tộc/hệ độc nhất chỉ có 1 tướng</div>
                  <div class="muted">Khớp chuẩn điều kiện lõi Thứ Hạng Tộc Hệ</div>
                </div>
                <input id="gtNoUnique" class="toggle-switch" type="checkbox" ${local.excludeUniqueTraits ? 'checked' : ''} />
              </label>
            </div>

            <!-- 5. Chế độ tối ưu -->
            <div class="stack-sm">
              <strong>4. Chế độ tối ưu</strong>
              <div class="stack-sm">
                <button class="pill-btn ${local.mode === 'trait_ladder' ? 'active' : ''}" data-gt-mode="trait_ladder" style="text-align:left;border-radius:8px;">
                  💎 Tối ưu cho lõi Thứ Hạng Tộc Hệ (nhiều mốc &amp; đẩy bậc cao)
                </button>
                <button class="pill-btn ${local.mode === 'max_bronze' ? 'active' : ''}" data-gt-mode="max_bronze" style="text-align:left;border-radius:8px;">
                  🥉 Tối đa số mốc Đồng (hợp lõi Tất Tay Bậc Đồng)
                </button>
                <button class="pill-btn ${local.mode === 'target_count' ? 'active' : ''}" data-gt-mode="target_count" style="text-align:left;border-radius:8px;">
                  🎯 Kích đủ số lượng tộc/hệ mục tiêu (chọn 6 – 10)
                </button>
              </div>

              ${
                local.mode === 'target_count'
                  ? `<div class="flex-between" style="padding:8px 10px;background:var(--bg-root);border-radius:8px;">
                      <span style="font-weight:700;">Số tộc/hệ mục tiêu:</span>
                      <div class="flex-row">
                        ${[6, 7, 8, 9, 10]
                          .map(
                            (n) =>
                              `<button class="btn-sm ${local.targetCount === n ? 'btn-primary' : ''}" data-gt-target="${n}">${n}</button>`
                          )
                          .join('')}
                      </div>
                    </div>`
                  : ''
              }
            </div>

            <button id="gtRunSolver" class="btn-primary" style="padding:11px;font-size:15px;" ${local.loading ? 'disabled' : ''}>
              ${local.loading ? '⏳ Đang tính toán đội hình tối ưu...' : '⚡ Tìm đội hình tối ưu'}
            </button>
          </div>

          <!-- CỘT PHẢI: TOP 3 PHƯƠNG ÁN -->
          <div class="card stack-md solver-results-sticky">
            <div class="card-title">
              <span>🏆 Top 3 phương án tốt nhất</span>
              ${
                solData
                  ? `<span style="color:#6ee7b7;font-size:12.5px;font-weight:700;">✓ Tìm xong trong ${solData.elapsedMs} ms</span>`
                  : `<span class="muted">Chọn thông số rồi bấm "Tìm đội hình tối ưu"</span>`
              }
            </div>

            ${
              solData && solData.results?.length
                ? `<div class="stack-md">
                    ${solData.results
                      .map(
                        (sol, idx) => `
                      <div class="card stack-md" style="background:var(--bg-elevated); border-color:${idx === 0 ? 'var(--accent-gold)' : 'var(--border-subtle)'};">
                        <div class="flex-between" style="flex-wrap:wrap;">
                          <div class="flex-row">
                            <span style="background:${idx === 0 ? 'var(--accent-gold)' : 'var(--bg-root)'}; color:${idx === 0 ? '#0b0f19' : '#f1f5f9'}; padding:3px 10px; border-radius:999px; font-weight:800;">
                              Phương án #${idx + 1}
                            </span>
                            <strong>${sol.summary.activeCount} tộc/hệ</strong>
                            <span class="muted">(${sol.summary.totalSlotsUsed}/${solData.level} ô sân)</span>
                          </div>
                          <div class="flex-row">
                            <span class="patch-pill" style="color:#fde047;">
                              🪙 Mua thêm: <strong>${sol.summary.addedGoldCost} vàng</strong> (${sol.summary.addedCount} tướng)
                            </span>
                            <button class="btn-sm btn-cyan" data-gt-copy="${idx}">📋 Copy Mã</button>
                            <button class="btn-sm btn-emerald" data-gt-save="${idx}">💾 Lưu thành Giáo án</button>
                          </div>
                        </div>

                        <!-- Mốc tộc hệ phân màu Đồng / Bạc / Vàng / Kim Cương -->
                        <div class="flex-row">
                          ${sol.activeTraits
                            .map(
                              (t) => `
                            <span class="trait-badge trait-tier-${t.tier}" ${tipAttrs('trait', t.name)}>
                              <img src="${iconUrl(t.iconPath, t.name)}" />
                              <span>${escapeHtml(t.name)} ${t.count}/${t.minUnits}</span>
                              <span style="opacity:0.85;font-size:11px;">(${TIER_LABEL_VI[t.tier] || ''})</span>
                            </span>
                          `
                            )
                            .join('')}
                        </div>

                        <!-- Tướng đang có -->
                        ${
                          sol.lockedChampions.length
                            ? `<div class="stack-sm">
                                <div style="font-weight:700; color:#6ee7b7; font-size:13px;">✅ Tướng đang có (${sol.lockedChampions.length}):</div>
                                <div class="solver-champ-grid">
                                  ${sol.lockedChampions
                                    .map(
                                      (c) => `
                                    <div class="solver-champ-card" ${tipAttrs('champion', c.apiName)}>
                                      <span class="solver-champ-cost">${c.cost}v</span>
                                      <img class="${costClass(c.cost)}" src="${iconUrl(c.iconPath, c.name)}" />
                                      <div class="solver-champ-name">${escapeHtml(c.name)}</div>
                                      <div class="solver-champ-traits">${escapeHtml(c.traits.join(' • '))}</div>
                                    </div>
                                  `
                                    )
                                    .join('')}
                                </div>
                              </div>`
                            : ''
                        }

                        <!-- Tướng cần mua thêm -->
                        <div class="stack-sm">
                          <div style="font-weight:700; color:#fde047; font-size:13px;">
                            🛒 Tướng cần mua thêm (sắp theo 1 → 5 vàng):
                          </div>
                          ${
                            sol.addedChampions.length
                              ? `<div class="solver-champ-grid">
                                  ${sol.addedChampions
                                    .map(
                                      (c) => `
                                    <div class="solver-champ-card" ${tipAttrs('champion', c.apiName)}>
                                      <span class="solver-champ-cost">${c.cost}v</span>
                                      <img class="${costClass(c.cost)}" src="${iconUrl(c.iconPath, c.name)}" />
                                      <div class="solver-champ-name">${escapeHtml(c.name)}</div>
                                      <div class="solver-champ-traits">${escapeHtml(c.traits.join(' • '))}</div>
                                    </div>
                                  `
                                    )
                                    .join('')}
                                </div>`
                              : `<div class="muted">Bàn cờ hiện tại của bạn đã đủ điều kiện, không cần mua thêm tướng nào!</div>`
                          }
                        </div>
                      </div>
                    `
                      )
                      .join('')}
                  </div>`
                : `<div class="card" style="background:var(--bg-elevated); padding:32px; text-align:center;">
                    <div style="font-size:32px; margin-bottom:8px;">🧩</div>
                    <strong>Sẵn sàng giải bài Toán Tộc/Hệ!</strong>
                    <div class="muted" style="margin-top:6px;">
                      Chọn cấp độ, tướng muốn giữ, ấn đang có (nếu có) ở cột bên trái rồi bấm <strong>"⚡ Tìm đội hình tối ưu"</strong> để nhận ngay 3 phương án rẻ nhất và ít phải xoay bài nhất.
                    </div>
                  </div>`
            }
          </div>
        </div>
      </div>
    `;

    // Bind events
    document.getElementById('gtResetAll').addEventListener('click', () => {
      local.level = 8;
      local.excludeFiveCost = false;
      local.excludeUniqueTraits = true;
      local.lockedIds.clear();
      local.bonusTraits = {};
      local.solutionData = null;
      render();
    });

    root.querySelectorAll('[data-gt-level]').forEach((b) =>
      b.addEventListener('click', () => {
        const nextLv = Number(b.dataset.gtLevel);
        local.level = nextLv;
        local.excludeFiveCost = nextLv <= 7;
        if (getLockedSlots(champMap) > nextLv) {
          const kept = Array.from(local.lockedIds);
          while (kept.length && getLockedSlots(champMap) > nextLv) {
            local.lockedIds.delete(kept.pop());
          }
          window.TFT_HUB.helpers.showToast(`Đã tự gỡ bớt tướng khóa thừa để khớp số ô cấp ${nextLv}.`, 'info');
        }
        render();
      })
    );

    const clearLockedBtn = document.getElementById('gtClearLocked');
    if (clearLockedBtn) {
      clearLockedBtn.addEventListener('click', () => {
        local.lockedIds.clear();
        render();
      });
    }

    root.querySelectorAll('[data-gt-unlock]').forEach((b) =>
      b.addEventListener('click', () => {
        local.lockedIds.delete(b.dataset.gtUnlock);
        render();
      })
    );

    const cs = document.getElementById('gtChampSearch');
    const applyGtChampSearch = (el) => {
      local.champSearch = el.value;
      const pos = el.selectionStart;
      render();
      const next = document.getElementById('gtChampSearch');
      if (next) {
        next.focus();
        if (typeof pos === 'number') next.setSelectionRange(pos, pos);
      }
    };
    cs.addEventListener('input', (e) => {
      if (e.isComposing) return;
      applyGtChampSearch(e.target);
    });
    cs.addEventListener('compositionend', (e) => applyGtChampSearch(e.target));
    const csClear = document.getElementById('gtChampSearchClear');
    if (csClear) {
      csClear.addEventListener('click', () => {
        local.champSearch = '';
        local.champCostFilter = 'ALL';
        render();
      });
    }

    document.getElementById('gtCostFilter').addEventListener('change', (e) => {
      local.champCostFilter = e.target.value;
      render();
    });

    root.querySelectorAll('[data-gt-lock]').forEach((tile) =>
      tile.addEventListener('click', () => {
        const id = tile.dataset.gtLock;
        if (local.lockedIds.has(id)) {
          local.lockedIds.delete(id);
        } else {
          const c = champMap.get(id);
          const needSlots = Number(c?.slots) || 1;
          if (getLockedSlots(champMap) + needSlots > local.level) {
            window.TFT_HUB.helpers.showToast(`Cấp ${local.level} chỉ xếp tối đa ${local.level} ô tướng trên sân.`, 'danger');
            return;
          }
          local.lockedIds.add(id);
        }
        render();
      })
    );

    const clearBonusesBtn = document.getElementById('gtClearBonuses');
    if (clearBonusesBtn) {
      clearBonusesBtn.addEventListener('click', () => {
        local.bonusTraits = {};
        render();
      });
    }

    root.querySelectorAll('[data-gt-bonus-adj]').forEach((b) =>
      b.addEventListener('click', () => {
        const [name, deltaStr] = b.dataset.gtBonusAdj.split(':');
        const next = Math.max(0, (local.bonusTraits[name] || 0) + Number(deltaStr));
        if (next === 0) delete local.bonusTraits[name];
        else local.bonusTraits[name] = next;
        render();
      })
    );

    const ts = document.getElementById('gtTraitSearch');
    const applyGtTraitSearch = (el) => {
      local.traitSearch = el.value;
      const pos = el.selectionStart;
      render();
      const next = document.getElementById('gtTraitSearch');
      if (next) {
        next.focus();
        if (typeof pos === 'number') next.setSelectionRange(pos, pos);
      }
    };
    ts.addEventListener('input', (e) => {
      if (e.isComposing) return;
      applyGtTraitSearch(e.target);
    });
    ts.addEventListener('compositionend', (e) => applyGtTraitSearch(e.target));
    const tsClear = document.getElementById('gtTraitSearchClear');
    if (tsClear) {
      tsClear.addEventListener('click', () => {
        local.traitSearch = '';
        render();
      });
    }

    root.querySelectorAll('[data-gt-add-trait]').forEach((tile) => {
      tile.addEventListener('click', () => {
        const name = tile.dataset.gtAddTrait;
        local.bonusTraits[name] = (local.bonusTraits[name] || 0) + 1;
        render();
      });
      tile.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const name = tile.dataset.gtAddTrait;
        const next = Math.max(0, (local.bonusTraits[name] || 0) - 1);
        if (next === 0) delete local.bonusTraits[name];
        else local.bonusTraits[name] = next;
        render();
      });
    });

    document.getElementById('gtNo5Cost').addEventListener('change', (e) => {
      local.excludeFiveCost = e.target.checked;
      render();
    });
    document.getElementById('gtNoUnique').addEventListener('change', (e) => {
      local.excludeUniqueTraits = e.target.checked;
      render();
    });

    root.querySelectorAll('[data-gt-mode]').forEach((b) =>
      b.addEventListener('click', () => {
        local.mode = b.dataset.gtMode;
        render();
      })
    );

    root.querySelectorAll('[data-gt-target]').forEach((b) =>
      b.addEventListener('click', () => {
        local.targetCount = Number(b.dataset.gtTarget);
        render();
      })
    );

    document.getElementById('gtRunSolver').addEventListener('click', runSolver);

    root.querySelectorAll('[data-gt-copy]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.gtCopy);
        const sol = solData?.results?.[idx];
        if (!sol) return;
        const unitApis = [...sol.lockedChampions, ...sol.addedChampions].map((c) => c.apiName);
        const code = window.TFT_HUB.helpers.encodeTeamPlannerCode(unitApis);
        if (!code) {
          window.TFT_HUB.helpers.showToast('Không thể tạo Mã Team Planner cho phương án này.', 'danger');
          return;
        }
        window.TFT_HUB.helpers.copyText(code, `Đã copy Mã Team Planner (Phương án #${idx + 1})!`, b);
      })
    );

    root.querySelectorAll('[data-gt-save]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.gtSave);
        const sol = solData?.results?.[idx];
        if (sol) saveSolutionAsComp(sol, idx);
      })
    );
  }

  window.TFT_HUB.tabs.giaitoche = { render };
})();
