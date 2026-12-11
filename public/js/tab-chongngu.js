(() => {
  const PHASES = ['Đầu game', 'Giữa game', 'Cuối game', 'Tâm lý'];
  const ROLL_STAGES = [
    { id: '3-2', label: '3-2', idx: 1 },
    { id: '3-5', label: '3-5', idx: 2 },
    { id: '4-1', label: '4-1', idx: 3 },
    { id: '4-2', label: '4-2', idx: 4 },
    { id: '4-5', label: '4-5', idx: 5 },
    { id: '5-1', label: '5-1', idx: 6 },
    { id: '5-2+', label: '5-2 trở đi', idx: 7 },
    { id: 'missed', label: 'Chưa ra kịp', idx: 9 },
  ];

  const TEMPO_BENCHMARKS = {
    'Fast 8': { stage: '4-2', idx: 4 },
    'Fast 9': { stage: '5-1', idx: 6 },
    'Reroll Cấp 5/6': { stage: '4-1', idx: 3 },
    'Reroll Cấp 7': { stage: '4-5', idx: 5 },
  };

  function defaultReviewState() {
    return {
      earlyHp: 'mid',
      earlyStreak: 'winstreak',
      earlySlam: 'yes',
      midEco: 'ok',
      midContest: 'uncontested',
      lateCap: 'partial',
      latePos: 'ok',
      tempoType: 'auto',
      rollStage: '4-2',
      carryItems: [],
      tankItems: [],
    };
  }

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
    reviewOpen: false,
    review: defaultReviewState(),
    historyFilter: 'all',
    historyModeFilter: 'ALL',
    riotSyncLoading: false,
    riotSyncCount: 10,
    riotDraftId: '',
    riotDraftRegion: '',
    riotDraftKey: '',
    editingMatchId: null,
    editingRiotData: null,
    editingCreatedAt: null,
  };

  function resetFormToNew() {
    local.editingMatchId = null;
    local.editingRiotData = null;
    local.editingCreatedAt = null;
    local.errorTagIds.clear();
    local.description = '';
    local.screenshots = [];
    local.aiResult = null;
    local.review = defaultReviewState();
  }

  function loadMatchIntoEditor(m) {
    if (!m) return;
    local.editingMatchId = m.id;
    local.editingRiotData = m.riotData || null;
    local.editingCreatedAt = m.createdAt || null;
    local.rank = Number(m.rank) || 4;
    local.mode = ['Rank', 'Scrim', 'Giải', 'Thường', 'Cặp Đôi'].includes(m.mode) ? m.mode : 'Rank';
    local.compName = m.compName || '';
    local.augments = [m.augments?.[0] || '', m.augments?.[1] || '', m.augments?.[2] || ''];
    local.errorTagIds = new Set(m.errorTagIds || []);
    local.description = m.description || '';
    local.screenshots = Array.isArray(m.screenshots) ? [...m.screenshots] : [];
    local.aiResult = m.aiAnalysis || null;
    local.review = {
      ...defaultReviewState(),
      ...(m.matchReview?.inputs || {}),
    };

    const rvCarry = (m.matchReview?.items?.carryEval || []).map((x) => x.apiName).filter(Boolean);
    const rvTank = (m.matchReview?.items?.tankEval || []).map((x) => x.apiName).filter(Boolean);
    local.review.carryItems = rvCarry.length ? rvCarry.slice(0, 3) : (m.riotData?.carryItems || []).slice(0, 3);
    local.review.tankItems = rvTank.length ? rvTank.slice(0, 3) : (m.riotData?.tankItems || []).slice(0, 3);
    local.reviewOpen = true;
  }

  function analyzeRiotDiagnostics(m) {
    const rd = m?.riotData;
    if (!rd) return [];
    const r = Number(m.rank) || 0;
    const issues = [];
    const units = Array.isArray(rd.units) ? rd.units : [];

    if (Number(rd.goldLeft) >= 20 && r >= 5) {
      issues.push({
        level: 'danger',
        label: `Dư ${rd.goldLeft}v lúc chết`,
      });
    }

    const compLower = String(m.compName || '').toLowerCase();
    const isFastComp = /fast\s*8|fast\s*9|lên\s*8|lên\s*9/i.test(compLower);
    if (r >= 6 && Number(rd.level) > 0 && Number(rd.level) <= 7 && (isFastComp || Number(rd.lastRound) >= 22)) {
      issues.push({
        level: 'warn',
        label: `Chết sớm ở Cấp ${rd.level}`,
      });
    }

    if (units.length >= 4 && r >= 5) {
      const maxItemsOnUnit = units.reduce((mx, u) => Math.max(mx, Array.isArray(u.items) ? u.items.length : 0), 0);
      if (maxItemsOnUnit < 3) {
        issues.push({
          level: 'warn',
          label: 'Thiếu carry đủ 3 đồ',
        });
      }
      const upgraded = units.filter((u) => Number(u.tier) >= 2).length;
      if (upgraded / units.length < 0.45) {
        issues.push({
          level: 'warn',
          label: `Đội hình mỏng (${upgraded}/${units.length} tướng 2★+)`,
        });
      }
    }

    return issues;
  }

  function buildCompPerformanceStats(matches) {
    const map = new Map();
    for (const m of matches || []) {
      const name = String(m.compName || '').trim();
      if (!name || /không rõ/i.test(name)) continue;
      const r = Number(m.rank);
      if (!Number.isFinite(r) || r < 1 || r > 8) continue;
      if (!map.has(name)) {
        map.set(name, { name, games: 0, top4: 0, rankSum: 0 });
      }
      const rec = map.get(name);
      rec.games += 1;
      if (r <= 4) rec.top4 += 1;
      rec.rankSum += r;
    }
    return Array.from(map.values())
      .map((x) => ({
        ...x,
        avp: Number((x.rankSum / x.games).toFixed(2)),
        top4Pct: Math.round((x.top4 / x.games) * 100),
      }))
      .sort((a, b) => b.games - a.games || a.avp - b.avp);
  }

  function renderRiotBoardHtml(riotData, maxUnits = 9, showNames = false) {
    if (!riotData || !Array.isArray(riotData.units) || riotData.units.length === 0) return '';
    const { escapeHtml, iconUrl, costClass, tipAttrs, getGameMaps } = window.TFT_HUB.helpers;
    const { champMap, allItemsMap } = getGameMaps();
    return `
      <div class="riot-board-strip">
        ${riotData.units
          .slice(0, maxUnits)
          .map((u) => {
            const champObj = champMap.get(u.apiName);
            const icon = u.iconPath || champObj?.iconPath || '';
            const stars = '★'.repeat(Math.min(3, Math.max(1, Number(u.tier) || 1)));
            const starCls = Number(u.tier) >= 3 ? 'star-3' : Number(u.tier) === 2 ? 'star-2' : 'star-1';
            const itemsHtml = (u.items || [])
              .slice(0, 3)
              .map((it) => {
                const fullIt = allItemsMap.get(it.apiName);
                const itIcon = it.iconPath || fullIt?.iconPath || '';
                const itName = it.name || fullIt?.name || it.apiName;
                return `<img src="${iconUrl(itIcon, itName)}" ${tipAttrs('item', fullIt ? fullIt.apiName : it.apiName)} />`;
              })
              .join('');
            return `
              <div class="riot-unit-mini" ${tipAttrs('champion', champObj ? champObj.apiName : u.apiName)}>
                <div class="riot-unit-stars ${starCls}">${stars}</div>
                <img class="riot-unit-img ${costClass(u.cost)}" src="${iconUrl(icon, u.name)}" />
                ${itemsHtml ? `<div class="riot-unit-items">${itemsHtml}</div>` : ''}
                ${showNames ? `<div class="riot-unit-name">${escapeHtml(u.name)}</div>` : ''}
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function formatLastSync(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
    } catch {
      return '';
    }
  }

  function renderRiotSyncBanner(settings) {
    const { escapeHtml } = window.TFT_HUB.helpers;
    const isConnected = Boolean(settings?.riotId && settings?.hasRiotKey);
    const regions = [
      ['VN2', 'VN2 — Việt Nam'],
      ['SG2', 'SG2 — Đông Nam Á'],
      ['KR', 'KR — Hàn Quốc'],
      ['TW2', 'TW2 — Đài Loan'],
      ['JP1', 'JP1 — Nhật Bản'],
      ['OC1', 'OC1 — Châu Đại Dương'],
      ['NA1', 'NA1 — Bắc Mỹ'],
      ['EUW1', 'EUW1 — Tây Âu'],
    ];

    const countSelect = `
      <select id="cnRiotCount" class="riot-count-select" title="Số trận kéo về mỗi lần đồng bộ">
        <option value="5" ${local.riotSyncCount === 5 ? 'selected' : ''}>5 trận gần nhất</option>
        <option value="10" ${local.riotSyncCount === 10 ? 'selected' : ''}>10 trận gần nhất</option>
        <option value="15" ${local.riotSyncCount === 15 ? 'selected' : ''}>15 trận gần nhất</option>
      </select>
    `;

    if (isConnected) {
      const profile = settings.riotProfile || {};
      const lastSync = formatLastSync(profile.lastSyncedAt);
      return `
        <div class="card riot-sync-banner">
          <div class="flex-between" style="flex-wrap:wrap;gap:10px;">
            <div class="flex-row" style="gap:10px;">
              <span class="riot-badge">🎮 Riot ID đã gắn</span>
              <strong style="font-size:15px;color:#f8fafc;">${escapeHtml(settings.riotId)}</strong>
              <span class="badge-sample">${escapeHtml(settings.riotRegion || 'VN2')}</span>
              ${profile.rankText ? `<span class="badge-sample" style="color:#fde047;border-color:rgba(234,179,8,0.4);">${escapeHtml(profile.rankText)}</span>` : ''}
              ${lastSync ? `<span class="muted" style="font-size:12px;">Cập nhật lúc ${escapeHtml(lastSync)}</span>` : ''}
            </div>
            <div class="flex-row">
              ${countSelect}
              <button id="cnRiotSyncBtn" class="btn-cyan" ${local.riotSyncLoading ? 'disabled' : ''}>
                ${local.riotSyncLoading ? '⏳ Đang kéo trận...' : '🔄 Đồng bộ lịch sử trận'}
              </button>
              <button id="cnRiotEditBtn" class="btn-sm">⚙️ Đổi ID / Mã Riot</button>
            </div>
          </div>
        </div>
      `;
    }

    const draftId = local.riotDraftId || settings?.riotId || '';
    const draftRegion = local.riotDraftRegion || settings?.riotRegion || 'VN2';

    return `
      <div class="card riot-sync-banner stack-sm">
        <div class="flex-between" style="flex-wrap:wrap;gap:8px;">
          <div>
            <strong style="color:#67e8f9;font-size:14.5px;">🎮 Gắn Riot ID để tự kéo lịch sử trận &amp; chấm điểm đồ tự động</strong>
            <div class="muted">Không cần nhập tay tướng hay đồ nữa — bấm 1 nút là kéo 10–15 trận mới nhất từ tài khoản của bạn.</div>
          </div>
        </div>
        <div class="riot-inline-form">
          <input id="cnRiotDraftId" type="text" placeholder="Riot ID (Ví dụ: TenCuaBan#VN2)" value="${escapeHtml(draftId)}" />
          <select id="cnRiotDraftRegion">
            ${regions.map(([val, lbl]) => `<option value="${val}" ${draftRegion === val ? 'selected' : ''}>${lbl}</option>`).join('')}
          </select>
          <input id="cnRiotDraftKey" type="password" placeholder="${settings?.hasRiotKey ? 'Đã có mã Riot (nhập nếu muốn đổi)' : 'Dán mã Riot (RGAPI-...)'}" value="${escapeHtml(local.riotDraftKey)}" />
          ${countSelect}
          <button id="cnRiotQuickSyncBtn" class="btn-cyan" ${local.riotSyncLoading ? 'disabled' : ''}>
            ${local.riotSyncLoading ? '⏳ Đang kết nối...' : '💾 Kết nối & Kéo trận ngay'}
          </button>
        </div>
        <details class="riot-guide-box">
          <summary>❓ Chưa có mã Riot? Xem cách lấy miễn phí trong 30 giây</summary>
          <ol class="riot-guide-steps">
            <li>Vào trang <strong>developer.riotgames.com</strong> và đăng nhập bằng tài khoản Riot đang chơi.</li>
            <li>Ở trang đầu, mục <strong>Development API Key</strong>: xác nhận không phải robot rồi bấm <strong>REGENERATE API KEY</strong> (hoặc copy mã đang có).</li>
            <li>Bấm <strong>COPY</strong> dãy mã <code>RGAPI-...</code> dán vào ô bên trên rồi bấm <strong>Kết nối &amp; Kéo trận ngay</strong>.</li>
            <li><em>Mẹo:</em> Mã dùng thử miễn phí có hạn 24 giờ; hôm sau muốn kéo trận mới bạn chỉ cần vào lấy lại mã là xong.</li>
          </ol>
        </details>
      </div>
    `;
  }

  function scoreToGrade(score) {
    if (score >= 90) return 'S';
    if (score >= 78) return 'A';
    if (score >= 62) return 'B';
    if (score >= 45) return 'C';
    return 'D';
  }

  function classifyItemRole(item) {
    if (!item) return 'flex';
    const text = `${item.apiName || ''} ${item.name || ''} ${(item.statsText || []).join(' ')} ${item.desc || ''}`;
    if (/Warmog|Gargoyle|Crownguard|Bramble|DragonsClaw|Sunfire|Evenshroud|ProtectorsVow|Steadfast|SpiritVisage|IonicSpark|Thú Tượng|Giáp Máu|Vuốt Rồng|Áo Choàng Gai|Giáp Lửa|Giáp Tâm Linh|Vương Miện Hoàng Gia/i.test(text)) {
      return 'tank';
    }
    if (/HandOfJustice|Guardbreaker|StrikersFlail|Quicksilver|Bàn Tay Công Lý|Chùy|Khăn Giải Thuật/i.test(text)) {
      return 'flex';
    }
    if (/SMPT|BlueBuff|JeweledGauntlet|Rabadon|Archangel|Nashor|Morello|VoidStaff|AdaptiveHelm|HextechGunblade|SpearOfShojin|Bùa Xanh|Găng Bảo Thạch|Mũ Phù Thủy|Quyền Trượng|Nanh Nashor|Quỷ Thư|Trượng Hư Vô|Shojin/i.test(text)) {
      return 'ap';
    }
    if (/SMCK|TĐĐ|Chí Mạng|InfinityEdge|Guinsoo|Deathblade|LastWhisper|RedBuff|Kraken|GiantSlayer|Bloodthirster|Sterak|Titans|EdgeOfNight|Cuồng Đao|Vô Cực|Cung Xanh|Kiếm Tử Thần|Bùa Đỏ|Diệt Khổng Lồ|Huyết Kiếm|Quyền Năng/i.test(text)) {
      return 'ad';
    }
    return 'flex';
  }

  function detectTempoType(comp, compName) {
    const raw = `${comp?.metaStats?.levelling || ''} ${compName || ''}`;
    if (/Fast 9/i.test(raw)) return 'Fast 9';
    if (/Reroll Cấp [56]|lvl [56]/i.test(raw)) return 'Reroll Cấp 5/6';
    if (/Reroll Cấp 7|lvl 7/i.test(raw)) return 'Reroll Cấp 7';
    return 'Fast 8';
  }

  function evaluateMatchReview(state, comps, gameMaps) {
    const { normalizeVi } = window.TFT_HUB.helpers;
    const { allItemsMap } = gameMaps;
    const rv = state.review;
    const nComp = normalizeVi(state.compName);
    const matchedComp = nComp
      ? comps.find((c) => normalizeVi(c.name) === nComp) || comps.find((c) => normalizeVi(c.name).includes(nComp))
      : null;

    // 1. Đầu trận
    let earlyScore = 55;
    if (rv.earlyHp === 'high') earlyScore += 28;
    else if (rv.earlyHp === 'mid') earlyScore += 14;
    else earlyScore -= 12;

    if (rv.earlyStreak === 'winstreak') earlyScore += 14;
    else if (rv.earlyStreak === 'losestreak') earlyScore += 6;
    else earlyScore -= 10;

    if (rv.earlySlam === 'yes') earlyScore += 8;
    else earlyScore -= 12;
    earlyScore = Math.max(20, Math.min(100, earlyScore));

    const earlyComment =
      earlyScore >= 80
        ? 'Giữ máu & chuỗi đầu game rất tốt, tạo tiền đề khỏe để đánh vòng 4.'
        : rv.earlyStreak === 'mixed'
          ? 'Chuỗi thắng thua bị gãy (thắng-thua xen kẽ) làm hụt lợi tức lẫn máu đầu trận.'
          : rv.earlySlam === 'no'
            ? 'Giữ mảnh đồ quá lâu chưa ghép khiến mất thêm máu oan ở vòng 2.'
            : 'Lượng máu đầu trận ở mức tạm ổn, cần giữ chuỗi rõ ràng hơn để tối ưu vàng.';

    // 2. Giữa trận
    let midScore = 60;
    if (rv.midEco === 'strong') midScore += 26;
    else if (rv.midEco === 'ok') midScore += 10;
    else midScore -= 20;

    if (rv.midContest === 'uncontested') midScore += 14;
    else if (rv.midContest === 'one') midScore += 2;
    else midScore -= 18;
    midScore = Math.max(20, Math.min(100, midScore));

    const midComment =
      midScore >= 80
        ? 'Kinh tế vòng 3 giữ đẹp và chọn hướng bài thoáng, ít bị tranh.'
        : rv.midContest === 'contested'
          ? 'Bài bị nhiều nhà tranh ở giữa game; nếu không ra sớm nên xoay bài Anti-Meta.'
          : rv.midEco === 'broke'
            ? 'Vỡ kinh tế ở vòng 3 nên thiếu vàng nâng cấp ở giai đoạn chuyển giao.'
            : 'Giữa trận ổn định, cần chú ý soi lobby sớm hơn ở 3-2 để đỡ bị tranh bài.';

    // 3. Cuối trận
    let lateScore = 55;
    if (rv.lateCap === 'capped') lateScore += 28;
    else if (rv.lateCap === 'partial') lateScore += 10;
    else lateScore -= 18;

    if (rv.latePos === 'good') lateScore += 17;
    else if (rv.latePos === 'ok') lateScore += 4;
    else lateScore -= 16;
    lateScore = Math.max(20, Math.min(100, lateScore));

    const lateComment =
      lateScore >= 80
        ? 'Đội hình hoàn thiện đủ 2 sao + xếp bài né góc tốt ở những vòng cuối.'
        : rv.latePos === 'bad'
          ? 'Thua đáng tiếc ở cuối trận do xếp bài chưa đảo góc hoặc chưa soi nhà đối thủ.'
          : rv.lateCap === 'stuck'
            ? 'Thiếu tướng 2 sao hoặc không kịp lên cấp chốt bài nên hụt sát thương cuối game.'
            : 'Khung cuối game đạt mức trung bình, cần tối ưu thêm vị trí đứng và kẹp tướng 5 vàng.';

    // 4. Tempo Roll tướng
    const effectiveType = rv.tempoType === 'auto' ? detectTempoType(matchedComp, state.compName) : rv.tempoType;
    const bench = TEMPO_BENCHMARKS[effectiveType] || TEMPO_BENCHMARKS['Fast 8'];
    const actualObj = ROLL_STAGES.find((s) => s.id === rv.rollStage) || ROLL_STAGES[3];
    const diff = actualObj.idx - bench.idx;

    let tempoStatus = 'ontime';
    let tempoLabel = '✅ Đúng tempo bình thường';
    let tempoScore = 92;
    let tempoComment = `Bạn roll ở ${actualObj.label}, rất khớp nhịp chuẩn (${bench.stage}) của bài ${effectiveType}.`;

    if (rv.rollStage === 'missed') {
      tempoStatus = 'very_slow';
      tempoLabel = '🚨 Chưa ra kịp tướng / Trễ nhịp';
      tempoScore = 32;
      tempoComment = `Bài ${effectiveType} thường cần chốt khung ở ${bench.stage}; việc roll trễ hoặc hết tiền mà chưa ra tướng khiến hụt máu sâu.`;
    } else if (diff <= -2) {
      tempoStatus = 'early';
      tempoLabel = '⚡ Roll sớm hơn tempo chuẩn';
      tempoScore = 76;
      tempoComment = `Nhịp chuẩn của ${effectiveType} là ${bench.stage}, bạn xả tiền sớm ở ${actualObj.label} (chỉ nên làm vậy khi máu quá thấp).`;
    } else if (diff === -1) {
      tempoStatus = 'ontime';
      tempoLabel = '⚡ Sớm 1 nhịp (Chủ động giữ máu)';
      tempoScore = 88;
      tempoComment = `Roll ở ${actualObj.label} (sớm 1 nhịp so với ${bench.stage}) giúp cướp tướng trước lobby nhưng hơi tốn vàng.`;
    } else if (diff === 0) {
      tempoStatus = 'ontime';
      tempoLabel = '✅ Đúng tempo bình thường';
      tempoScore = 95;
      tempoComment = `Thời điểm roll ${actualObj.label} khớp chuẩn ${bench.stage} của bài ${effectiveType}.`;
    } else if (diff === 1) {
      tempoStatus = 'slow';
      tempoLabel = '⚠️ Chậm 1 nhịp so với tempo';
      tempoScore = 64;
      tempoComment = `Roll ở ${actualObj.label} hơi chậm 1 nhịp so với mốc ${bench.stage} của ${effectiveType}, dễ bị các nhà khác bốc mất tướng 4–5 vàng.`;
    } else {
      tempoStatus = 'very_slow';
      tempoLabel = '🚨 Chậm nhiều nhịp so với tempo';
      tempoScore = 40;
      tempoComment = `Roll tận ${actualObj.label} là quá muộn so với chuẩn ${bench.stage} của ${effectiveType}, bể tướng đã mỏng và rất dễ out top.`;
    }

    // 5. Mức độ tối ưu trang bị
    const referenceBis = matchedComp?.bisItems || [];
    const referenceTank = matchedComp?.slamItems || [];
    const refCarryRoles = new Set(referenceBis.map((id) => classifyItemRole(allItemsMap.get(id))).filter((r) => r !== 'flex'));

    const carryEval = rv.carryItems
      .map((id) => {
        const it = allItemsMap.get(id);
        if (!it) return null;
        if (referenceBis.length === 0) {
          const r = classifyItemRole(it);
          return { apiName: id, name: it.name, iconPath: it.iconPath, status: r === 'tank' ? 'off' : 'good', label: r === 'tank' ? 'Đồ Tank' : 'Đồ công' };
        }
        if (referenceBis.includes(id)) {
          return { apiName: id, name: it.name, iconPath: it.iconPath, status: 'bis', label: 'Chuẩn BIS' };
        }
        const role = classifyItemRole(it);
        if (role === 'flex' || refCarryRoles.has(role)) {
          return { apiName: id, name: it.name, iconPath: it.iconPath, status: 'good', label: 'Thay ổn' };
        }
        return { apiName: id, name: it.name, iconPath: it.iconPath, status: 'off', label: 'Lệch đồ' };
      })
      .filter(Boolean);

    const tankEval = rv.tankItems
      .map((id) => {
        const it = allItemsMap.get(id);
        if (!it) return null;
        if (referenceTank.includes(id)) {
          return { apiName: id, name: it.name, iconPath: it.iconPath, status: 'bis', label: 'Chuẩn Tank' };
        }
        const role = classifyItemRole(it);
        if (role === 'tank' || role === 'flex') {
          return { apiName: id, name: it.name, iconPath: it.iconPath, status: 'good', label: 'Thủ ổn' };
        }
        return { apiName: id, name: it.name, iconPath: it.iconPath, status: 'off', label: 'Lệch thủ' };
      })
      .filter(Boolean);

    let itemPct = null;
    if (carryEval.length || tankEval.length) {
      const carryAvg = carryEval.length
        ? carryEval.reduce((acc, x) => acc + (x.status === 'bis' ? 100 : x.status === 'good' ? 70 : 25), 0) / carryEval.length
        : null;
      const tankAvg = tankEval.length
        ? tankEval.reduce((acc, x) => acc + (x.status === 'bis' ? 100 : x.status === 'good' ? 80 : 25), 0) / tankEval.length
        : null;
      if (carryAvg !== null && tankAvg !== null) itemPct = Math.round(carryAvg * 0.7 + tankAvg * 0.3);
      else itemPct = Math.round(carryAvg !== null ? carryAvg : tankAvg);
    }

    const missingBis = referenceBis.filter((id) => !rv.carryItems.includes(id));
    let itemComment = 'Chọn tối đa 3 món đồ Chủ lực (và Tank nếu có) để chấm % tối ưu so với đồ chuẩn Meta.';
    if (itemPct !== null) {
      if (itemPct >= 90) {
        itemComment = 'Bộ trang bị rất chuẩn BIS, tối đa hóa được sát thương lẫn khả năng gánh đội.';
      } else if (itemPct >= 70) {
        itemComment = matchedComp
          ? `Đồ dùng ổn nhưng chưa tối ưu hết BIS của ${matchedComp.name}; còn thiếu mảnh để ghép đồ chuẩn.`
          : 'Các món đồ phù hợp hướng sát thương chủ lực nhưng chưa so với giáo án cụ thể.';
      } else {
        itemComment = 'Trang bị bị lệch vai trò chủ lực/chống chịu hoặc lắp quá nhiều đồ phụ, gây thiếu sát thương cuối trận.';
      }
    }

    const activeScores = [earlyScore, midScore, lateScore, tempoScore];
    if (itemPct !== null) activeScores.push(itemPct);
    const overallScore = Math.round(activeScores.reduce((a, b) => a + b, 0) / activeScores.length);

    return {
      matchedCompName: matchedComp?.name || '',
      inputs: {
        earlyHp: rv.earlyHp,
        earlyStreak: rv.earlyStreak,
        earlySlam: rv.earlySlam,
        midEco: rv.midEco,
        midContest: rv.midContest,
        lateCap: rv.lateCap,
        latePos: rv.latePos,
        tempoType: rv.tempoType,
        rollStage: rv.rollStage,
      },
      early: { score: earlyScore, grade: scoreToGrade(earlyScore), comment: earlyComment },
      mid: { score: midScore, grade: scoreToGrade(midScore), comment: midComment },
      late: { score: lateScore, grade: scoreToGrade(lateScore), comment: lateComment },
      tempo: {
        effectiveType,
        benchmarkStage: bench.stage,
        actualStage: actualObj.label,
        status: tempoStatus,
        statusLabel: tempoLabel,
        score: tempoScore,
        grade: scoreToGrade(tempoScore),
        comment: tempoComment,
      },
      items: {
        scorePct: itemPct,
        grade: itemPct !== null ? scoreToGrade(itemPct) : null,
        carryEval,
        tankEval,
        referenceBis,
        referenceTank,
        missingBis,
        comment: itemComment,
      },
      overall: { score: overallScore, grade: scoreToGrade(overallScore) },
    };
  }

  function openReviewItemPicker(targetKey) {
    const { escapeHtml, normalizeVi, iconUrl, tipAttrs, openModal, closeModal, showToast } = window.TFT_HUB.helpers;
    const gd = window.TFT_HUB.state.gameData || {};
    const seen = new Set();
    const pool = [
      ...(gd.completedItems || []),
      ...(gd.artifacts || []),
      ...(gd.emblems || []),
      ...(gd.radiantItems || []),
    ].filter((it) => {
      if (!it || seen.has(it.name)) return false;
      seen.add(it.name);
      return true;
    });
    let q = '';
    const title = targetKey === 'carryItems' ? '⚔️ Chọn đồ Chủ lực đã lắp (tối đa 3)' : '🛡️ Chọn đồ Tank đã lắp (tối đa 3)';

    const box = openModal(`
      <div class="stack-md">
        <div class="flex-between">
          <h3 style="margin:0;">${title}</h3>
          <button id="ripClose" class="btn-sm">Đóng</button>
        </div>
        <div id="ripSelected" class="flex-row"></div>
        <input id="ripSearch" type="text" placeholder="Tìm tên trang bị tiếng Việt..." />
        <div id="ripGrid" class="icon-grid" style="max-height:300px;"></div>
        <div class="flex-between">
          <button id="ripClear" class="btn-sm btn-danger">Xóa hết đồ đã chọn</button>
          <button id="ripDone" class="btn-primary">Xong</button>
        </div>
      </div>
    `);

    function renderSelected() {
      const wrap = box.querySelector('#ripSelected');
      const list = local.review[targetKey] || [];
      wrap.innerHTML = list.length
        ? list
            .map((id, i) => {
              const it = pool.find((x) => x.apiName === id);
              return `<button class="btn-sm" data-rip-rm="${i}" style="display:inline-flex;align-items:center;gap:4px;">
                <img src="${iconUrl(it?.iconPath, it?.name)}" style="width:18px;height:18px;border-radius:4px;" />
                <span>${escapeHtml(it?.name || id)} ×</span>
              </button>`;
            })
            .join('')
        : `<span class="muted">Chưa chọn món nào (bấm món bên dưới để thêm)</span>`;

      wrap.querySelectorAll('[data-rip-rm]').forEach((b) =>
        b.addEventListener('click', () => {
          local.review[targetKey].splice(Number(b.dataset.ripRm), 1);
          renderSelected();
        })
      );
    }

    function renderGrid() {
      const nq = normalizeVi(q);
      const list = nq ? pool.filter((it) => normalizeVi(it.name).includes(nq)) : pool;
      const grid = box.querySelector('#ripGrid');
      grid.innerHTML = list
        .slice(0, 90)
        .map(
          (it) => `
          <div class="icon-tile" data-rip-add="${escapeHtml(it.apiName)}" ${tipAttrs('item', it.apiName)}>
            <img src="${iconUrl(it.iconPath, it.name)}" />
            <span>${escapeHtml(it.name)}</span>
          </div>
        `
        )
        .join('');
      grid.querySelectorAll('[data-rip-add]').forEach((el) =>
        el.addEventListener('click', () => {
          if (local.review[targetKey].length >= 3) {
            showToast('Tối đa 3 món trang bị cho mỗi tướng.', 'danger');
            return;
          }
          local.review[targetKey].push(el.dataset.ripAdd);
          renderSelected();
        })
      );
    }

    renderSelected();
    renderGrid();
    box.querySelector('#ripSearch').addEventListener('input', (e) => {
      q = e.target.value;
      renderGrid();
    });
    box.querySelector('#ripClear').addEventListener('click', () => {
      local.review[targetKey] = [];
      renderSelected();
    });
    box.querySelector('#ripClose').addEventListener('click', () => {
      closeModal();
      render();
    });
    box.querySelector('#ripDone').addEventListener('click', () => {
      closeModal();
      render();
    });
  }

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
      try {
        const saved = await apiJson('/api/mistakes', {
          method: 'PUT',
          body: JSON.stringify({ ...mistakes, errorTags: [...mistakes.errorTags, newTag] }),
        });
        window.TFT_HUB.state.mistakes = saved;
        local.errorTagIds.add(newTag.id);
        closeModal();
        showToast('Đã thêm thẻ lỗi mới!', 'good');
        render();
      } catch (err) {
        showToast(err.message || 'Không thể lưu thẻ lỗi mới.', 'danger');
      }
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
      try {
        const saved = await apiJson('/api/mistakes', {
          method: 'PUT',
          body: JSON.stringify({ ...mistakes, errorTags: draftTags }),
        });
        window.TFT_HUB.state.mistakes = saved;
        closeModal();
        showToast('Đã lưu bộ phác đồ!', 'good');
        render();
      } catch (err) {
        showToast(err.message || 'Không thể lưu bộ phác đồ.', 'danger');
      }
    });
  }

  function renderMatchReviewSummaryHtml(mr) {
    if (!mr) return '';
    const { escapeHtml, iconUrl } = window.TFT_HUB.helpers;
    return `
      <div class="card stack-sm" style="background:var(--bg-elevated);padding:12px;">
        <div class="flex-between">
          <strong style="color:#f7d774;">📊 Phân tích lại trận đấu</strong>
          <span class="review-grade-pill grade-${mr.overall?.grade || 'B'}">Tổng: Hạng ${mr.overall?.grade || 'B'} (${mr.overall?.score || 0}đ)</span>
        </div>
        <div class="stack-sm" style="font-size:13px;">
          <div><span class="review-grade-pill grade-${mr.early?.grade || 'B'}">${mr.early?.grade}</span> <strong>Đầu trận:</strong> ${escapeHtml(mr.early?.comment)}</div>
          <div><span class="review-grade-pill grade-${mr.mid?.grade || 'B'}">${mr.mid?.grade}</span> <strong>Giữa trận:</strong> ${escapeHtml(mr.mid?.comment)}</div>
          <div><span class="review-grade-pill grade-${mr.late?.grade || 'B'}">${mr.late?.grade}</span> <strong>Cuối trận:</strong> ${escapeHtml(mr.late?.comment)}</div>
          <div><span class="review-grade-pill grade-${mr.tempo?.grade || 'B'}">${mr.tempo?.grade}</span> <strong>Tempo Roll:</strong> ${escapeHtml(mr.tempo?.statusLabel)} — ${escapeHtml(mr.tempo?.comment)}</div>
          <div>
            <span class="review-grade-pill grade-${mr.items?.grade || 'B'}">${mr.items?.scorePct !== null && mr.items?.scorePct !== undefined ? `${mr.items.scorePct}%` : '—'}</span>
            <strong>Tối ưu trang bị:</strong> ${escapeHtml(mr.items?.comment)}
          </div>
          ${
            mr.items?.carryEval?.length
              ? `<div class="flex-row">${mr.items.carryEval
                  .map(
                    (it) => `<span class="item-opt-chip ${it.status}"><img src="${iconUrl(it.iconPath, it.name)}" style="width:18px;height:18px;border-radius:4px;" />${escapeHtml(it.name)} (${escapeHtml(it.label)})</span>`
                  )
                  .join('')}</div>`
              : ''
          }
        </div>
      </div>
    `;
  }

  function openMatchDetailModal(m) {
    const { escapeHtml, openModal, closeModal, pinRule, getGameMaps, tipAttrs, iconUrl } = window.TFT_HUB.helpers;
    const tagMap = new Map((window.TFT_HUB.state.mistakes.errorTags || []).map((t) => [t.id, t]));
    const { traitByName } = getGameMaps();
    const rd = m.riotData;
    const riotDetailHtml = rd
      ? `
        <div class="card stack-sm" style="background:var(--bg-elevated);padding:12px;">
          <div class="flex-between" style="flex-wrap:wrap;">
            <strong style="color:#67e8f9;">🎮 Dữ liệu bàn cờ cuối trận từ Riot</strong>
            <div class="flex-row" style="font-size:12px;">
              <span class="badge-sample">Cấp ${rd.level}</span>
              ${rd.lastRoundLabel ? `<span class="badge-sample">Dừng ở vòng ${escapeHtml(rd.lastRoundLabel)}</span>` : ''}
              <span class="badge-sample ${rd.goldLeft >= 20 && Number(m.rank) >= 6 ? 'riot-warn-pill' : ''}">Vàng dư: ${rd.goldLeft}v</span>
              <span class="badge-sample">Loại ${rd.playersEliminated || 0} nhà</span>
            </div>
          </div>
          ${
            (rd.traits || []).length
              ? `<div class="flex-row">${rd.traits
                  .map((t) => {
                    const trObj = traitByName.get(t.name);
                    return `<span class="trait-badge trait-tier-${escapeHtml(t.tierKey || 'bronze')}" ${trObj ? tipAttrs('trait', trObj.name) : ''}>
                      ${t.iconPath || trObj?.iconPath ? `<img src="${iconUrl(t.iconPath || trObj?.iconPath, t.name)}" />` : ''}
                      <span>${t.numUnits} ${escapeHtml(t.name)}</span>
                    </span>`;
                  })
                  .join('')}</div>`
              : ''
          }
          ${renderRiotBoardHtml(rd, 12, true)}
        </div>
      `
      : '';

    const box = openModal(`
      <div class="stack-md">
        <div class="flex-between" style="flex-wrap:wrap;">
          <h3 style="margin:0;">Top ${m.rank} — ${escapeHtml(m.compName || 'Không ghi tên bài')} (${escapeHtml(m.mode)})</h3>
          <div class="flex-row">
            <button id="mdLoadEditor" class="btn-sm btn-primary">✏️ Nạp vào khung Mổ băng</button>
            <button id="mdClose" class="btn-sm">Đóng</button>
          </div>
        </div>
        <div class="muted">Lõi đã chọn: ${(m.augments || []).filter(Boolean).map(escapeHtml).join(' • ') || 'Không có'}</div>
        ${riotDetailHtml}
        ${renderMatchReviewSummaryHtml(m.matchReview)}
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
            ? `<div class="card stack-sm" style="background:var(--bg-elevated);padding:12px;">
                <div style="color:#fda4af;font-weight:700;">1. Bước ngoặt sai lầm chí mạng:</div>
                <div style="margin-bottom:8px;">${escapeHtml(m.aiAnalysis.turningPoint)}</div>
                <div style="color:#6ee7b7;font-weight:700;">2. Phương án giảm thiểu rủi ro tối ưu:</div>
                <div style="margin-bottom:8px;">${escapeHtml(m.aiAnalysis.mitigation)}</div>
                <div style="color:#fde047;font-weight:700;">3. Bài học cần nhớ cho trận sau:</div>
                <div style="margin-top:4px;">
                  <strong>"${escapeHtml(m.aiAnalysis.rule)}"</strong>
                </div>
              </div>`
            : ''
        }
      </div>
    `);
    box.querySelector('#mdClose').addEventListener('click', closeModal);
    const loadBtn = box.querySelector('#mdLoadEditor');
    if (loadBtn) {
      loadBtn.addEventListener('click', () => {
        loadMatchIntoEditor(m);
        closeModal();
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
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
    const { comps, matches, mistakes, settings } = window.TFT_HUB.state;
    const gameMaps = getGameMaps();
    const { augMap, allItemsMap } = gameMaps;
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

    const rvEval = evaluateMatchReview(local, comps, gameMaps);
    const rv = local.review;

    const pillBtn = (field, val, label) =>
      `<button class="btn-sm ${rv[field] === val ? 'btn-primary' : ''}" data-rv-set="${field}:${val}">${label}</button>`;

    const bisRefHtml = rvEval.items.referenceBis.length
      ? rvEval.items.referenceBis
          .map((id) => allItemsMap.get(id))
          .filter(Boolean)
          .map(
            (it) =>
              `<span class="item-opt-chip" ${tipAttrs('item', it.apiName)}><img src="${iconUrl(it.iconPath, it.name)}" style="width:20px;height:20px;border-radius:4px;" />${escapeHtml(it.name)}</span>`
          )
          .join('')
      : `<span class="muted">Chọn 1 bài ở ô "Bài đã chơi" để hiện đồ BIS chuẩn đối chiếu</span>`;

    root.innerHTML = `
      ${renderRiotSyncBanner(settings)}
      <div class="grid-2" style="grid-template-columns: 1.18fr 0.82fr; align-items: start; margin-top: 12px;">
        <div class="stack-md">
          ${
            local.editingMatchId
              ? `<div class="card flex-between" style="background: rgba(6, 182, 212, 0.12); border-color: rgba(6, 182, 212, 0.55); padding: 10px 14px;">
                  <div>
                    <strong style="color:#67e8f9;">✏️ Đang bổ sung Mổ băng cho trận Top ${local.rank} — ${escapeHtml(local.compName || 'Không rõ bài')}</strong>
                    <div class="muted" style="font-size:12px;">Bạn có thể bấm chọn 3 Lõi, lỗi vòng 2/3, dán ảnh hoặc gọi AI rồi bấm Cập nhật trận đấu.</div>
                  </div>
                  <button id="cnCancelEdit" class="btn-sm">Hủy / Ghi trận mới</button>
                </div>`
              : ''
          }
          <!-- Khu vực nhập kết quả trận -->
          <div class="card stack-md">
            <div class="card-title">
              <span>${local.editingMatchId ? '✏️ Cập nhật &amp; Mổ băng trận đấu' : '📝 Ghi nhận kết quả trận đấu'}</span>
              <div class="pill-row">
                ${['Rank', 'Scrim', 'Giải', 'Cặp Đôi', 'Thường']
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

            <!-- PHÂN TÍCH LẠI TRẬN ĐẤU (Mọi thứ hạng 1-8) -->
            <div class="card stack-md" style="background: rgba(6, 182, 212, 0.05); border-color: rgba(6, 182, 212, 0.32);">
              <div class="flex-between">
                <div>
                  <strong style="color:#67e8f9; font-size:15px;">📊 Phân tích lại trận đấu</strong>
                  <div class="muted">Đánh giá 3 giai đoạn, tốc độ Roll theo tempo chuẩn &amp; % tối ưu trang bị</div>
                </div>
                <button id="cnToggleReview" class="btn-sm">${local.reviewOpen ? 'Thu gọn' : 'Mở rộng'}</button>
              </div>

              <!-- Bảng điểm 5 cột tóm tắt -->
              <div class="review-pillars-grid">
                <div class="review-pillar">
                  <div class="review-pillar-label">Tổng trận</div>
                  <div class="review-pillar-val"><span class="review-grade-pill grade-${rvEval.overall.grade}">Hạng ${rvEval.overall.grade}</span></div>
                </div>
                <div class="review-pillar">
                  <div class="review-pillar-label">Đầu trận</div>
                  <div class="review-pillar-val"><span class="review-grade-pill grade-${rvEval.early.grade}">${rvEval.early.grade} (${rvEval.early.score})</span></div>
                </div>
                <div class="review-pillar">
                  <div class="review-pillar-label">Giữa trận</div>
                  <div class="review-pillar-val"><span class="review-grade-pill grade-${rvEval.mid.grade}">${rvEval.mid.grade} (${rvEval.mid.score})</span></div>
                </div>
                <div class="review-pillar">
                  <div class="review-pillar-label">Cuối trận</div>
                  <div class="review-pillar-val"><span class="review-grade-pill grade-${rvEval.late.grade}">${rvEval.late.grade} (${rvEval.late.score})</span></div>
                </div>
                <div class="review-pillar">
                  <div class="review-pillar-label">Tối ưu đồ</div>
                  <div class="review-pillar-val" style="color:${rvEval.items.scorePct === null ? '#94a3b8' : rvEval.items.scorePct >= 80 ? '#6ee7b7' : rvEval.items.scorePct >= 60 ? '#fde047' : '#fda4af'};">
                    ${rvEval.items.scorePct !== null ? `${rvEval.items.scorePct}%` : 'Chưa chọn'}
                  </div>
                </div>
              </div>

              ${
                local.reviewOpen
                  ? `
                <!-- 1. Đánh giá 3 giai đoạn -->
                <div class="review-phase-grid">
                  <div class="review-phase-card">
                    <div class="flex-between">
                      <strong>1. Đầu trận (Vòng 2)</strong>
                      <span class="review-grade-pill grade-${rvEval.early.grade}">${rvEval.early.grade}</span>
                    </div>
                    <div class="muted">Máu hết vòng 2:</div>
                    <div class="flex-row">
                      ${pillBtn('earlyHp', 'high', '>80')}
                      ${pillBtn('earlyHp', 'mid', '65-80')}
                      ${pillBtn('earlyHp', 'low', '<65')}
                    </div>
                    <div class="muted">Chuỗi đầu game:</div>
                    <div class="flex-row">
                      ${pillBtn('earlyStreak', 'winstreak', 'Chuỗi thắng')}
                      ${pillBtn('earlyStreak', 'losestreak', 'Chuỗi thua')}
                      ${pillBtn('earlyStreak', 'mixed', 'Gãy chuỗi')}
                    </div>
                    <div class="muted">Ghép đồ giữ máu:</div>
                    <div class="flex-row">
                      ${pillBtn('earlySlam', 'yes', 'Có slam sớm')}
                      ${pillBtn('earlySlam', 'no', 'Om đồ')}
                    </div>
                    <div style="font-size:12px;color:#cbd5e1;border-top:1px solid var(--border-subtle);padding-top:6px;">
                      ${escapeHtml(rvEval.early.comment)}
                    </div>
                  </div>

                  <div class="review-phase-card">
                    <div class="flex-between">
                      <strong>2. Giữa trận (Vòng 3)</strong>
                      <span class="review-grade-pill grade-${rvEval.mid.grade}">${rvEval.mid.grade}</span>
                    </div>
                    <div class="muted">Kinh tế trước vòng 4:</div>
                    <div class="flex-row">
                      ${pillBtn('midEco', 'strong', 'Khỏe ≥30v')}
                      ${pillBtn('midEco', 'ok', '10-29v')}
                      ${pillBtn('midEco', 'broke', 'Cạn tiền')}
                    </div>
                    <div class="muted">Độ tranh bài trong lobby:</div>
                    <div class="flex-row">
                      ${pillBtn('midContest', 'uncontested', 'Thoáng')}
                      ${pillBtn('midContest', 'one', '1 nhà trùng')}
                      ${pillBtn('midContest', 'contested', '≥2 nhà tranh')}
                    </div>
                    <div style="font-size:12px;color:#cbd5e1;border-top:1px solid var(--border-subtle);padding-top:6px;margin-top:auto;">
                      ${escapeHtml(rvEval.mid.comment)}
                    </div>
                  </div>

                  <div class="review-phase-card">
                    <div class="flex-between">
                      <strong>3. Cuối trận (Vòng 5+)</strong>
                      <span class="review-grade-pill grade-${rvEval.late.grade}">${rvEval.late.grade}</span>
                    </div>
                    <div class="muted">Hoàn thiện khung bài:</div>
                    <div class="flex-row">
                      ${pillBtn('lateCap', 'capped', 'Đủ 2★ / Cap')}
                      ${pillBtn('lateCap', 'partial', 'Tạm ổn')}
                      ${pillBtn('lateCap', 'stuck', 'Kẹt 1★')}
                    </div>
                    <div class="muted">Xếp bài &amp; Soi nhà:</div>
                    <div class="flex-row">
                      ${pillBtn('latePos', 'good', 'Né góc tốt')}
                      ${pillBtn('latePos', 'ok', 'Bình thường')}
                      ${pillBtn('latePos', 'bad', 'Xếp thua')}
                    </div>
                    <div style="font-size:12px;color:#cbd5e1;border-top:1px solid var(--border-subtle);padding-top:6px;margin-top:auto;">
                      ${escapeHtml(rvEval.late.comment)}
                    </div>
                  </div>
                </div>

                <!-- 2. Tempo Roll tướng -->
                <div class="card stack-sm" style="background:var(--bg-input); padding:11px;">
                  <div class="flex-between" style="flex-wrap:wrap;">
                    <strong>⏱️ Tốc độ Roll tướng so với Tempo chuẩn</strong>
                    <span class="review-grade-pill grade-${rvEval.tempo.grade}">${escapeHtml(rvEval.tempo.statusLabel)}</span>
                  </div>
                  <div class="flex-row">
                    <span class="muted">Nhịp bài:</span>
                    ${[
                      ['auto', `Tự nhận diện (${rvEval.tempo.effectiveType})`],
                      ['Fast 8', 'Fast 8 (4-2)'],
                      ['Fast 9', 'Fast 9 (5-1)'],
                      ['Reroll Cấp 5/6', 'Reroll 5/6 (4-1)'],
                      ['Reroll Cấp 7', 'Reroll 7 (4-5)'],
                    ]
                      .map(([val, lbl]) => pillBtn('tempoType', val, lbl))
                      .join('')}
                  </div>
                  <div>
                    <div class="muted" style="margin-bottom:5px;">Thực tế bạn bắt đầu Roll xả tiền ở vòng nào? (Viền nét đứt = mốc chuẩn ${rvEval.tempo.benchmarkStage}):</div>
                    <div class="tempo-bar">
                      ${ROLL_STAGES.map((st) => {
                        const isBench = st.label === rvEval.tempo.benchmarkStage;
                        const isActive = rv.rollStage === st.id;
                        return `<button class="tempo-chip ${isBench ? 'benchmark' : ''} ${isActive ? 'active' : ''}" data-rv-set="rollStage:${st.id}">${st.label}</button>`;
                      }).join('')}
                    </div>
                  </div>
                  <div style="font-size:12.5px; color:${rvEval.tempo.status === 'ontime' ? '#6ee7b7' : rvEval.tempo.status === 'slow' || rvEval.tempo.status === 'early' ? '#fde047' : '#fda4af'};">
                    ${escapeHtml(rvEval.tempo.comment)}
                  </div>
                </div>

                <!-- 3. Mức độ tối ưu trang bị -->
                <div class="card stack-sm" style="background:var(--bg-input); padding:11px;">
                  <div class="flex-between" style="flex-wrap:wrap;">
                    <strong>⚔️ Mức độ tối ưu trang bị (${rvEval.items.scorePct !== null ? `${rvEval.items.scorePct}%` : 'Chưa chọn đồ'})</strong>
                    <div class="flex-row">
                      <button id="rvPickCarry" class="btn-sm btn-primary">⚔️ Chọn đồ Chủ lực (${rv.carryItems.length}/3)</button>
                      <button id="rvPickTank" class="btn-sm">🛡️ Chọn đồ Tank (${rv.tankItems.length}/3)</button>
                    </div>
                  </div>

                  ${
                    rvEval.items.scorePct !== null
                      ? `<div class="progress-bar"><div class="progress-fill" style="width:${rvEval.items.scorePct}%;background:${rvEval.items.scorePct >= 80 ? '#10b981' : rvEval.items.scorePct >= 60 ? '#eab308' : '#f43f5e'};"></div></div>`
                      : ''
                  }

                  ${
                    rvEval.items.carryEval.length || rvEval.items.tankEval.length
                      ? `<div class="flex-row">
                          ${rvEval.items.carryEval
                            .map(
                              (it) =>
                                `<span class="item-opt-chip ${it.status}" ${tipAttrs('item', it.apiName)}><img src="${iconUrl(it.iconPath, it.name)}" style="width:20px;height:20px;border-radius:4px;" />${escapeHtml(it.name)} <strong style="font-size:11px;">(${escapeHtml(it.label)})</strong></span>`
                            )
                            .join('')}
                          ${rvEval.items.tankEval
                            .map(
                              (it) =>
                                `<span class="item-opt-chip ${it.status}" ${tipAttrs('item', it.apiName)}><img src="${iconUrl(it.iconPath, it.name)}" style="width:20px;height:20px;border-radius:4px;" />${escapeHtml(it.name)} <strong style="font-size:11px;">(${escapeHtml(it.label)})</strong></span>`
                            )
                            .join('')}
                        </div>`
                      : ''
                  }

                  <div class="flex-row" style="font-size:12px;">
                    <span class="muted">BIS chuẩn đối chiếu:</span>
                    ${bisRefHtml}
                  </div>
                  <div style="font-size:12.5px; color:#cbd5e1;">${escapeHtml(rvEval.items.comment)}</div>
                </div>
              `
                  : ''
              }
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
                      <div style="background:var(--bg-root);padding:8px 10px;border-radius:8px;border:1px solid rgba(234,179,8,0.4);">
                        <div><strong style="color:#fde047;">3. Bài học cần nhớ cho trận sau:</strong> "${escapeHtml(local.aiResult.rule)}"</div>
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
              <span class="muted">${isBot4 ? 'Lưu trận cùng bảng đánh giá & khám nghiệm Bot 4' : 'Lưu trận cùng bảng phân tích 3 giai đoạn, Tempo & Đồ'}</span>
              <button id="cnSaveMatch" class="btn-primary">${local.editingMatchId ? '💾 Cập nhật trận đấu này' : '💾 Lưu kết quả trận đấu'}</button>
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

            ${(() => {
              const recent15 = matches.slice(0, 15);
              if (!recent15.length) return '';
              const dots = recent15
                .map((m) => {
                  const r = Number(m.rank);
                  const bg = r <= 4 ? 'rgba(16,185,129,0.22)' : r === 5 ? 'rgba(245,158,11,0.22)' : 'rgba(244,63,94,0.22)';
                  const bd = r <= 4 ? '#10b981' : r === 5 ? '#f59e0b' : '#f43f5e';
                  const clr = r <= 4 ? '#6ee7b7' : r === 5 ? '#fde047' : '#fda4af';
                  return `<button type="button" data-cn-view="${escapeHtml(m.id)}" title="#${r} • ${escapeHtml(m.compName || 'Không rõ bài')}" style="min-width:28px;height:26px;padding:0 5px;border-radius:4px;border:1px solid ${bd};background:${bg};color:${clr};font-family:var(--font-mono);font-weight:800;font-size:12px;cursor:pointer;">#${r}</button>`;
                })
                .join('');
              return `
                <div class="stack-sm" style="gap:6px;">
                  <div class="muted" style="font-size:12px;">Xu hướng ${recent15.length} trận gần nhất (mới nhất bên trái — bấm để xem):</div>
                  <div class="flex-row" style="gap:5px;flex-wrap:wrap;">${dots}</div>
                </div>
              `;
            })()}

            ${(() => {
              const compStats = buildCompPerformanceStats(matches);
              const multi = compStats.filter((x) => x.games >= 2);
              const list = (multi.length ? multi : compStats).slice(0, 5);
              if (!list.length) return '';
              return `
                <div class="stack-sm" style="gap:6px;">
                  <div class="muted" style="font-size:12px;font-weight:600;">📊 Hiệu suất theo bài hay chơi:</div>
                  <div class="stack-sm" style="gap:4px;">
                    ${list
                      .map((x) => {
                        const avpC = x.avp <= 4.0 ? '#6ee7b7' : x.avp <= 4.8 ? '#fde047' : '#fda4af';
                        return `
                          <div class="flex-between" style="background:var(--bg-elevated);padding:6px 9px;border-radius:5px;font-size:12.5px;">
                            <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:56%;">${escapeHtml(x.name)}</strong>
                            <div class="flex-row" style="gap:8px;font-family:var(--font-mono);font-size:12px;">
                              <span class="muted">${x.games} trận</span>
                              <span style="color:#6ee7b7;">Top4 ${x.top4Pct}%</span>
                              <strong style="color:${avpC};">AVP ${x.avp}</strong>
                            </div>
                          </div>
                        `;
                      })
                      .join('')}
                  </div>
                </div>
              `;
            })()}

            ${
              local.summaryResult
                ? `
              <div class="card stack-sm" style="background:var(--bg-elevated);border-color:rgba(6,182,212,0.5);">
                <div><strong style="color:#fda4af;">⚠️ Thói quen xấu lặp lại nhiều nhất:</strong><br/>${escapeHtml(local.summaryResult.topBadHabit)}</div>
                <div><strong style="color:#fde047;">📌 3 Nguyên tắc cần sửa trong phiên chơi tới:</strong></div>
                ${(local.summaryResult.principles || [])
                  .map(
                    (p, i) => `
                  <div style="background:var(--bg-root);padding:7px 9px;border-radius:7px;">
                    <span style="font-size:13px;"><strong>#${i + 1}:</strong> ${escapeHtml(p)}</span>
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
            ${(() => {
              const filteredMatches = matches.filter((m) => {
                const r = Number(m.rank);
                if (local.historyFilter === 'top4' && r > 4) return false;
                if (local.historyFilter === 'bot4' && r < 5) return false;
                if (local.historyFilter === 'riot' && !m.riotData) return false;
                if (local.historyModeFilter !== 'ALL' && m.mode !== local.historyModeFilter) return false;
                return true;
              });
              return `
            <div class="card-title" style="flex-wrap:wrap;gap:8px;">
              <span>🗂️ Lịch sử trận (${filteredMatches.length}/${totalGames} • Bot 4: ${bot4Matches.length})</span>
              <select id="cnHistoryModeFilter" style="width:auto;padding:4px 8px;font-size:12px;">
                ${['ALL', 'Rank', 'Scrim', 'Giải', 'Cặp Đôi', 'Thường']
                  .map(
                    (md) =>
                      `<option value="${md}" ${local.historyModeFilter === md ? 'selected' : ''}>${md === 'ALL' ? 'Mọi chế độ' : md}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="pill-row" style="margin-bottom:4px;">
              ${[
                { id: 'all', label: `Tất cả (${totalGames})` },
                { id: 'top4', label: `Top 4 (${top4Count})` },
                { id: 'bot4', label: `Bot 4 (${bot4Matches.length})` },
                { id: 'riot', label: '🎮 Có Riot' },
              ]
                .map(
                  (f) =>
                    `<button type="button" class="pill-btn ${local.historyFilter === f.id ? 'active' : ''}" data-cn-hist-filter="${f.id}">${f.label}</button>`
                )
                .join('')}
            </div>
            <div class="stack-sm" style="max-height:520px; overflow-y:auto;">
              ${
                filteredMatches.length
                  ? filteredMatches
                      .map((m) => {
                        const r = Number(m.rank);
                        const color = r <= 4 ? '#6ee7b7' : r === 5 ? '#fcd34d' : '#fda4af';
                        const mr = m.matchReview;
                        const autoDiags = analyzeRiotDiagnostics(m);
                        return `
                        <div class="card" style="background:var(--bg-elevated); padding:10px;">
                          <div class="flex-between">
                            <div class="flex-row">
                              <strong style="font-size:16px;color:${color};">#${r}</strong>
                              <strong>${escapeHtml(m.compName || 'Không rõ bài')}</strong>
                              <span class="badge-sample">${escapeHtml(m.mode)}</span>
                              ${m.riotData ? `<span class="riot-badge">🎮 Riot</span>` : ''}
                              ${autoDiags
                                .map(
                                  (d) =>
                                    `<span class="riot-warn-pill" style="${d.level === 'warn' ? 'background:rgba(245,158,11,0.16);border-color:rgba(245,158,11,0.45);color:#fde047;' : ''}">${escapeHtml(d.label)}</span>`
                                )
                                .join('')}
                            </div>
                            <div class="flex-row">
                              <button class="btn-sm" data-cn-edit-match="${escapeHtml(m.id)}" title="Nạp vào khung phân tích bên trái">✏️ Phân tích</button>
                              <button class="btn-sm" data-cn-view="${escapeHtml(m.id)}">Xem</button>
                              <button class="btn-sm btn-danger" data-cn-del-match="${escapeHtml(m.id)}">Xóa</button>
                            </div>
                          </div>
                          ${m.riotData ? `<div class="muted" style="font-size:11.5px;margin-top:4px;">Cấp ${m.riotData.level}${m.riotData.lastRoundLabel ? ` • Dừng ở vòng ${escapeHtml(m.riotData.lastRoundLabel)}` : ''} • Vàng dư: ${m.riotData.goldLeft}v</div>` : ''}
                          ${m.riotData ? renderRiotBoardHtml(m.riotData, 9, false) : ''}
                          ${
                            mr
                              ? `<div class="flex-row" style="margin-top:6px;">
                                  <span class="review-grade-pill grade-${mr.overall?.grade || 'B'}">Hạng ${mr.overall?.grade || 'B'}</span>
                                  <span class="badge-sample">Roll: ${escapeHtml(mr.tempo?.actualStage || '?')}</span>
                                  ${mr.items?.scorePct !== null && mr.items?.scorePct !== undefined ? `<span class="badge-sample" style="color:#6ee7b7;">Đồ ${mr.items.scorePct}%</span>` : ''}
                                </div>`
                              : ''
                          }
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
                  : `<div class="muted" style="padding:20px;text-align:center;">Không có trận đấu nào khớp bộ lọc hiện tại.</div>`
              }
            </div>
              `;
            })()}
          </div>
        </div>
      </div>
    `;

    // Bind Riot ID sync banner
    const riotCountEl = document.getElementById('cnRiotCount');
    if (riotCountEl) {
      riotCountEl.addEventListener('change', (e) => {
        local.riotSyncCount = Number(e.target.value) || 10;
      });
    }

    const triggerRiotSync = async (overridePayload = {}) => {
      local.riotSyncLoading = true;
      render();
      try {
        const res = await apiJson('/api/riot/sync', {
          method: 'POST',
          body: JSON.stringify({
            count: local.riotSyncCount || 10,
            ...overridePayload,
          }),
        });
        window.TFT_HUB.state.matches = res.matches;
        if (res.settings) window.TFT_HUB.state.settings = res.settings;
        local.riotDraftKey = '';
        renderTuHuyetBar();
        if (res.importedCount > 0) {
          showToast(`Đã đồng bộ thêm ${res.importedCount} trận mới từ Riot (${res.skippedCount} trận đã có sẵn)!`, 'good');
        } else {
          showToast(`Lịch sử đã cập nhật mới nhất (không có trận mới trong ${res.totalFetched} trận gần nhất).`, 'info');
        }
        if (res.cooldownTriggered) {
          triggerCooldownModal();
        }
      } catch (err) {
        showToast(err.message || 'Không thể đồng bộ lịch sử Riot.', 'danger');
      } finally {
        local.riotSyncLoading = false;
        render();
      }
    };

    const riotSyncBtn = document.getElementById('cnRiotSyncBtn');
    if (riotSyncBtn) {
      riotSyncBtn.addEventListener('click', () => triggerRiotSync());
    }

    const riotEditBtn = document.getElementById('cnRiotEditBtn');
    if (riotEditBtn) {
      riotEditBtn.addEventListener('click', () => {
        if (window.TFT_HUB.helpers.openSettingsModal) {
          window.TFT_HUB.helpers.openSettingsModal();
        }
      });
    }

    const draftIdEl = document.getElementById('cnRiotDraftId');
    if (draftIdEl) {
      draftIdEl.addEventListener('input', (e) => {
        local.riotDraftId = e.target.value;
      });
    }
    const draftRegEl = document.getElementById('cnRiotDraftRegion');
    if (draftRegEl) {
      draftRegEl.addEventListener('change', (e) => {
        local.riotDraftRegion = e.target.value;
      });
    }
    const draftKeyEl = document.getElementById('cnRiotDraftKey');
    if (draftKeyEl) {
      draftKeyEl.addEventListener('input', (e) => {
        local.riotDraftKey = e.target.value;
      });
    }

    const riotQuickSyncBtn = document.getElementById('cnRiotQuickSyncBtn');
    if (riotQuickSyncBtn) {
      riotQuickSyncBtn.addEventListener('click', () => {
        const riotId = (document.getElementById('cnRiotDraftId')?.value || settings?.riotId || '').trim();
        const riotRegion = document.getElementById('cnRiotDraftRegion')?.value || settings?.riotRegion || 'VN2';
        const riotApiKey = (document.getElementById('cnRiotDraftKey')?.value || '').trim();
        if (!riotId) {
          showToast('Vui lòng nhập Riot ID đúng dạng Tên#Tag (ví dụ: TenCuaBan#VN2).', 'danger');
          return;
        }
        if (!riotApiKey && !settings?.hasRiotKey) {
          showToast('Vui lòng dán mã kết nối Riot (RGAPI-...) vào ô bên cạnh.', 'danger');
          return;
        }
        triggerRiotSync({
          riotId,
          riotRegion,
          ...(riotApiKey ? { riotApiKey } : {}),
        });
      });
    }

    const cancelEditBtn = document.getElementById('cnCancelEdit');
    if (cancelEditBtn) {
      cancelEditBtn.addEventListener('click', () => {
        resetFormToNew();
        render();
      });
    }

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

    const compInput = document.getElementById('cnCompName');
    const syncCompMatch = (restoreFocus) => {
      const { normalizeVi } = window.TFT_HUB.helpers;
      const nq = normalizeVi(local.compName);
      if (nq && comps.some((c) => normalizeVi(c.name) === nq)) {
        const pos = compInput.selectionStart;
        render();
        if (restoreFocus) {
          const next = document.getElementById('cnCompName');
          if (next) {
            next.focus();
            if (typeof pos === 'number') next.setSelectionRange(pos, pos);
          }
        }
      }
    };
    compInput.addEventListener('input', (e) => {
      local.compName = e.target.value;
      syncCompMatch(true);
    });

    root.querySelectorAll('[data-cn-aug]').forEach((b) =>
      b.addEventListener('click', () => openAugmentPicker(Number(b.dataset.cnAug)))
    );

    // Bind Match Review controls
    document.getElementById('cnToggleReview').addEventListener('click', () => {
      local.reviewOpen = !local.reviewOpen;
      render();
    });

    root.querySelectorAll('[data-rv-set]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = b.dataset.rvSet.indexOf(':');
        const field = b.dataset.rvSet.slice(0, idx);
        const val = b.dataset.rvSet.slice(idx + 1);
        local.review[field] = val;
        render();
      })
    );

    const pickCarryBtn = document.getElementById('rvPickCarry');
    if (pickCarryBtn) pickCarryBtn.addEventListener('click', () => openReviewItemPicker('carryItems'));
    const pickTankBtn = document.getElementById('rvPickTank');
    if (pickTankBtn) pickTankBtn.addEventListener('click', () => openReviewItemPicker('tankItems'));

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
      document.getElementById('cnEditProtocols')?.addEventListener('click', openEditProtocolsModal);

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
          const currentReview = evaluateMatchReview(local, comps, gameMaps);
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
              matchReview: currentReview,
              riotData: local.editingRiotData || null,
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
        const currentReview = evaluateMatchReview(local, comps, gameMaps);
        const payload = {
          rank: local.rank,
          compName: local.compName,
          augments: local.augments,
          mode: local.mode,
          errorTagIds: isBot4 ? Array.from(local.errorTagIds) : [],
          description: isBot4 ? local.description : '',
          screenshots: isBot4 ? local.screenshots : [],
          aiAnalysis: isBot4 ? local.aiResult : null,
          matchReview: currentReview,
          ...(local.editingRiotData ? { riotData: local.editingRiotData } : {}),
          ...(local.editingCreatedAt ? { createdAt: local.editingCreatedAt } : {}),
        };

        if (local.editingMatchId) {
          const updated = await apiJson(`/api/matches/${encodeURIComponent(local.editingMatchId)}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          });
          const idx = window.TFT_HUB.state.matches.findIndex((x) => x.id === local.editingMatchId);
          if (idx !== -1) {
            window.TFT_HUB.state.matches[idx] = updated;
          }
          resetFormToNew();
          renderTuHuyetBar();
          render();
          showToast('Đã cập nhật phân tích cho trận đấu!', 'good');
        } else {
          const res = await apiJson('/api/matches', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          window.TFT_HUB.state.matches = res.matches;
          resetFormToNew();
          renderTuHuyetBar();
          render();
          showToast('Đã lưu trận đấu kèm phân tích!', 'good');
          if (res.cooldownTriggered) {
            triggerCooldownModal();
          }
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

    root.querySelectorAll('[data-cn-hist-filter]').forEach((b) =>
      b.addEventListener('click', () => {
        local.historyFilter = b.dataset.cnHistFilter || 'all';
        render();
      })
    );

    const histModeEl = document.getElementById('cnHistoryModeFilter');
    if (histModeEl) {
      histModeEl.addEventListener('change', (e) => {
        local.historyModeFilter = e.target.value || 'ALL';
        render();
      });
    }

    root.querySelectorAll('[data-cn-edit-match]').forEach((b) =>
      b.addEventListener('click', () => {
        const m = window.TFT_HUB.state.matches.find((x) => x.id === b.dataset.cnEditMatch);
        if (m) {
          loadMatchIntoEditor(m);
          render();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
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
        const delId = b.dataset.cnDelMatch;
        try {
          const res = await apiJson(`/api/matches/${encodeURIComponent(delId)}`, {
            method: 'DELETE',
          });
          window.TFT_HUB.state.matches = res.matches;
          if (local.editingMatchId === delId) {
            resetFormToNew();
          }
          renderTuHuyetBar();
          render();
          showToast('Đã xóa trận khỏi lịch sử.', 'good');
        } catch (err) {
          showToast(err.message || 'Không thể xóa trận đấu.', 'danger');
        }
      })
    );
  }

  window.TFT_HUB.tabs.chongngu = { render };
})();
