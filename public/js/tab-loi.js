(() => {
  // Bảng phân phối bậc Nâng Cấp (Lõi) chuẩn của ĐTCL (18 tổ hợp, tổng trọng số = 109)
  // S = Bạc (Silver), G = Vàng (Gold), P = Kim Cương (Prismatic)
  const AUGMENT_PATTERNS = [
    // Mở đầu Bạc (28/109 ≈ 25.7%)
    { seq: ['S', 'S', 'G'], weight: 5 },
    { seq: ['S', 'S', 'P'], weight: 5 },
    { seq: ['S', 'G', 'G'], weight: 12 },
    { seq: ['S', 'G', 'P'], weight: 5 },
    { seq: ['S', 'P', 'P'], weight: 1 },

    // Mở đầu Vàng (71/109 ≈ 65.1%)
    { seq: ['G', 'S', 'G'], weight: 18 },
    { seq: ['G', 'S', 'P'], weight: 2 },
    { seq: ['G', 'G', 'G'], weight: 22 },
    { seq: ['G', 'G', 'P'], weight: 12 },
    { seq: ['G', 'P', 'S'], weight: 6 },
    { seq: ['G', 'P', 'G'], weight: 10 },
    { seq: ['G', 'P', 'P'], weight: 1 },

    // Mở đầu Kim Cương (10/109 ≈ 9.2%)
    { seq: ['P', 'S', 'G'], weight: 4 },
    { seq: ['P', 'S', 'P'], weight: 1 },
    { seq: ['P', 'G', 'G'], weight: 2 },
    { seq: ['P', 'G', 'P'], weight: 1 },
    { seq: ['P', 'P', 'G'], weight: 1 },
    { seq: ['P', 'P', 'P'], weight: 1 },
  ];

  const TOTAL_BASE_WEIGHT = AUGMENT_PATTERNS.reduce((sum, p) => sum + p.weight, 0);

  const TIERS = {
    S: {
      code: 'S',
      name: 'Bạc',
      short: 'Bạc',
      icon: '🥈',
      cls: 'aug-tier-silver',
      color: '#cbd5e1',
    },
    G: {
      code: 'G',
      name: 'Vàng',
      short: 'Vàng',
      icon: '🥇',
      cls: 'aug-tier-gold',
      color: '#fbbf24',
    },
    P: {
      code: 'P',
      name: 'Kim Cương',
      short: 'K.Cương',
      icon: '💎',
      cls: 'aug-tier-prismatic',
      color: '#e879f9',
    },
  };

  const TIER_ORDER = ['S', 'G', 'P'];
  const STAGE_META = [
    { idx: 0, label: 'Lõi 1', stage: '2-1' },
    { idx: 1, label: 'Lõi 2', stage: '3-2' },
    { idx: 2, label: 'Lõi 3', stage: '4-2' },
  ];

  const ENCOUNTER_MODES = [
    {
      id: 'standard',
      label: 'Trận chuẩn (Mặc định)',
      desc: 'Áp dụng bảng xác suất 18 tổ hợp chuẩn của ĐTCL.',
      filter: () => true,
      forceSeq: null,
    },
    {
      id: 'prismatic_opener',
      label: '💎 Mở màn Kim Cương (Lõi 1 KC)',
      desc: 'Kỳ Ngộ ép Lõi 1 (2-1) luôn là Kim Cương.',
      filter: (p) => p.seq[0] === 'P',
      forceSeq: ['P', null, null],
    },
    {
      id: 'prismatic_finale',
      label: '💎 Kết màn Kim Cương (Lõi 3 KC)',
      desc: 'Kỳ Ngộ ép Lõi 3 (4-2) luôn là Kim Cương.',
      filter: (p) => p.seq[2] === 'P',
      forceSeq: [null, null, 'P'],
    },
    {
      id: 'gold_finale',
      label: '🥇 Kết màn Vàng (Lõi 3 Vàng)',
      desc: 'Kỳ Ngộ ép Lõi 3 (4-2) luôn là Vàng.',
      filter: (p) => p.seq[2] === 'G',
      forceSeq: [null, null, 'G'],
    },
    {
      id: 'all_gold',
      label: '🥇 Toàn Vàng (3 Vàng)',
      desc: 'Kỳ Ngộ ép cả 3 vòng nâng cấp đều là Vàng.',
      filter: (p) => p.seq[0] === 'G' && p.seq[1] === 'G' && p.seq[2] === 'G',
      forceSeq: ['G', 'G', 'G'],
    },
    {
      id: 'all_prismatic',
      label: '💎 Tiệc Kim Cương (3 Kim Cương)',
      desc: 'Kỳ Ngộ ép cả 3 vòng nâng cấp đều là Kim Cương.',
      filter: (p) => p.seq[0] === 'P' && p.seq[1] === 'P' && p.seq[2] === 'P',
      forceSeq: ['P', 'P', 'P'],
    },
  ];

  const QUICK_PRESETS = [
    { label: 'Bạc → Bạc', s0: 'S', s1: 'S', hint: '50% Vàng / 50% KC' },
    { label: 'Bạc → Kim Cương', s0: 'S', s1: 'P', hint: '100% KC' },
    { label: 'Vàng → Vàng', s0: 'G', s1: 'G', hint: '64.7% Vàng / 35.3% KC' },
    { label: 'Vàng → Bạc', s0: 'G', s1: 'S', hint: '90% Vàng / 10% KC' },
    { label: 'Vàng → Kim Cương', s0: 'G', s1: 'P', hint: 'Có thể ra Bạc!' },
    { label: 'Kim Cương → Bạc', s0: 'P', s1: 'S', hint: '80% Vàng / 20% KC' },
  ];

  const local = {
    selected: [null, null, null], // ['S' | 'G' | 'P' | null, ...]
    encounter: 'standard',
    showAllTable: false,
  };

  function getEncounterMode() {
    return ENCOUNTER_MODES.find((m) => m.id === local.encounter) || ENCOUNTER_MODES[0];
  }

  function getActivePool() {
    const mode = getEncounterMode();
    return AUGMENT_PATTERNS.filter((p) => mode.filter(p));
  }

  function getMatchingPatterns(selected = local.selected) {
    const pool = getActivePool();
    return pool.filter((p) => {
      for (let i = 0; i < 3; i++) {
        if (selected[i] && p.seq[i] !== selected[i]) return false;
      }
      return true;
    });
  }

  function calcStageOdds(patterns, stageIndex) {
    const totalW = patterns.reduce((s, p) => s + p.weight, 0);
    const sums = { S: 0, G: 0, P: 0 };
    if (totalW <= 0) {
      return { totalW: 0, odds: { S: 0, G: 0, P: 0 } };
    }
    patterns.forEach((p) => {
      sums[p.seq[stageIndex]] += p.weight;
    });
    return {
      totalW,
      odds: {
        S: (sums.S / totalW) * 100,
        G: (sums.G / totalW) * 100,
        P: (sums.P / totalW) * 100,
      },
    };
  }

  function calcAnyPrismaticChance(patterns) {
    const totalW = patterns.reduce((s, p) => s + p.weight, 0);
    if (totalW <= 0) return 0;
    const pWeight = patterns
      .filter((p) => p.seq.includes('P'))
      .reduce((s, p) => s + p.weight, 0);
    return (pWeight / totalW) * 100;
  }

  function fmtPct(v) {
    if (!Number.isFinite(v) || v <= 0.001) return '0%';
    if (v >= 99.99) return '100%';
    const rounded = Math.round(v * 10) / 10;
    return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
  }

  function buildTacticalAdvice(matches, sel) {
    if (!matches.length) {
      return {
        tone: 'warn',
        title: 'Tổ hợp không có trong sảnh chuẩn',
        body: 'Tổ hợp bạn vừa chọn không tồn tại trong bảng chuẩn 18 nhánh (thường chỉ xảy ra khi có Kỳ Ngộ đặc biệt thay đổi bậc lõi). Bấm "Làm mới" để chọn lại.',
      };
    }

    const [s0, s1, s2] = sel;
    const stage2Odds = calcStageOdds(matches, 1).odds;
    const stage3Odds = calcStageOdds(matches, 2).odds;
    const anyP = calcAnyPrismaticChance(matches);

    if (s0 && s1 && !s2) {
      if (stage3Odds.P >= 99.9) {
        return {
          tone: 'prismatic',
          title: 'CHẮC CHẮN 100% Lõi cuối (4-2) là KIM CƯƠNG!',
          body: 'Sảnh chắc chắn nổ Kim Cương ở 4-2. Hãy chuẩn bị sẵn máu và kinh tế để tận dụng lõi Kim Cương (có thể ra Ấn Kim Cương, Khuyến Mãi Kinh Nghiệm, Lõi giao tranh cực mạnh) để xoay bài chốt Top 1.',
        };
      }
      if (stage3Odds.P >= 49) {
        return {
          tone: 'prismatic',
          title: `Tỉ lệ nổ Kim Cương ở 4-2 rất cao (${fmtPct(stage3Odds.P)}) — 0% ra Bạc`,
          body: `Lõi 4-2 chia ${fmtPct(stage3Odds.G)} Vàng / ${fmtPct(stage3Odds.P)} Kim Cương. Sảnh về cuối có khả năng tăng vọt trần sức mạnh; tránh xả hết vàng quá sớm ở 3-2 nếu bài chưa quá yếu.`,
        };
      }
      if (stage3Odds.S > 0) {
        return {
          tone: 'silver',
          title: `Nhánh duy nhất có thể ra Lõi Bạc ở 4-2 (${fmtPct(stage3Odds.S)} Bạc)`,
          body: `Vì đã ra Vàng → Kim Cương, lõi cuối ở 4-2 có ${fmtPct(stage3Odds.G)} Vàng, ${fmtPct(stage3Odds.S)} Bạc và chỉ ${fmtPct(stage3Odds.P)} Kim Cương. Hãy chốt khung đội hình sớm ở 3-2/4-1 thay vì chờ lõi cuối gánh.`,
        };
      }
      if (stage3Odds.G >= 80) {
        return {
          tone: 'gold',
          title: `Lõi cuối (4-2) gần như chắc chắn là VÀNG (${fmtPct(stage3Odds.G)})`,
          body: `Chỉ còn ${fmtPct(stage3Odds.P)} khả năng ra Kim Cương. Đây là sảnh nhịp độ ổn định — ưu tiên giữ máu, ghép đồ chuẩn sớm và đánh theo sức mạnh tự nhiên của bài.`,
        };
      }
      return {
        tone: 'gold',
        title: `Lõi cuối (4-2): ${fmtPct(stage3Odds.G)} Vàng • ${fmtPct(stage3Odds.P)} Kim Cương`,
        body: 'Hoàn toàn không thể ra Bạc ở 4-2. Cân bằng giữa giữ máu ở vòng 3 và giữ kinh tế đủ để lên cấp 8 ở 4-2 tùy bậc lõi mở ra.',
      };
    }

    if (s0 && !s1 && !s2) {
      if (s0 === 'S') {
        return {
          tone: 'silver',
          title: `Mở đầu Bạc → Lõi 2 nhiều khả năng ra Vàng (${fmtPct(stage2Odds.G)}) hoặc Bạc (${fmtPct(stage2Odds.S)})`,
          body: `Sảnh vẫn còn tới ${fmtPct(anyP)} khả năng xuất hiện Kim Cương trong trận (phần lớn ở 4-2). Lõi 4-2 chắc chắn 100% KHÔNG BAO GIỜ là Bạc.`,
        };
      }
      if (s0 === 'G') {
        return {
          tone: 'gold',
          title: `Mở đầu Vàng → Lõi 2 phổ biến nhất là Vàng (${fmtPct(stage2Odds.G)})`,
          body: `Khả năng gặp ít nhất 1 lõi Kim Cương trong trận là ${fmtPct(anyP)}. Lưu ý: nếu lõi 2 ra Kim Cương thì lõi 3 có 35.3% rớt xuống Bạc.`,
        };
      }
      return {
        tone: 'prismatic',
        title: `Mở đầu Kim Cương → Lõi 2 thiên về Bạc (${fmtPct(stage2Odds.S)}) và Vàng (${fmtPct(stage2Odds.G)})`,
        body: `Khả năng có thêm Kim Cương ở lõi 2 là ${fmtPct(stage2Odds.P)}, và ở lõi 3 là ${fmtPct(stage3Odds.P)}. Lõi 4-2 chắc chắn 100% là Vàng (${fmtPct(stage3Odds.G)}) hoặc Kim Cương (${fmtPct(stage3Odds.P)}).`,
      };
    }

    if (s0 && !s1 && s2) {
      return {
        tone: s2 === 'P' ? 'prismatic' : s2 === 'G' ? 'gold' : 'silver',
        title: `Lõi 1 ${TIERS[s0].name} + Kết màn ${TIERS[s2].name} → Dự đoán Lõi 2 (3-2): ${fmtPct(stage2Odds.S)} Bạc • ${fmtPct(stage2Odds.G)} Vàng • ${fmtPct(stage2Odds.P)} Kim Cương`,
        body: `Lõi cuối (4-2) đã cố định là ${TIERS[s2].name}. Xác suất xuất hiện ít nhất 1 lõi Kim Cương trong trận là ${fmtPct(anyP)}.`,
      };
    }

    if (!s0 && !s1 && s2) {
      const stage1Odds = calcStageOdds(matches, 0).odds;
      return {
        tone: s2 === 'P' ? 'prismatic' : s2 === 'G' ? 'gold' : 'silver',
        title: `Kỳ Ngộ Kết màn ${TIERS[s2].name} (4-2 chắc chắn ${TIERS[s2].name})`,
        body: `Chọn thêm bậc Lõi 1 (2-1) khi vào trận để lọc sâu hơn. Hiện tại Lõi 1 có xác suất: ${fmtPct(stage1Odds.S)} Bạc • ${fmtPct(stage1Odds.G)} Vàng • ${fmtPct(stage1Odds.P)} Kim Cương.`,
      };
    }

    if (s0 && s1 && s2) {
      const exactW = matches.reduce((s, p) => s + p.weight, 0);
      const lobbyPct = (exactW / TOTAL_BASE_WEIGHT) * 100;
      return {
        tone: 'info',
        title: `Đã xác định đủ cả 3 lõi: ${TIERS[s0].name} → ${TIERS[s1].name} → ${TIERS[s2].name}`,
        body: `Tổ hợp này chiếm ${fmtPct(lobbyPct)} tổng số trận chuẩn (${exactW}/${TOTAL_BASE_WEIGHT} trọng số).`,
      };
    }

    return {
      tone: 'info',
      title: 'Chọn bậc Lõi 1 (2-1) vừa mở để tính ngay xác suất Lõi 2 & Lõi 3',
      body: `Trong trận chuẩn, mở đầu Vàng phổ biến nhất (${fmtPct(calcStageOdds(matches, 0).odds.G)}), mở đầu Bạc là ${fmtPct(calcStageOdds(matches, 0).odds.S)} và mở đầu Kim Cương là ${fmtPct(calcStageOdds(matches, 0).odds.P)}. Không bao giờ có sảnh 3 Bạc.`,
    };
  }

  function renderTierPill(code, extraCls = '') {
    const t = TIERS[code];
    return `<span class="aug-pill ${t.cls} ${extraCls}">${t.icon} ${t.name}</span>`;
  }

  function renderOddsCard(stageMeta, oddsObj, isLocked, lockedCode, highlightNext) {
    const { idx, label, stage } = stageMeta;
    const isNextTarget = highlightNext === idx;
    return `
      <div class="aug-forecast-card ${isNextTarget ? 'is-focus' : ''} ${isLocked ? 'is-locked' : ''}">
        <div class="flex-between" style="margin-bottom:8px;">
          <div class="flex-row" style="gap:6px;">
            <strong style="font-size:14px;">${label}</strong>
            <span class="aug-stage-tag">${stage}</span>
          </div>
          ${
            isLocked
              ? `<span class="aug-status-badge locked">Đã chọn: ${TIERS[lockedCode].name}</span>`
              : isNextTarget
                ? `<span class="aug-status-badge focus">Dự đoán tiếp theo</span>`
                : `<span class="aug-status-badge">Dự báo</span>`
          }
        </div>
        <div class="stack-sm" style="gap:8px;">
          ${TIER_ORDER.map((code) => {
            const t = TIERS[code];
            const val = oddsObj[code] || 0;
            const isZero = val <= 0.001;
            const isGuaranteed = val >= 99.99;
            return `
              <div class="aug-bar-row ${isZero ? 'is-zero' : ''} ${isGuaranteed ? 'is-guaranteed' : ''}">
                <div class="aug-bar-head">
                  <span class="aug-bar-name ${t.cls}-text">${t.icon} ${t.name}</span>
                  <span class="aug-bar-pct ${isGuaranteed ? 'is-guaranteed-pct' : ''}">${fmtPct(val)}</span>
                </div>
                <div class="aug-bar-track">
                  <div class="aug-bar-fill ${t.cls}-bar" style="width:${Math.min(100, Math.max(0, val)).toFixed(1)}%;"></div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function render() {
    const root = document.getElementById('tab-loi');
    if (!root) return;

    const pool = getActivePool();
    const matches = getMatchingPatterns(local.selected);
    const totalMatchW = matches.reduce((s, p) => s + p.weight, 0);

    const stageOdds = [
      calcStageOdds(matches, 0).odds,
      calcStageOdds(matches, 1).odds,
      calcStageOdds(matches, 2).odds,
    ];
    const anyPrismatic = calcAnyPrismaticChance(matches);
    const advice = buildTacticalAdvice(matches, local.selected);

    // Xác định vòng lõi tiếp theo cần nổi bật nhất
    let focusIdx = 0;
    if (local.selected[0] && !local.selected[1]) focusIdx = 1;
    else if (local.selected[0] && local.selected[1] && !local.selected[2]) focusIdx = 2;
    else if (!local.selected[0] && local.selected[1] && !local.selected[2]) focusIdx = 2;
    else if (local.selected[0] && local.selected[1] && local.selected[2]) focusIdx = -1;

    const tablePatterns = local.showAllTable ? pool : matches;
    const sortedTable = [...tablePatterns].sort((a, b) => b.weight - a.weight);

    root.innerHTML = `
      <div class="aug-grid">
        <!-- Cột trái: Bộ chọn bậc lõi nhanh -->
        <div class="card stack-md">
          <div class="card-title">
            <span>✨ Chọn bậc Nâng Cấp đã xuất hiện</span>
            <button id="augResetBtn" type="button" class="btn-sm btn-danger" title="Đặt lại cho trận mới">↻ Trận mới</button>
          </div>

          <div class="stack-sm">
            <label class="muted" for="augEncounterSelect" style="font-size:12px;">Chế độ sảnh / Kỳ Ngộ (Encounter):</label>
            <select id="augEncounterSelect">
              ${ENCOUNTER_MODES.map(
                (m) =>
                  `<option value="${m.id}" ${local.encounter === m.id ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
              ).join('')}
            </select>
            <div class="muted" style="font-size:12px;">${escapeHtml(getEncounterMode().desc)}</div>
          </div>

          <!-- 3 hàng chọn Lõi 1, Lõi 2, Lõi 3 -->
          <div class="stack-sm" style="gap:10px;">
            ${STAGE_META.map(({ idx, label, stage }) => {
              const cur = local.selected[idx];
              // Kiểm tra từng bậc xem có tồn tại nhánh hợp lệ nếu chọn không
              const avail = {};
              TIER_ORDER.forEach((code) => {
                const probe = [...local.selected];
                probe[idx] = code;
                avail[code] = getMatchingPatterns(probe).length > 0;
              });
              return `
                <div class="aug-selector-box">
                  <div class="flex-between" style="margin-bottom:6px;">
                    <div class="flex-row" style="gap:6px;">
                      <strong>${label}</strong>
                      <span class="aug-stage-tag">${stage}</span>
                    </div>
                    ${
                      cur
                        ? `<button type="button" class="aug-clear-btn" data-aug-clear="${idx}">Bỏ chọn ✕</button>`
                        : `<span class="muted" style="font-size:11.5px;">Chưa chọn</span>`
                    }
                  </div>
                  <div class="aug-btn-group">
                    ${TIER_ORDER.map((code) => {
                      const t = TIERS[code];
                      const active = cur === code;
                      const possible = avail[code];
                      return `
                        <button
                          type="button"
                          class="aug-pick-btn ${t.cls} ${active ? 'active' : ''} ${!possible && !active ? 'is-impossible' : ''}"
                          data-aug-stage="${idx}"
                          data-aug-tier="${code}"
                          ${!possible && !active ? 'title="Tổ hợp này không tồn tại trong sảnh chuẩn (bấm để đổi)"' : ''}
                        >
                          <span class="aug-pick-icon">${t.icon}</span>
                          <span>${t.name}</span>
                        </button>
                      `;
                    }).join('')}
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          <!-- Phím tắt tình huống hay gặp -->
          <div class="stack-sm">
            <div class="muted" style="font-size:12px;font-weight:600;">⚡ Bấm nhanh tình huống hay gặp (Lõi 1 → Lõi 2):</div>
            <div class="aug-preset-grid">
              ${QUICK_PRESETS.map(
                (pr, i) => `
                  <button type="button" class="aug-preset-btn" data-aug-preset="${i}">
                    <span class="aug-preset-title">${escapeHtml(pr.label)}</span>
                    <span class="aug-preset-hint">${escapeHtml(pr.hint)}</span>
                  </button>
                `
              ).join('')}
            </div>
          </div>
        </div>

        <!-- Cột phải: Dự đoán xác suất + Gợi ý chiến thuật + Bảng nhánh -->
        <div class="stack-md">
          <!-- Tóm tắt & Gợi ý chiến thuật -->
          <div class="card aug-advice-card tone-${advice.tone}">
            <div class="flex-between" style="gap:10px;flex-wrap:wrap;margin-bottom:6px;">
              <div style="font-weight:800;font-size:15px;">${escapeHtml(advice.title)}</div>
              <div class="flex-row" style="gap:8px;">
                <span class="aug-kpi-chip">Nhánh khớp: <strong>${matches.length}</strong>/${pool.length}</span>
                <span class="aug-kpi-chip prismatic">Có Kim Cương: <strong>${fmtPct(anyPrismatic)}</strong></span>
              </div>
            </div>
            <div class="muted" style="font-size:13px;line-height:1.55;color:#cbd5e1;">${escapeHtml(advice.body)}</div>
          </div>

          <!-- 3 thẻ dự đoán cho 2-1, 3-2, 4-2 -->
          <div class="aug-forecast-grid">
            ${STAGE_META.map((meta) =>
              renderOddsCard(
                meta,
                stageOdds[meta.idx],
                Boolean(local.selected[meta.idx]),
                local.selected[meta.idx],
                focusIdx
              )
            ).join('')}
          </div>

          <!-- Bảng các tổ hợp còn khả dĩ -->
          <div class="card stack-sm">
            <div class="flex-between" style="flex-wrap:wrap;gap:8px;">
              <div style="font-weight:700;font-size:14px;">
                📋 ${local.showAllTable ? `Toàn bộ ${pool.length} tổ hợp trong chế độ này` : `Các nhánh tổ hợp còn lại (${matches.length})`}
              </div>
              <button id="augToggleAllBtn" type="button" class="btn-sm">
                ${local.showAllTable ? 'Chỉ hiện nhánh khớp' : `Xem đủ ${pool.length} tổ hợp`}
              </button>
            </div>
            <div class="aug-table-wrap">
              <table class="aug-table">
                <thead>
                  <tr>
                    <th>Lõi 1 (2-1)</th>
                    <th>Lõi 2 (3-2)</th>
                    <th>Lõi 3 (4-2)</th>
                    <th style="text-align:right;">Tỉ lệ hiện tại</th>
                    <th style="text-align:right;">Tỉ lệ gốc</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    sortedTable.length
                      ? sortedTable
                          .map((p) => {
                            const isMatched = matches.includes(p);
                            const condPct =
                              isMatched && totalMatchW > 0 ? (p.weight / totalMatchW) * 100 : 0;
                            const basePct = (p.weight / TOTAL_BASE_WEIGHT) * 100;
                            return `
                              <tr class="${isMatched ? 'is-match' : 'is-dim'}" data-aug-row="${p.seq.join('-')}" title="Bấm để chọn nhanh Lõi 1 & Lõi 2 của nhánh này">
                                <td>${renderTierPill(p.seq[0])}</td>
                                <td>${renderTierPill(p.seq[1])}</td>
                                <td>${renderTierPill(p.seq[2])}</td>
                                <td style="text-align:right;font-family:var(--font-mono);font-weight:700;color:${isMatched ? '#67e8f9' : 'var(--text-muted)'};">
                                  ${isMatched ? fmtPct(condPct) : '—'}
                                </td>
                                <td style="text-align:right;font-family:var(--font-mono);color:var(--text-secondary);">
                                  ${fmtPct(basePct)}
                                </td>
                              </tr>
                            `;
                          })
                          .join('')
                      : `<tr><td colspan="5" class="muted" style="text-align:center;padding:16px;">Không có nhánh chuẩn nào khớp với lựa chọn hiện tại.</td></tr>`
                  }
                </tbody>
              </table>
            </div>
            <div class="muted" style="font-size:11.5px;">
              * Dữ liệu dựa trên bảng trọng số 18 tổ hợp chuẩn của ĐTCL. Một số Kỳ Ngộ (Encounter) đặc biệt theo mùa có thể ghi đè bậc lõi.
            </div>
          </div>
        </div>
      </div>
    `;

    bindEvents(root);
  }

  function bindEvents(root) {
    const resetBtn = root.querySelector('#augResetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        local.encounter = 'standard';
        local.selected = [null, null, null];
        render();
      });
    }

    const encSelect = root.querySelector('#augEncounterSelect');
    if (encSelect) {
      encSelect.addEventListener('change', (e) => {
        local.encounter = e.target.value || 'standard';
        const mode = getEncounterMode();
        if (mode.forceSeq) {
          local.selected = [...mode.forceSeq];
        } else {
          local.selected = [null, null, null];
        }
        render();
      });
    }

    root.querySelectorAll('[data-aug-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.augStage);
        const tier = btn.dataset.augTier;
        if (local.selected[idx] === tier) {
          local.selected[idx] = null;
        } else {
          local.selected[idx] = tier;
          // Nếu đang đổi lõi trước mà tổ hợp với lõi sau trở thành bất khả thi, tự động xóa lõi sau để người dùng đỡ phải bấm xóa tay
          if (idx < 2 && getMatchingPatterns(local.selected).length === 0) {
            for (let j = idx + 1; j < 3; j++) {
              local.selected[j] = null;
            }
          }
        }
        render();
      });
    });

    root.querySelectorAll('[data-aug-clear]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.augClear);
        local.selected[idx] = null;
        render();
      });
    });

    root.querySelectorAll('[data-aug-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pr = QUICK_PRESETS[Number(btn.dataset.augPreset)];
        if (!pr) return;
        local.encounter = 'standard';
        local.selected = [pr.s0, pr.s1, null];
        render();
      });
    });

    const toggleAllBtn = root.querySelector('#augToggleAllBtn');
    if (toggleAllBtn) {
      toggleAllBtn.addEventListener('click', () => {
        local.showAllTable = !local.showAllTable;
        render();
      });
    }

    root.querySelectorAll('[data-aug-row]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const parts = String(tr.dataset.augRow || '').split('-');
        if (parts.length === 3) {
          local.selected = [parts[0], parts[1], null];
          render();
        }
      });
    });
  }

  window.TFT_HUB.tabs.loi = { render };
})();
