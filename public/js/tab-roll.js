(() => {
  const BAG_SIZE = { 1: 30, 2: 25, 3: 18, 4: 10, 5: 9, 7: 9 };
  const FALLBACK_UNIT_COUNT = { 1: 13, 2: 13, 3: 13, 4: 12, 5: 8, 7: 4 };
  const SHOP_ODDS = {
    5: { 1: 0.45, 2: 0.33, 3: 0.2, 4: 0.02, 5: 0.0, 7: 0.0 },
    6: { 1: 0.3, 2: 0.4, 3: 0.25, 4: 0.05, 5: 0.0, 7: 0.0 },
    7: { 1: 0.16, 2: 0.3, 3: 0.43, 4: 0.1, 5: 0.01, 7: 0.01 },
    8: { 1: 0.15, 2: 0.2, 3: 0.32, 4: 0.3, 5: 0.03, 7: 0.03 },
    9: { 1: 0.1, 2: 0.17, 3: 0.25, 4: 0.33, 5: 0.15, 7: 0.15 },
    10: { 1: 0.05, 2: 0.1, 3: 0.2, 4: 0.4, 5: 0.25, 7: 0.25 },
  };

  const local = {
    level: 8,
    cost: 4,
    targetTaken: 0,
    othersTaken: 0,
    gold: 50,
    customPoolUnits: null,
  };

  function getUnitCountForCost(cost) {
    if (local.customPoolUnits && local.customPoolUnits > 0) return local.customPoolUnits;
    const champs = window.TFT_HUB.state.gameData?.champions || [];
    const count = champs.filter((c) => Number(c.cost) === Number(cost)).length;
    return count > 0 ? count : FALLBACK_UNIT_COUNT[cost] || 12;
  }

  function calculateOdds(goldAmount) {
    const bag = BAG_SIZE[local.cost];
    const unitCount = getUnitCountForCost(local.cost);
    const tierOdd = SHOP_ODDS[local.level]?.[local.cost] || 0;

    const remainingTarget = Math.max(0, bag - local.targetTaken);
    const totalRemainingPool = Math.max(
      remainingTarget,
      unitCount * bag - local.targetTaken - local.othersTaken
    );

    const rolls = Math.floor(Math.max(0, goldAmount) / 2);
    const slots = rolls * 5;

    let s = [1, 0, 0, 0];
    if (tierOdd <= 0 || remainingTarget <= 0 || totalRemainingPool <= 0 || slots <= 0) {
      return { remainingTarget, bag, totalRemainingPool, tierOdd, p1: 0, p2: 0, p3: 0 };
    }

    for (let i = 0; i < slots; i++) {
      const p0 = Math.min(1, tierOdd * (Math.max(0, remainingTarget) / Math.max(1, totalRemainingPool)));
      const p1 = Math.min(1, tierOdd * (Math.max(0, remainingTarget - 1) / Math.max(1, totalRemainingPool - 1)));
      const p2 = Math.min(1, tierOdd * (Math.max(0, remainingTarget - 2) / Math.max(1, totalRemainingPool - 2)));

      const next0 = s[0] * (1 - p0);
      const next1 = s[0] * p0 + s[1] * (1 - p1);
      const next2 = s[1] * p1 + s[2] * (1 - p2);
      const next3 = s[2] * p2 + s[3];
      s = [next0, next1, next2, next3];
    }

    return {
      remainingTarget,
      bag,
      totalRemainingPool,
      tierOdd,
      p1: (s[1] + s[2] + s[3]) * 100,
      p2: (s[2] + s[3]) * 100,
      p3: s[3] * 100,
    };
  }

  function fmtPct(v) {
    if (v <= 0) return '0.0%';
    if (v >= 99.95) return '99.9%';
    return `${v.toFixed(1)}%`;
  }

  function barColor(v) {
    if (v >= 65) return '#10b981';
    if (v >= 35) return '#eab308';
    return '#f43f5e';
  }

  function getAvailableCosts() {
    const base = [1, 2, 3, 4, 5];
    const champs = window.TFT_HUB.state.gameData?.champions || [];
    if (champs.some((c) => Number(c.cost) === 7)) base.push(7);
    return base;
  }

  function render() {
    const root = document.getElementById('tab-roll');
    if (!root) return;

    const availableCosts = getAvailableCosts();
    if (!availableCosts.includes(local.cost)) local.cost = 4;
    const unitCount = getUnitCountForCost(local.cost);
    const bag = BAG_SIZE[local.cost];
    const maxOthers = Math.max(0, (unitCount - 1) * bag);
    local.targetTaken = Math.min(bag, Math.max(0, local.targetTaken));
    local.othersTaken = Math.min(maxOthers, Math.max(0, local.othersTaken));

    const res = calculateOdds(local.gold);
    const compareGolds = [20, 30, 40, 50];

    root.innerHTML = `
      <div class="grid-2" style="grid-template-columns: 1fr 1.15fr; align-items: start;">
        <div class="card stack-md">
          <div class="card-title">
            <span>🎲 Nhập thông số thủ công (Không can thiệp game)</span>
            <button id="rlResetBtn" type="button" class="btn-sm btn-danger" title="Đặt lại về mặc định">↻ Làm mới nhanh</button>
          </div>

          <!-- Cấp độ -->
          <div class="stack-sm">
            <div class="flex-between">
              <strong>1. Cấp độ hiện tại</strong>
              <span class="muted">Tỉ lệ ra tướng ${local.cost} vàng: <strong style="color:#fde047;">${Math.round(res.tierOdd * 100)}%</strong> / ô shop</span>
            </div>
            <div class="pill-row">
              ${[5, 6, 7, 8, 9, 10]
                .map(
                  (lv) =>
                    `<button class="pill-btn ${local.level === lv ? 'active' : ''}" data-rl-level="${lv}">Cấp ${lv}</button>`
                )
                .join('')}
            </div>
          </div>

          <!-- Bậc tướng -->
          <div class="stack-sm">
            <div class="flex-between">
              <strong>2. Bậc tướng cần tìm</strong>
              <span class="muted">Tổng bể: <strong>${bag}</strong> bản sao / tướng (${unitCount} tướng bậc ${local.cost})</span>
            </div>
            <div class="pill-row">
              ${availableCosts
                .map(
                  (c) =>
                    `<button class="pill-btn ${local.cost === c ? 'active' : ''}" data-rl-cost="${c}">${c} Vàng</button>`
                )
                .join('')}
            </div>
            ${
              local.cost === 7
                ? `<div class="muted" style="font-size:12px;">* Tướng 7 vàng dùng bể 9 bản sao và tỉ lệ cửa hàng tương đương bậc 5 vàng (từ Cấp 7 trở lên, sau khi đáp ứng điều kiện mở khóa nếu có).</div>`
                : ''
            }
          </div>

          <!-- Số bản sao đang bị giữ -->
          <div class="card stack-md" style="background:var(--bg-elevated); padding:12px;">
            <div class="flex-between" style="margin-bottom:10px;">
              <div>
                <strong>3. Số bản sao tướng bạn cần đã xuất hiện</strong>
                <div class="muted">Tính cả trên sân bạn, hàng chờ bạn và các nhà khác</div>
              </div>
              <div class="flex-row">
                <button class="btn-sm" data-rl-target="-1">−</button>
                <strong style="min-width:36px; text-align:center; font-size:20px; color:#fde047;">${local.targetTaken}</strong>
                <button class="btn-sm" data-rl-target="1">+</button>
              </div>
            </div>
            <div class="pill-row" style="margin-bottom:14px;">
              ${[0, 1, 2, 3, 4, 5, 6]
                .map(
                  (n) =>
                    `<button class="btn-sm ${local.targetTaken === n ? 'btn-primary' : ''}" data-rl-target-set="${n}">${n}</button>`
                )
                .join('')}
            </div>

            <div class="flex-between" style="margin-bottom:8px;">
              <div>
                <strong>4. Tổng tướng KHÁC cùng bậc ${local.cost}v cả lobby đang giữ</strong>
                <div class="muted">Càng nhiều tướng cùng bậc bị mua, bể càng mỏng &rarr; dễ ra bài bạn hơn</div>
              </div>
              <div class="flex-row">
                <button class="btn-sm" data-rl-others="-5">-5</button>
                <button class="btn-sm" data-rl-others="-1">-1</button>
                <input id="rlOthersInput" type="number" min="0" max="${maxOthers}" value="${local.othersTaken}" style="width:68px; text-align:center; font-weight:700;" />
                <button class="btn-sm" data-rl-others="1">+1</button>
                <button class="btn-sm" data-rl-others="5">+5</button>
              </div>
            </div>
          </div>

          <!-- Vàng xả -->
          <div class="stack-sm">
            <div class="flex-between">
              <strong>5. Lượng vàng dự kiến xả (2 vàng / lần roll)</strong>
              <span class="muted">${Math.floor(local.gold / 2)} lần roll = ${Math.floor(local.gold / 2) * 5} ô tướng</span>
            </div>
            <div class="flex-row">
              ${[10, 20, 30, 40, 50, 60]
                .map(
                  (g) =>
                    `<button class="pill-btn ${local.gold === g ? 'active' : ''}" data-rl-gold="${g}">${g}v</button>`
                )
                .join('')}
              <input id="rlGoldInput" type="number" min="0" max="200" step="2" value="${local.gold}" style="width:90px; font-weight:700;" />
            </div>
          </div>
        </div>

        <div class="stack-md">
          <div class="card stack-md">
            <div class="flex-between">
              <strong style="font-size:16px;">📊 Kết quả tính toán tại Cấp ${local.level} (xả ${local.gold} vàng)</strong>
              <div class="patch-pill">
                Còn trong bể: <strong style="color:#6ee7b7;">${res.remainingTarget} / ${res.bag} bản sao</strong>
              </div>
            </div>

            ${
              res.tierOdd === 0
                ? `<div class="card" style="background:var(--accent-danger-dim);border-color:var(--accent-danger);color:#fecdd3;">
                    Ở <strong>Cấp ${local.level}</strong>, tỉ lệ xuất hiện tướng <strong>${local.cost} vàng</strong> là <strong>0%</strong>. Bạn cần lên cấp cao hơn trước khi roll!
                  </div>`
                : ''
            }

            <div class="kpi-grid">
              <div class="kpi-card">
                <div class="muted">Tìm thấy ít nhất <strong>1 bản sao</strong></div>
                <div class="kpi-value" style="color:${barColor(res.p1)};">${fmtPct(res.p1)}</div>
                <div class="progress-bar"><div class="progress-fill" style="width:${res.p1}%;background:${barColor(res.p1)};"></div></div>
              </div>
              <div class="kpi-card">
                <div class="muted">Tìm thấy ít nhất <strong>2 bản sao</strong></div>
                <div class="kpi-value" style="color:${barColor(res.p2)};">${fmtPct(res.p2)}</div>
                <div class="progress-bar"><div class="progress-fill" style="width:${res.p2}%;background:${barColor(res.p2)};"></div></div>
              </div>
              <div class="kpi-card">
                <div class="muted">Tìm thấy ít nhất <strong>3 bản sao</strong></div>
                <div class="kpi-value" style="color:${barColor(res.p3)};">${fmtPct(res.p3)}</div>
                <div class="progress-bar"><div class="progress-fill" style="width:${res.p3}%;background:${barColor(res.p3)};"></div></div>
              </div>
            </div>

            <div class="muted">
              Tổng số quân bậc ${local.cost} vàng còn lại trong bể chung cả lobby: <strong>${res.totalRemainingPool}</strong> quân.
            </div>
          </div>

          <div class="card stack-sm">
            <strong>⚡ Bảng so sánh nhanh theo mức vàng xả (Cấp ${local.level} • Tướng ${local.cost}v)</strong>
            <div style="overflow-x:auto;">
              <table style="width:100%; border-collapse:collapse; text-align:left; font-size:13.5px;">
                <thead>
                  <tr style="border-bottom:1px solid var(--border-subtle); color:var(--text-secondary);">
                    <th style="padding:8px;">Mức vàng</th>
                    <th style="padding:8px;">Số lần roll</th>
                    <th style="padding:8px;">≥ 1 bản sao</th>
                    <th style="padding:8px;">≥ 2 bản sao</th>
                    <th style="padding:8px;">≥ 3 bản sao</th>
                  </tr>
                </thead>
                <tbody>
                  ${compareGolds
                    .map((g) => {
                      const row = calculateOdds(g);
                      return `
                        <tr style="border-bottom:1px solid rgba(38,49,71,0.5);">
                          <td style="padding:8px;font-weight:700;">${g} vàng</td>
                          <td style="padding:8px;">${Math.floor(g / 2)} lần</td>
                          <td style="padding:8px;font-weight:800;font-size:15px;color:${barColor(row.p1)};">${fmtPct(row.p1)}</td>
                          <td style="padding:8px;font-weight:800;font-size:15px;color:${barColor(row.p2)};">${fmtPct(row.p2)}</td>
                          <td style="padding:8px;font-weight:800;font-size:15px;color:${barColor(row.p3)};">${fmtPct(row.p3)}</td>
                        </tr>
                      `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    const resetBtn = document.getElementById('rlResetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        local.level = 8;
        local.cost = 4;
        local.targetTaken = 0;
        local.othersTaken = 0;
        local.gold = 50;
        local.customPoolUnits = null;
        render();
      });
    }

    root.querySelectorAll('[data-rl-level]').forEach((b) =>
      b.addEventListener('click', () => {
        local.level = Number(b.dataset.rlLevel);
        render();
      })
    );
    root.querySelectorAll('[data-rl-cost]').forEach((b) =>
      b.addEventListener('click', () => {
        local.cost = Number(b.dataset.rlCost);
        local.targetTaken = 0;
        local.othersTaken = 0;
        render();
      })
    );
    root.querySelectorAll('[data-rl-target]').forEach((b) =>
      b.addEventListener('click', () => {
        local.targetTaken += Number(b.dataset.rlTarget);
        render();
      })
    );
    root.querySelectorAll('[data-rl-target-set]').forEach((b) =>
      b.addEventListener('click', () => {
        local.targetTaken = Number(b.dataset.rlTargetSet);
        render();
      })
    );
    root.querySelectorAll('[data-rl-others]').forEach((b) =>
      b.addEventListener('click', () => {
        local.othersTaken += Number(b.dataset.rlOthers);
        render();
      })
    );
    document.getElementById('rlOthersInput').addEventListener('change', (e) => {
      local.othersTaken = Number(e.target.value) || 0;
      render();
    });
    root.querySelectorAll('[data-rl-gold]').forEach((b) =>
      b.addEventListener('click', () => {
        local.gold = Number(b.dataset.rlGold);
        render();
      })
    );
    document.getElementById('rlGoldInput').addEventListener('change', (e) => {
      local.gold = Math.min(500, Math.max(0, Number(e.target.value) || 0));
      render();
    });
  }

  window.TFT_HUB.tabs.roll = { render };
})();
