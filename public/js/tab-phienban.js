(() => {
  const local = {
    syncLoading: false,
    aiLoading: false,
    customPatchText: '',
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

  function renderChampGroupCard(title, subtitle, list) {
    const { escapeHtml, iconUrl, costClass, tipAttrs } = window.TFT_HUB.helpers;
    return `
      <div class="card stack-sm" style="background:var(--bg-elevated);padding:12px;">
        <div>
          <div style="font-weight:800;font-size:14px;color:#f8fafc;">${title}</div>
          <div class="muted" style="font-size:11.5px;">${subtitle}</div>
        </div>
        <div class="stack-sm">
          ${
            (list || []).length
              ? list
                  .map((c, idx) => {
                    const avpClr = c.avp <= 4.0 ? '#6ee7b7' : c.avp <= 4.35 ? '#fde047' : '#fda4af';
                    return `
                      <div class="champ-star-row" ${tipAttrs('champion', c.apiName)}>
                        <span class="champ-star-rank">${idx + 1}</span>
                        <img class="champ-star-img ${costClass(c.cost)}" src="${iconUrl(c.iconPath, c.name)}" />
                        <div style="min-width:0;flex:1;">
                          <div style="font-weight:700;font-size:13px;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(c.name)}</div>
                          <div class="muted" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml((c.traits || []).join(' • '))}</div>
                        </div>
                        <div style="text-align:right;flex-shrink:0;">
                          <div style="font-weight:900;font-size:13px;color:${avpClr};">${c.avp.toFixed(2)}</div>
                          <div class="muted" style="font-size:10.5px;">Top4 ${c.top4Rate}% • WR ${c.winRate}%</div>
                        </div>
                      </div>
                    `;
                  })
                  .join('')
              : `<div class="muted">Chưa có đủ dữ liệu cho nhóm này.</div>`
          }
        </div>
      </div>
    `;
  }

  async function render() {
    const root = document.getElementById('tab-phienban');
    if (!root) return;
    const { escapeHtml, iconUrl, costClass, tipAttrs, apiJson, showToast, copyText, switchTab } =
      window.TFT_HUB.helpers;

    let report = window.TFT_HUB.state.patchReport;
    if (!report?.synced && !local.autoFetchAttempted && !local.syncLoading) {
      local.autoFetchAttempted = true;
      local.syncLoading = true;
      root.innerHTML = `<div class="card" style="padding:36px;text-align:center;"><span class="muted">⏳ Đang đọc ghi chú bản cập nhật &amp; tổng hợp chỉ số Meta thực tế...</span></div>`;
      try {
        report = await apiJson('/api/patch-analysis');
        window.TFT_HUB.state.patchReport = report;
      } catch {
        report = { synced: false };
      } finally {
        local.syncLoading = false;
      }
    }

    if (!report || !report.synced) {
      root.innerHTML = `
        <div class="card stack-md" style="padding:28px;text-align:center;">
          <div style="font-size:28px;">📰</div>
          <strong>Chưa có báo cáo phân tích phiên bản</strong>
          <div class="muted">Bấm nút bên dưới để đọc bản cập nhật mới nhất và tổng hợp xu hướng Meta thực tế.</div>
          <div>
            <button id="pbSyncBtn" class="btn-cyan" ${local.syncLoading ? 'disabled' : ''}>
              ${local.syncLoading ? '⏳ Đang tải phân tích...' : '🔄 Phân tích phiên bản ngay'}
            </button>
          </div>
        </div>
      `;
      const btn = document.getElementById('pbSyncBtn');
      if (btn) {
        btn.addEventListener('click', async () => {
          local.syncLoading = true;
          render();
          try {
            window.TFT_HUB.state.patchReport = await apiJson('/api/patch-analysis/sync', { method: 'POST', body: '{}' });
            showToast('Đã cập nhật phân tích phiên bản mới nhất!', 'good');
          } catch (err) {
            showToast(err.message || 'Không thể tải phân tích phiên bản.', 'danger');
          } finally {
            local.syncLoading = false;
            render();
          }
        });
      }
      return;
    }

    const styles = report.metaPace?.styles || {};
    const verdict = report.metaPace?.verdict || {};
    const champs = report.topChampions || {};
    const rising = report.risingComps || [];
    const notes = report.patchNotes;
    const ai = report.aiSummary;
    const syncTime = formatTimeVi(report.fetchedAt);

    const paceCard = (title, icon, st, color) => {
      const share = st?.sharePct ?? 0;
      const hasData = (st?.games || 0) > 0 && st?.avgAvp != null;
      const avp = hasData ? Number(st.avgAvp) : null;
      const avpClr = !hasData ? '#94a3b8' : avp <= 4.15 ? '#6ee7b7' : avp <= 4.35 ? '#fde047' : '#fda4af';
      const top4Label = hasData && st?.top4Rate != null ? `${st.top4Rate}%` : '—';
      return `
        <div class="pace-card">
          <div class="flex-between">
            <strong style="font-size:14px;">${icon} ${title}</strong>
            <span class="badge-sample" style="color:${color};">${share}% trận</span>
          </div>
          <div class="progress-bar"><div class="progress-fill" style="width:${Math.min(100, share)}%;background:${color};"></div></div>
          <div class="flex-between" style="font-size:12.5px;">
            <span class="muted">Hạng TB (AVP): <strong style="color:${avpClr};">${hasData ? avp.toFixed(2) : '—'}</strong></span>
            <span class="muted">Top 4: <strong style="color:#e2e8f0;">${top4Label}</strong></span>
          </div>
          <div class="muted" style="font-size:11.5px;">${st?.strongCount ?? 0} bài mạnh (AVP ≤ 4.25) • ${formatNumber(st?.games || 0)} trận</div>
        </div>
      `;
    };

    root.innerHTML = `
      <div class="stack-md">
        <!-- Header tổng quan phiên bản -->
        <div class="card stack-md">
          <div class="flex-between" style="flex-wrap:wrap;gap:10px;">
            <div>
              <h3 style="margin:0;color:#f8fafc;">📰 Phân tích phiên bản — ${escapeHtml(report.setName || 'Mùa 19')} (Bản ${escapeHtml(report.patch || 'mới nhất')})</h3>
              <div class="muted" style="margin-top:3px;">
                Tổng hợp từ <strong>${formatNumber(report.totalGames)}</strong> trận Xếp hạng thực tế${syncTime ? ` • Cập nhật lúc ${escapeHtml(syncTime)}` : ''}
                ${notes?.title ? ` • Nguồn ghi chú: <strong>${escapeHtml(notes.title)}</strong>` : ''}
              </div>
            </div>
            <div class="flex-row">
              ${notes?.url ? `<a href="${escapeHtml(notes.url)}" target="_blank" rel="noopener noreferrer" class="btn-sm" style="text-decoration:none;background:var(--bg-elevated);border:1px solid var(--border-subtle);padding:6px 10px;border-radius:7px;color:#bae6fd;font-weight:700;">↗ Đọc bản vá Riot VN</a>` : ''}
              <button id="pbSyncBtn" class="btn-cyan" ${local.syncLoading ? 'disabled' : ''}>
                ${local.syncLoading ? '⏳ Đang cập nhật...' : '🔄 Cập nhật phân tích mới nhất'}
              </button>
            </div>
          </div>

          <!-- 1. Reroll hay Fast 8/9 -->
          <div class="patch-verdict-box tone-${escapeHtml(verdict.tone || 'cyan')}">
            <div class="flex-row" style="margin-bottom:4px;">
              <span class="riot-badge" style="font-size:12px;">${escapeHtml(verdict.badge || 'Xu hướng Meta')}</span>
            </div>
            <div style="font-weight:800;font-size:15.5px;color:#f8fafc;">${escapeHtml(verdict.headline || '')}</div>
            <div style="font-size:13px;color:#cbd5e1;margin-top:4px;">${escapeHtml(verdict.summary || '')}</div>
          </div>

          <div class="pace-grid">
            ${paceCard('Lối đánh Reroll (Cấp 5–7)', '🎲', styles.reroll, '#eab308')}
            ${paceCard('Đẩy Cấp 8 (Fast 8)', '⚡', styles.fast8, '#06b6d4')}
            ${paceCard('Lên Thẳng 9 (Fast 9)', '👑', styles.fast9, '#a855f7')}
          </div>
        </div>

        <!-- 2. Những tướng nổi bật nhất Meta -->
        <div class="card stack-md">
          <div class="flex-between" style="flex-wrap:wrap;">
            <div>
              <strong style="font-size:15px;color:#fde047;">⭐ Những tướng nổi bật nhất trong Meta</strong>
              <div class="muted">Xếp hạng dựa trên Hạng TB (AVP) và độ ổn định thực tế — rê chuột vào ảnh để xem kỹ năng</div>
            </div>
          </div>
          <div class="champ-stars-grid">
            ${renderChampGroupCard('🎲 Tướng 1–3 Vàng (Reroll / Giữ máu)', 'Chủ lực bài Reroll hoặc khung giữ máu đầu trận', champs.rerollStars)}
            ${renderChampGroupCard('⚡ Tướng 4 Vàng (Fast 8 Carry)', 'Tướng gánh đội hoặc chống chịu chính ở cấp 8', champs.fourCostStars)}
            ${renderChampGroupCard('👑 Tướng 5–7 Vàng (Fast 9 Chốt bài)', 'Quân bài chốt hạ kéo trần đội hình cuối trận', champs.fiveCostStars)}
          </div>
        </div>

        <!-- 3. Các bài đang nổi lên sau update -->
        <div class="card stack-md">
          <div class="flex-between" style="flex-wrap:wrap;">
            <div>
              <strong style="font-size:15px;color:#67e8f9;">🚀 Các đội hình đang nổi lên &amp; hiệu quả nhất sau Update</strong>
              <div class="muted">Ưu tiên những bài vừa có thứ hạng cải thiện mạnh vừa giữ tỉ lệ Top 4 cao</div>
            </div>
          </div>

          <div class="rising-grid">
            ${
              rising.length
                ? rising
                    .map((rc) => {
                      const avpClr = rc.avp <= 4.0 ? '#6ee7b7' : rc.avp <= 4.35 ? '#fde047' : '#fda4af';
                      const deltaText =
                        rc.diffPlace >= 0.05
                          ? `▲ +${rc.diffPlace.toFixed(2)} hạng`
                          : rc.diffPickPct > 0.1
                            ? `🔥 +${rc.diffPickPct}% phổ biến`
                            : '⭐ Ổn định cao';
                      const deltaGood = rc.diffPlace >= 0.05 || rc.diffPickPct > 0.1;
                      return `
                        <div class="rising-card stack-sm">
                          <div class="flex-between" style="flex-wrap:wrap;gap:6px;">
                            <div class="flex-row" style="gap:6px;">
                              <strong style="font-size:14.5px;color:#f8fafc;">${escapeHtml(rc.name)}</strong>
                            </div>
                            <span class="badge-sample" style="color:${deltaGood ? '#6ee7b7' : '#fde047'};border-color:${deltaGood ? 'rgba(16,185,129,0.45)' : 'rgba(234,179,8,0.45)'};">${deltaText}</span>
                          </div>

                          <div class="flex-row" style="font-size:12px;">
                            <span class="badge-sample" style="color:${avpClr};">AVP ${rc.avp.toFixed(2)}</span>
                            <span class="badge-sample" style="color:#6ee7b7;">Top 4 ${rc.top4Rate}%</span>
                            <span class="badge-sample">Top 1 ${rc.winRate}%</span>
                            <span class="muted">${formatNumber(rc.count)} trận</span>
                          </div>

                          <div class="rising-units-strip">
                            ${(rc.units || [])
                              .map(
                                (u) => `<img class="${costClass(u.cost)}" src="${iconUrl(u.iconPath, u.name)}" ${tipAttrs('champion', u.apiName)} />`
                              )
                              .join('')}
                          </div>

                          <div class="flex-between" style="margin-top:auto;padding-top:4px;">
                            <button class="btn-sm btn-cyan" data-pb-copy="${escapeHtml(rc.clusterId)}">📋 Copy Mã Team Planner</button>
                            ${
                              rc.existingCompId && (window.TFT_HUB.state.comps || []).some((c) => c.id === rc.existingCompId)
                                ? `<button class="btn-sm btn-primary" data-pb-open="${escapeHtml(rc.existingCompId)}">Mở giáo án</button>`
                                : `<span class="muted" style="font-size:11.5px;">Nhịp: ${escapeHtml(rc.levellingVi)}</span>`
                            }
                          </div>
                        </div>
                      `;
                    })
                    .join('')
                : `<div class="muted">Chưa có dữ liệu đội hình nổi bật.</div>`
            }
          </div>
        </div>

        <!-- 4. AI Đọc Ghi Chú Bản Cập Nhật & Chốt Meta -->
        <div class="card stack-md" style="border-color:rgba(6,182,212,0.35);">
          <div class="flex-between" style="flex-wrap:wrap;gap:10px;">
            <div>
              <strong style="font-size:15px;color:#67e8f9;">🤖 AI Đọc Ghi Chú Bản Cập Nhật &amp; Chốt Lối Chơi</strong>
              <div class="muted">
                ${notes?.title ? `Đã lấy sẵn nội dung từ: <strong>${escapeHtml(notes.title)}</strong>` : 'Tự động đọc bản vá kết hợp số liệu thực tế bằng AI Gemini.'}
              </div>
            </div>
            <button id="pbRunAiBtn" class="btn-primary" ${local.aiLoading ? 'disabled' : ''}>
              ${local.aiLoading ? '⏳ AI đang đọc bản vá...' : ai ? '🔄 Phân tích lại bằng AI' : '🧠 Phân tích thêm bằng AI'}
            </button>
          </div>

          ${
            notes?.previewText
              ? `<div class="muted" style="font-size:12px;background:var(--bg-input);padding:8px 10px;border-radius:8px;border:1px solid var(--border-subtle);">
                  <strong>Trích đoạn bản vá:</strong> ${escapeHtml(notes.previewText)}...
                </div>`
              : ''
          }

          <details class="riot-guide-box">
            <summary>✏️ Muốn AI đọc thêm ghi chú bản vá nhỏ (B-patch) hoặc danh sách tăng/giảm mới nhất? Bấm vào đây để dán</summary>
            <div class="stack-sm" style="margin-top:8px;">
              <textarea id="pbCustomText" rows="4" placeholder="Dán đoạn ghi chú bản cập nhật hoặc thay đổi tướng mới nhất tại đây (để trống nếu muốn AI tự đọc từ trang chính thức của Riot)...">${escapeHtml(local.customPatchText)}</textarea>
            </div>
          </details>

          ${
            ai
              ? `
            <div class="stack-md">
              <div class="patch-verdict-box tone-cyan">
                <div class="flex-between" style="flex-wrap:wrap;">
                  <strong style="color:#67e8f9;">📌 Kết luận từ AI: ${escapeHtml(ai.metaStyle)}</strong>
                  ${report.aiUpdatedAt ? `<span class="muted" style="font-size:11.5px;">Phân tích lúc ${escapeHtml(formatTimeVi(report.aiUpdatedAt))}</span>` : ''}
                </div>
                <div style="margin-top:4px;font-size:13.5px;color:#e2e8f0;">${escapeHtml(ai.metaSummary)}</div>
              </div>

              <div class="ai-patch-grid">
                <div class="card stack-sm" style="background:var(--bg-elevated);padding:12px;">
                  <strong style="color:#6ee7b7;">📈 Nổi bật / Hưởng lợi bản này</strong>
                  <ul class="patch-ai-list">${(ai.buffedHighlights || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>
                </div>
                <div class="card stack-sm" style="background:var(--bg-elevated);padding:12px;">
                  <strong style="color:#fda4af;">⚠️ Bị giảm / Cần cẩn trọng</strong>
                  <ul class="patch-ai-list">${(ai.nerfedWarnings || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>
                </div>
                <div class="card stack-sm" style="background:var(--bg-elevated);padding:12px;">
                  <strong style="color:#fde047;">🚀 Bài nên ưu tiên chốt sau Update</strong>
                  <ul class="patch-ai-list">${(ai.risingCompsTakeaways || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>
                </div>
              </div>

              ${
                (ai.climbTips || []).length
                  ? `<div class="card stack-sm" style="background:var(--bg-elevated);padding:12px;">
                      <strong style="color:#fde047;">💡 3 Mẹo leo rank bản này</strong>
                      ${ai.climbTips
                        .map(
                          (tip, i) => `
                        <div class="flex-between" style="background:var(--bg-root);padding:7px 10px;border-radius:8px;gap:8px;">
                          <span style="font-size:13px;"><strong>#${i + 1}:</strong> ${escapeHtml(tip)}</span>
                          <button type="button" class="btn-sm btn-cyan" data-pb-copy-tip="${i}">📋 Copy</button>
                        </div>
                      `
                        )
                        .join('')}
                    </div>`
                  : ''
              }
            </div>
          `
              : `<div class="muted" style="font-size:12.5px;">Phân tích AI tự động được tổng hợp mỗi khi ra bản vá mới. Bạn cũng có thể dán ghi chú B-patch phía trên và bấm <strong>"🧠 Phân tích thêm bằng AI"</strong> (cần mã Gemini trong Cài đặt nếu dùng trên bản Desktop).</div>`
          }
        </div>
      </div>
    `;

    const syncBtn = document.getElementById('pbSyncBtn');
    if (syncBtn) {
      syncBtn.addEventListener('click', async () => {
        local.autoFetchAttempted = true;
        local.syncLoading = true;
        render();
        try {
          window.TFT_HUB.state.patchReport = await apiJson('/api/patch-analysis/sync', { method: 'POST', body: '{}' });
          showToast('Đã cập nhật phân tích phiên bản mới nhất!', 'good');
        } catch (err) {
          showToast(err.message || 'Không thể cập nhật phân tích phiên bản.', 'danger');
        } finally {
          local.syncLoading = false;
          render();
        }
      });
    }

    const customTa = document.getElementById('pbCustomText');
    if (customTa) {
      customTa.addEventListener('input', (e) => {
        local.customPatchText = e.target.value;
      });
    }

    const aiBtn = document.getElementById('pbRunAiBtn');
    if (aiBtn) {
      aiBtn.addEventListener('click', async () => {
        local.aiLoading = true;
        render();
        try {
          const res = await apiJson('/api/patch-analysis/ai', {
            method: 'POST',
            body: JSON.stringify({ customPatchText: local.customPatchText }),
          });
          if (res.report) window.TFT_HUB.state.patchReport = res.report;
          showToast('AI đã đọc xong bản cập nhật!', 'good');
        } catch (err) {
          showToast(err.message || 'Không thể phân tích bản cập nhật bằng AI.', 'danger');
        } finally {
          local.aiLoading = false;
          render();
        }
      });
    }

    root.querySelectorAll('[data-pb-copy]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const rc = rising.find((x) => x.clusterId === btn.dataset.pbCopy);
        if (!rc?.teamPlannerCode) {
          showToast('Không tạo được mã cho đội hình này.', 'danger');
          return;
        }
        copyText(rc.teamPlannerCode, `Đã copy Mã Team Planner của "${rc.name}"!`);
      })
    );

    root.querySelectorAll('[data-pb-open]').forEach((btn) =>
      btn.addEventListener('click', () => {
        window.TFT_HUB.state.focusedCompId = btn.dataset.pbOpen;
        switchTab('meta');
      })
    );

    root.querySelectorAll('[data-pb-copy-tip]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const tip = ai?.climbTips?.[Number(btn.dataset.pbCopyTip)];
        if (tip) copyText(tip, 'Đã copy mẹo leo rank!', btn);
      })
    );
  }

  window.TFT_HUB.tabs.phienban = { render };
})();
