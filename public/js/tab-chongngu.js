(() => {
  const PHASES = ['Đầu game', 'Giữa game', 'Cuối game', 'Tâm lý'];

  const local = {
    rank: 4,
    compName: '',
    augments: ['', '', ''],
    mode: 'Rank',
    errorTagIds: new Set(),
    description: '',
    screenshots: [], // { filename, url }
    aiResult: null,
    aiLoading: false,
    summaryResult: null,
    summaryLoading: false,
  };

  function openAugmentPicker(slotIndex) {
    const { escapeHtml, normalizeVi, iconUrl, tipAttrs, openModal, closeModal } = window.TFT_HUB.helpers;
    const augs = window.TFT_HUB.state.gameData?.augments || [];
    let q = '';

    const box = openModal(`
      <div class="stack-md">
        <div class="flex-between">
          <h3 style="margin:0;">✨ Chọn Lõi nâng cấp #${slotIndex + 1}</h3>
          <button id="apClose" class="btn-sm">Đóng</button>
        </div>
        <input id="apSearch" type="text" placeholder="Gõ tên lõi tiếng Việt..." />
        <div id="apGrid" class="icon-grid" style="max-height:330px;"></div>
        <div class="flex-between">
          <button id="apClear" class="btn-sm btn-danger">Xóa lõi ở ô này</button>
          <span class="muted">Bấm vào lõi để chọn</span>
        </div>
      </div>
    `);

    function renderGrid() {
      const nq = normalizeVi(q);
      const list = nq ? augs.filter((a) => normalizeVi(a.name).includes(nq)) : augs;
      const grid = box.querySelector('#apGrid');
      grid.innerHTML = list
        .slice(0, 90)
        .map(
          (a) => `
          <div class="icon-tile" data-ap-name="${escapeHtml(a.name)}" ${tipAttrs('augment', a.apiName)}>
            <img src="${iconUrl(a.iconPath, a.name)}" />
            <span>${escapeHtml(a.name)}</span>
          </div>
        `
        )
        .join('');
      grid.querySelectorAll('[data-ap-name]').forEach((el) => {
        el.addEventListener('click', () => {
          local.augments[slotIndex] = el.dataset.apName;
          closeModal();
          render();
        });
      });
    }

    renderGrid();
    box.querySelector('#apSearch').addEventListener('input', (e) => {
      q = e.target.value;
      renderGrid();
    });
    box.querySelector('#apClear').addEventListener('click', () => {
      local.augments[slotIndex] = '';
      closeModal();
      render();
    });
    box.querySelector('#apClose').addEventListener('click', closeModal);
  }

  function openAddErrorTagModal() {
    const { escapeHtml, openModal, closeModal, apiJson, showToast } = window.TFT_HUB.helpers;
    const box = openModal(`
      <div class="stack-md">
        <div class="flex-between">
          <h3 style="margin:0;">+ Thêm thẻ lỗi mới</h3>
          <button id="aeClose" class="btn-sm">Đóng</button>
        </div>
        <div class="stack-sm">
          <label style="font-weight:700;">Giai đoạn</label>
          <select id="aePhase">
            ${PHASES.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('')}
          </select>
        </div>
        <div class="stack-sm">
          <label style="font-weight:700;">Tên thẻ lỗi</label>
          <input id="aeLabel" type="text" placeholder="Ví dụ: Quên đổi góc chủ lực ở top 3" />
        </div>
        <div class="stack-sm">
          <label style="font-weight:700;">Phác đồ phòng tránh (tùy chọn)</label>
          <textarea id="aeMitigation" rows="3" placeholder="Cách xử lý để không lặp lại lỗi này..."></textarea>
        </div>
        <div class="flex-between">
          <span></span>
          <button id="aeSave" class="btn-primary">Thêm thẻ lỗi</button>
        </div>
      </div>
    `);

    box.querySelector('#aeClose').addEventListener('click', closeModal);
    box.querySelector('#aeSave').addEventListener('click', async () => {
      const phase = box.querySelector('#aePhase').value;
      const label = box.querySelector('#aeLabel').value.trim();
      const mitigation = box.querySelector('#aeMitigation').value.trim();
      if (!label) {
        showToast('Vui lòng nhập tên thẻ lỗi.', 'danger');
        return;
      }
      const mistakes = window.TFT_HUB.state.mistakes;
      const newTag = {
        id: `e_custom_${Date.now()}`,
        phase,
        label,
        mitigation: mitigation || 'Ghi nhớ kiểm tra lại tình huống này ở trận tiếp theo.',
      };
      const saved = await apiJson('/api/mistakes', {
        method: 'PUT',
        body: JSON.stringify({ ...mistakes, errorTags: [...mistakes.errorTags, newTag] }),
      });
      window.TFT_HUB.state.mistakes = saved;
      local.errorTagIds.add(newTag.id);
      closeModal();
      showToast('Đã thêm thẻ lỗi mới!', 'good');
      render();
    });
  }

  function openEditProtocolsModal() {
    const { escapeHtml, openModal, closeModal, apiJson, showToast } = window.TFT_HUB.helpers;
    const mistakes = window.TFT_HUB.state.mistakes;
    const draftTags = JSON.parse(JSON.stringify(mistakes.errorTags || []));

    const box = openModal(`
      <div class="stack-md">
        <div class="flex-between">
          <h3 style="margin:0;">✏️ Tùy chỉnh bộ phác đồ giảm thiểu rủi ro</h3>
          <button id="epClose" class="btn-sm">Đóng</button>
        </div>
        <div class="muted">Bạn có thể sửa lại nội dung phác đồ gợi ý cho từng thẻ lỗi theo đúng phong cách chơi của mình.</div>
        <div class="stack-md" style="max-height:380px;overflow-y:auto;">
          ${draftTags
            .map(
              (t, idx) => `
            <div class="card" style="background:var(--bg-elevated);padding:10px;">
              <div style="font-weight:700;margin-bottom:4px;">[${escapeHtml(t.phase)}] ${escapeHtml(t.label)}</div>
              <textarea data-ep-idx="${idx}" rows="2">${escapeHtml(t.mitigation || '')}</textarea>
            </div>
          `
            )
            .join('')}
        </div>
        <div class="flex-between">
          <span></span>
          <button id="epSave" class="btn-primary">Lưu toàn bộ phác đồ</button>
        </div>
      </div>
    `);

    box.querySelector('#epClose').addEventListener('click', closeModal);
    box.querySelector('#epSave').addEventListener('click', async () => {
      box.querySelectorAll('[data-ep-idx]').forEach((ta) => {
        draftTags[Number(ta.dataset.epIdx)].mitigation = ta.value.trim();
      });
      const saved = await apiJson('/api/mistakes', {
        method: 'PUT',
        body: JSON.stringify({ ...mistakes, errorTags: draftTags }),
      });
      window.TFT_HUB.state.mistakes = saved;
      closeModal();
      showToast('Đã lưu bộ phác đồ!', 'good');
      render();
    });
  }

  function openMatchDetailModal(m) {
    const { escapeHtml, openModal, closeModal, pinRule } = window.TFT_HUB.helpers;
    const tagMap = new Map((window.TFT_HUB.state.mistakes.errorTags || []).map((t) => [t.id, t]));
    const box = openModal(`
      <div class="stack-md">
        <div class="flex-between">
          <h3 style="margin:0;">Top ${m.rank} — ${escapeHtml(m.compName || 'Không ghi tên bài')} (${escapeHtml(m.mode)})</h3>
          <button id="mdClose" class="btn-sm">Đóng</button>
        </div>
        <div class="muted">Lõi đã chọn: ${(m.augments || []).filter(Boolean).map(escapeHtml).join(' • ') || 'Không có'}</div>
        ${
          (m.errorTagIds || []).length
            ? `<div class="flex-row">${m.errorTagIds
                .map((id) => `<span class="error-pill">${escapeHtml(tagMap.get(id)?.label || id)}</span>`)
                .join('')}</div>`
            : ''
        }
        ${m.description ? `<div class="card" style="background:var(--bg-elevated);padding:10px;"><strong>Mô tả:</strong> ${escapeHtml(m.description)}</div>` : ''}
        ${
          (m.screenshots || []).length
            ? `<div class="flex-row">${m.screenshots
                .map((s) => `<img src="${escapeHtml(s.url)}" style="max-width:100%;max-height:220px;border-radius:8px;border:1px solid var(--border-strong);" />`)
                .join('')}</div>`
            : ''
        }
        ${
          m.aiAnalysis
            ? `<div class="card" style="background:var(--bg-elevated);padding:12px;" class="stack-sm">
                <div style="color:#fda4af;font-weight:700;">1. Bước ngoặt sai lầm chí mạng:</div>
                <div style="margin-bottom:8px;">${escapeHtml(m.aiAnalysis.turningPoint)}</div>
                <div style="color:#6ee7b7;font-weight:700;">2. Phương án giảm thiểu rủi ro tối ưu:</div>
                <div style="margin-bottom:8px;">${escapeHtml(m.aiAnalysis.mitigation)}</div>
                <div style="color:#fde047;font-weight:700;">3. Luật Chống Ngu:</div>
                <div class="flex-between" style="margin-top:4px;">
                  <strong>"${escapeHtml(m.aiAnalysis.rule)}"</strong>
                  <button id="mdPinRule" class="btn-sm btn-primary">📌 Ghim luật</button>
                </div>
              </div>`
            : ''
        }
      </div>
    `);
    box.querySelector('#mdClose').addEventListener('click', closeModal);
    const pinBtn = box.querySelector('#mdPinRule');
    if (pinBtn) {
      pinBtn.addEventListener('click', () => pinRule(m.aiAnalysis.rule));
    }
  }

  async function uploadImageFile(file) {
    const { apiJson, showToast } = window.TFT_HUB.helpers;
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const saved = await apiJson('/api/screenshots', {
          method: 'POST',
          body: JSON.stringify({ dataUrl: reader.result }),
        });
        local.screenshots.push(saved);
        showToast('Đã dán ảnh chụp màn hình!', 'good');
        render();
      } catch (err) {
        showToast(err.message, 'danger');
      }
    };
    reader.readAsDataURL(file);
  }

  function render() {
    const root = document.getElementById('tab-chongngu');
    if (!root) return;
    const {
      escapeHtml,
      iconUrl,
      tipAttrs,
      showToast,
      apiJson,
      renderTuHuyetBar,
      pinRule,
      triggerCooldownModal,
      getGameMaps,
    } = window.TFT_HUB.helpers;
    const { comps, matches, mistakes } = window.TFT_HUB.state;
    const { augMap } = getGameMaps();
    const augByName = new Map(Array.from(augMap.values()).map((a) => [a.name, a]));

    const isBot4 = Number(local.rank) >= 6;
    const errorTags = mistakes.errorTags || [];
    const tagMap = new Map(errorTags.map((t) => [t.id, t]));
    const selectedTags = Array.from(local.errorTagIds).map((id) => tagMap.get(id)).filter(Boolean);

    const totalGames = matches.length;
    const top4Count = matches.filter((m) => Number(m.rank) <= 4).length;
    const avgRankNum = totalGames ? matches.reduce((acc, m) => acc + Number(m.rank), 0) / totalGames : null;
    const avgRank = avgRankNum !== null ? avgRankNum.toFixed(2) : '—';
    const avpColor = avgRankNum === null ? '#f7d774' : avgRankNum <= 4.2 ? '#6ee7b7' : avgRankNum <= 4.7 ? '#f7d774' : '#fda4af';
    const bot4Matches = matches.filter((m) => Number(m.rank) >= 6);

    root.innerHTML = `
      <div class="grid-2" style="grid-template-columns: 1.15fr 0.85fr; align-items: start;">
        <div class="stack-md">
          <!-- Khu vực nhập kết quả trận -->
          <div class="card stack-md">
            <div class="card-title">
              <span>📝 Ghi nhận kết quả trận đấu</span>
              <div class="pill-row">
                ${['Rank', 'Scrim', 'Giải']
                  .map(
                    (mode) =>
                      `<button class="pill-btn ${local.mode === mode ? 'active' : ''}" data-cn-mode="${mode}">${mode}</button>`
                  )
                  .join('')}
              </div>
            </div>

            <div>
              <div style="font-weight:700;margin-bottom:6px;">Thứ hạng trận vừa rồi (chọn 6, 7 hoặc 8 sẽ tự mở Khám nghiệm Bot 4):</div>
              <div class="rank-grid">
                ${[1, 2, 3, 4, 5, 6, 7, 8]
                  .map((r) => {
                    let cls = '';
                    if (local.rank === r) cls = r <= 4 ? 'active-top4' : r === 5 ? 'active-5' : 'active-bot4';
                    return `<button class="rank-btn ${cls}" data-cn-rank="${r}">#${r}</button>`;
                  })
                  .join('')}
              </div>
            </div>

            <div class="grid-2">
              <div class="stack-sm">
                <label style="font-weight:700;">Bài đã chơi</label>
                <input id="cnCompName" list="cnCompDatalist" type="text" value="${escapeHtml(local.compName)}" placeholder="Chọn từ kho hoặc gõ tên bài..." />
                <datalist id="cnCompDatalist">
                  ${comps.map((c) => `<option value="${escapeHtml(c.name)}"></option>`).join('')}
                </datalist>
              </div>
              <div class="stack-sm">
                <label style="font-weight:700;">3 Lõi nâng cấp đã chọn</label>
                <div class="flex-row">
                  ${[0, 1, 2]
                    .map((idx) => {
                      const val = local.augments[idx];
                      const augObj = augByName.get(val);
                      return `
                        <button class="btn-sm" data-cn-aug="${idx}" ${augObj ? tipAttrs('augment', augObj.apiName) : ''} style="flex:1;min-width:90px;display:flex;align-items:center;gap:5px;justify-content:center;">
                          ${augObj ? `<img src="${iconUrl(augObj.iconPath, augObj.name)}" style="width:18px;height:18px;border-radius:4px;" />` : ''}
                          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(val || `Lõi ${idx + 1}`)}</span>
                        </button>
                      `;
                    })
                    .join('')}
                </div>
              </div>
            </div>

            ${
              isBot4
                ? `
              <!-- Khám nghiệm Bot 4 -->
              <div class="card stack-md" style="background: rgba(244, 63, 94, 0.06); border-color: rgba(244, 63, 94, 0.4);">
                <div class="flex-between">
                  <strong style="color:#fda4af; font-size:15px;">🔬 KHÁM NGHIỆM BOT 4 (Top ${local.rank})</strong>
                  <div class="flex-row">
                    <button id="cnAddErrorTag" class="btn-sm">+ Thêm thẻ lỗi</button>
                    <button id="cnEditProtocols" class="btn-sm">✏️ Sửa phác đồ</button>
                  </div>
                </div>

                <!-- Thẻ lỗi theo 4 giai đoạn -->
                <div class="stack-sm">
                  ${PHASES.map((phase) => {
                    const phaseTags = errorTags.filter((t) => t.phase === phase);
                    if (!phaseTags.length) return '';
                    return `
                      <div>
                        <div class="muted" style="font-weight:700;margin-bottom:4px;">${escapeHtml(phase)}:</div>
                        <div class="flex-row">
                          ${phaseTags
                            .map((t) => {
                              const active = local.errorTagIds.has(t.id);
                              return `<button class="pill-btn ${active ? 'active' : ''}" data-cn-tag="${escapeHtml(t.id)}" style="${active ? 'border-color:#f43f5e;background:rgba(244,63,94,0.22);color:#fecdd3;' : ''}">${escapeHtml(t.label)}</button>`;
                            })
                            .join('')}
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>

                <!-- Phác đồ giảm thiểu rủi ro Offline -->
                <div class="card" style="background:var(--bg-surface); padding:12px;">
                  <strong style="color:#6ee7b7;">🛡️ Phác đồ giảm thiểu rủi ro (Gợi ý ngoại tuyến)</strong>
                  <div class="stack-sm" style="margin-top:6px;">
                    ${
                      selectedTags.length
                        ? selectedTags
                            .map(
                              (t) =>
                                `<div style="font-size:13px;padding:6px 8px;background:var(--bg-root);border-radius:7px;border-left:3px solid var(--accent-good);">
                                  <strong>${escapeHtml(t.label)}:</strong> ${escapeHtml(t.mitigation)}
                                </div>`
                            )
                            .join('')
                        : `<div class="muted">Chọn các thẻ lỗi phía trên để xem ngay cách khắc phục cho trận sau.</div>`
                    }
                  </div>
                </div>

                <!-- Khu vực AI Coach Mổ Băng -->
                <div class="card stack-md" style="background:var(--bg-surface); padding:12px;">
                  <div class="flex-between">
                    <strong style="color:#67e8f9;">🤖 AI Coach Mổ Băng (Gemini)</strong>
                    <button id="cnAnalyzeAi" class="btn-cyan" ${local.aiLoading ? 'disabled' : ''}>
                      ${local.aiLoading ? '⏳ Đang phân tích...' : '🔍 Phân tích sâu với AI'}
                    </button>
                  </div>

                  <textarea id="cnDesc" rows="3" placeholder="Mô tả nhanh tình huống trận thua (ví dụ: Vòng 4-1 còn 35 máu, cầm 40 vàng nhưng chần chừ không roll...)"></textarea>

                  <div id="cnPasteZone" class="paste-zone" tabindex="0">
                    <div>📸 Bấm vào đây rồi nhấn <strong>Ctrl + V</strong> để dán trực tiếp ảnh chụp màn hình game</div>
                    <div class="muted" style="margin-top:4px;">Hoặc bấm <label for="cnFileInput" style="color:#67e8f9;cursor:pointer;text-decoration:underline;">chọn ảnh từ máy</label></div>
                    <input id="cnFileInput" type="file" accept="image/*" class="hidden" />
                  </div>

                  ${
                    local.screenshots.length
                      ? `<div class="flex-row">
                          ${local.screenshots
                            .map(
                              (s, i) => `
                            <div class="shot-thumb-wrap">
                              <img class="shot-thumb" src="${escapeHtml(s.url)}" />
                              <button class="shot-del" data-cn-del-shot="${i}" title="Xóa ảnh">×</button>
                            </div>
                          `
                            )
                            .join('')}
                        </div>`
                      : ''
                  }

                  ${
                    local.aiResult
                      ? `
                    <div class="card stack-sm" style="background:var(--bg-elevated);border-color:rgba(6,182,212,0.5);">
                      <div><strong style="color:#fda4af;">1. Bước ngoặt sai lầm chí mạng:</strong><br/>${escapeHtml(local.aiResult.turningPoint)}</div>
                      <div><strong style="color:#6ee7b7;">2. Phương án giảm thiểu rủi ro tối ưu:</strong><br/>${escapeHtml(local.aiResult.mitigation)}</div>
                      <div class="flex-between" style="background:var(--bg-root);padding:8px 10px;border-radius:8px;border:1px solid rgba(234,179,8,0.4);">
                        <div><strong style="color:#fde047;">3. Luật Chống Ngu:</strong> "${escapeHtml(local.aiResult.rule)}"</div>
                        <button id="cnPinAiRule" class="btn-sm btn-primary">📌 Ghim lên thanh cảnh báo</button>
                      </div>
                    </div>
                  `
                      : ''
                  }
                </div>
              </div>
            `
                : ''
            }

            <div class="flex-between">
              <span class="muted">${isBot4 ? 'Lưu trận cùng toàn bộ dữ liệu khám nghiệm' : 'Top 1–5: ghi nhanh vào lịch sử trận đấu'}</span>
              <button id="cnSaveMatch" class="btn-primary">💾 Lưu kết quả trận đấu</button>
            </div>
          </div>
        </div>

        <!-- Cột phải: Thống kê + AI tổng hợp 10 trận Bot 4 + Lịch sử -->
        <div class="stack-md">
          <div class="card stack-md">
            <div class="card-title">
              <span>📈 Phong độ &amp; Tổng hợp Bot 4</span>
              <button id="cnSummarize10" class="btn-cyan btn-sm" ${local.summaryLoading ? 'disabled' : ''}>
                ${local.summaryLoading ? '⏳ Đang tổng hợp...' : '🧠 AI tổng hợp 10 trận Bot 4 gần nhất'}
              </button>
            </div>

            <div class="kpi-grid">
              <div class="kpi-card">
                <div class="muted">Số trận đã ghi</div>
                <div class="kpi-value">${totalGames}</div>
              </div>
              <div class="kpi-card">
                <div class="muted">Tỉ lệ Top 4</div>
                <div class="kpi-value" style="color:#6ee7b7;">${totalGames ? Math.round((top4Count / totalGames) * 100) : 0}%</div>
              </div>
              <div class="kpi-card">
                <div class="muted">AVP (Hạng TB)</div>
                <div class="kpi-value" style="color:${avpColor};">${avgRank}</div>
              </div>
            </div>

            ${
              local.summaryResult
                ? `
              <div class="card stack-sm" style="background:var(--bg-elevated);border-color:rgba(6,182,212,0.5);">
                <div><strong style="color:#fda4af;">⚠️ Thói quen xấu lặp lại nhiều nhất:</strong><br/>${escapeHtml(local.summaryResult.topBadHabit)}</div>
                <div><strong style="color:#fde047;">📌 3 Nguyên tắc cần sửa trong phiên chơi tới:</strong></div>
                ${(local.summaryResult.principles || [])
                  .map(
                    (p, i) => `
                  <div class="flex-between" style="background:var(--bg-root);padding:7px 9px;border-radius:7px;">
                    <span style="font-size:13px;"><strong>#${i + 1}:</strong> ${escapeHtml(p)}</span>
                    <button class="btn-sm btn-primary" data-cn-pin-principle="${i}">📌 Ghim</button>
                  </div>
                `
                  )
                  .join('')}
              </div>
            `
                : ''
            }
          </div>

          <div class="card stack-sm">
            <div class="card-title">
              <span>🗂️ Lịch sử trận gần đây (${totalGames} • Bot 4: ${bot4Matches.length})</span>
            </div>
            <div class="stack-sm" style="max-height:520px; overflow-y:auto;">
              ${
                matches.length
                  ? matches
                      .map((m) => {
                        const r = Number(m.rank);
                        const color = r <= 4 ? '#6ee7b7' : r === 5 ? '#fcd34d' : '#fda4af';
                        return `
                        <div class="card" style="background:var(--bg-elevated); padding:10px;">
                          <div class="flex-between">
                            <div class="flex-row">
                              <strong style="font-size:16px;color:${color};">#${r}</strong>
                              <strong>${escapeHtml(m.compName || 'Không rõ bài')}</strong>
                              <span class="badge-sample">${escapeHtml(m.mode)}</span>
                            </div>
                            <div class="flex-row">
                              <button class="btn-sm" data-cn-view="${escapeHtml(m.id)}">Xem</button>
                              <button class="btn-sm btn-danger" data-cn-del-match="${escapeHtml(m.id)}">Xóa</button>
                            </div>
                          </div>
                          ${
                            (m.errorTagIds || []).length
                              ? `<div class="flex-row" style="margin-top:6px;">
                                  ${m.errorTagIds
                                    .map((id) => `<span class="error-pill">${escapeHtml(tagMap.get(id)?.label || id)}</span>`)
                                    .join('')}
                                </div>`
                              : ''
                          }
                        </div>
                      `;
                      })
                      .join('')
                  : `<div class="muted" style="padding:20px;text-align:center;">Chưa có trận đấu nào được lưu.</div>`
              }
            </div>
          </div>
        </div>
      </div>
    `;

    // Bind rank, mode, comp, augments
    root.querySelectorAll('[data-cn-rank]').forEach((b) =>
      b.addEventListener('click', () => {
        local.rank = Number(b.dataset.cnRank);
        render();
      })
    );
    root.querySelectorAll('[data-cn-mode]').forEach((b) =>
      b.addEventListener('click', () => {
        local.mode = b.dataset.cnMode;
        render();
      })
    );
    document.getElementById('cnCompName').addEventListener('input', (e) => {
      local.compName = e.target.value;
    });
    root.querySelectorAll('[data-cn-aug]').forEach((b) =>
      b.addEventListener('click', () => openAugmentPicker(Number(b.dataset.cnAug)))
    );

    if (isBot4) {
      const descEl = document.getElementById('cnDesc');
      descEl.value = local.description;
      descEl.addEventListener('input', (e) => {
        local.description = e.target.value;
      });

      root.querySelectorAll('[data-cn-tag]').forEach((b) =>
        b.addEventListener('click', () => {
          const id = b.dataset.cnTag;
          if (local.errorTagIds.has(id)) local.errorTagIds.delete(id);
          else local.errorTagIds.add(id);
          render();
        })
      );

      document.getElementById('cnAddErrorTag').addEventListener('click', openAddErrorTagModal);
      document.getElementById('cnEditProtocols').addEventListener('click', openEditProtocolsModal);

      // Ctrl + V paste handler on pasteZone AND anywhere inside tab-chongngu when clipboard has image
      const handlePasteEvent = (e) => {
        const items = e.clipboardData?.items || [];
        for (const it of items) {
          if (it.type && it.type.startsWith('image/')) {
            e.preventDefault();
            uploadImageFile(it.getAsFile());
            return;
          }
        }
      };
      document.getElementById('cnPasteZone').addEventListener('paste', handlePasteEvent);
      descEl.addEventListener('paste', handlePasteEvent);

      document.getElementById('cnFileInput').addEventListener('change', (e) => {
        if (e.target.files?.[0]) uploadImageFile(e.target.files[0]);
      });

      root.querySelectorAll('[data-cn-del-shot]').forEach((b) =>
        b.addEventListener('click', () => {
          local.screenshots.splice(Number(b.dataset.cnDelShot), 1);
          render();
        })
      );

      document.getElementById('cnAnalyzeAi').addEventListener('click', async () => {
        local.aiLoading = true;
        render();
        try {
          const res = await apiJson('/api/ai/analyze-match', {
            method: 'POST',
            body: JSON.stringify({
              rank: local.rank,
              mode: local.mode,
              compName: local.compName,
              augments: local.augments,
              errorTagIds: Array.from(local.errorTagIds),
              description: local.description,
              screenshots: local.screenshots,
            }),
          });
          local.aiResult = res;
          showToast('AI Coach đã phân tích xong!', 'good');
        } catch (err) {
          showToast(err.message, 'danger');
        } finally {
          local.aiLoading = false;
          render();
        }
      });

      const pinAiBtn = document.getElementById('cnPinAiRule');
      if (pinAiBtn && local.aiResult?.rule) {
        pinAiBtn.addEventListener('click', () => pinRule(local.aiResult.rule));
      }
    }

    document.getElementById('cnSaveMatch').addEventListener('click', async () => {
      try {
        const res = await apiJson('/api/matches', {
          method: 'POST',
          body: JSON.stringify({
            rank: local.rank,
            compName: local.compName,
            augments: local.augments,
            mode: local.mode,
            errorTagIds: isBot4 ? Array.from(local.errorTagIds) : [],
            description: isBot4 ? local.description : '',
            screenshots: isBot4 ? local.screenshots : [],
            aiAnalysis: isBot4 ? local.aiResult : null,
          }),
        });
        window.TFT_HUB.state.matches = res.matches;
        // Reset draft fields for next game
        local.errorTagIds.clear();
        local.description = '';
        local.screenshots = [];
        local.aiResult = null;
        renderTuHuyetBar();
        render();
        showToast('Đã lưu trận đấu!', 'good');
        if (res.cooldownTriggered) {
          triggerCooldownModal();
        }
      } catch (err) {
        showToast(err.message, 'danger');
      }
    });

    document.getElementById('cnSummarize10').addEventListener('click', async () => {
      local.summaryLoading = true;
      render();
      try {
        local.summaryResult = await apiJson('/api/ai/summarize-bot4', { method: 'POST', body: '{}' });
        showToast('Đã tổng hợp 10 trận Bot 4 gần nhất!', 'good');
      } catch (err) {
        showToast(err.message, 'danger');
      } finally {
        local.summaryLoading = false;
        render();
      }
    });

    root.querySelectorAll('[data-cn-pin-principle]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.cnPinPrinciple);
        const text = local.summaryResult?.principles?.[idx];
        if (text) pinRule(text);
      })
    );

    root.querySelectorAll('[data-cn-view]').forEach((b) =>
      b.addEventListener('click', () => {
        const m = window.TFT_HUB.state.matches.find((x) => x.id === b.dataset.cnView);
        if (m) openMatchDetailModal(m);
      })
    );

    root.querySelectorAll('[data-cn-del-match]').forEach((b) =>
      b.addEventListener('click', async () => {
        const res = await apiJson(`/api/matches/${encodeURIComponent(b.dataset.cnDelMatch)}`, {
          method: 'DELETE',
        });
        window.TFT_HUB.state.matches = res.matches;
        renderTuHuyetBar();
        render();
        showToast('Đã xóa trận khỏi lịch sử.', 'good');
      })
    );
  }

  window.TFT_HUB.tabs.chongngu = { render };
})();
