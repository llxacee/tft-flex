window.TFT_HUB = {
  state: {
    activeTab: 'chotbai',
    gameData: null,
    itemStats: null,
    unitStats: null,
    unitDetails: {},
    patchReport: null,
    liveState: null,
    comps: [],
    tiers: { champions: {}, items: {}, augments: {}, emblems: {}, artifacts: {} },
    matches: [],
    mistakes: { errorTags: [], pinnedRules: [] },
    settings: {
      samplesDismissed: false,
      hasGeminiKey: false,
      geminiKeyCount: 0,
      activeGeminiKeyIndex: 0,
      maskedGeminiKey: '',
      maskedGeminiKeys: [],
      hasRiotKey: false,
      maskedRiotKey: '',
      riotId: '',
      riotRegion: 'VN2',
      riotProfile: null,
    },
    focusedCompId: null,
  },
  tabs: {},
  cooldownInterval: null,
};

function normalizeVi(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function makeSvgPlaceholder(label = '?') {
  const ch = String(label || '?').trim().slice(0, 2).toUpperCase() || '?';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="10" fill="#1e293b"/><text x="32" y="39" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="700" fill="#94a3b8">${ch.replace(/[<>&"']/g, '')}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function iconUrl(iconPath, label = '?') {
  const clean = String(iconPath || '').trim();
  if (window.TFT_WEB_ADAPTER?.isWebMode) {
    if (/^https?:\/\//i.test(clean)) return clean;
    if (!clean) return makeSvgPlaceholder(label);
    return `https://raw.communitydragon.org/latest/game/${clean.replace(/^\/+/, '').toLowerCase().replace(/\.tex$|\.dds$/i, '.png')}`;
  }
  return `/api/icon?path=${encodeURIComponent(clean)}&label=${encodeURIComponent(label || '?')}`;
}

function costClass(cost) {
  const n = Number(cost) || 1;
  if (n >= 7) return 'cost-7';
  const c = Math.min(5, Math.max(1, n));
  return `cost-${c}`;
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const prefix = type === 'good' ? '✓ ' : type === 'danger' ? '⚠ ' : '✦ ';
  el.textContent = prefix + message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3200);
}

function tipAttrs(type, id) {
  if (!type || !id) return '';
  return `data-tip-type="${escapeHtml(type)}" data-tip-id="${escapeHtml(id)}"`;
}

function flashButtonSuccess(btn, doneText = '✓ Đã copy!', durationMs = 1800) {
  if (!btn || !btn.isConnected) return;
  if (!btn.dataset.origLabel) {
    btn.dataset.origLabel = btn.textContent;
  }
  const orig = btn.dataset.origLabel;
  if (btn._flashTimer) clearTimeout(btn._flashTimer);
  btn.classList.add('btn-copied');
  btn.textContent = doneText;
  btn._flashTimer = setTimeout(() => {
    if (btn.isConnected) {
      btn.classList.remove('btn-copied');
      btn.textContent = orig;
    }
    delete btn.dataset.origLabel;
    btn._flashTimer = null;
  }, durationMs);
}

async function copyText(text, successMsg = 'Đã sao chép vào bộ nhớ tạm!', triggerBtn = null) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg, 'good');
    if (triggerBtn) flashButtonSuccess(triggerBtn, '✓ Đã copy!');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(successMsg, 'good');
    if (triggerBtn) flashButtonSuccess(triggerBtn, '✓ Đã copy!');
  }
}

async function networkApiJson(url, options = {}) {
  const { timeoutMs, ...fetchOptions } = options || {};
  const controller = Number(timeoutMs) > 0 && typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer = null;
  if (controller) {
    timer = setTimeout(() => controller.abort(), Number(timeoutMs));
  }
  let res;
  try {
    res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(fetchOptions.headers || {}) },
      ...fetchOptions,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('Máy chủ phản hồi quá chậm.');
    }
    throw new Error(
      'Không kết nối được với ứng dụng nền (có thể ứng dụng vừa tắt tạm hoặc mất mạng). Hãy thử đóng bảng này và bấm lại, hoặc mở lại biểu tượng TFT RACE nhé!'
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
  const contentType = String(res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new Error('Không tìm thấy máy chủ dữ liệu (nhận nhầm trang HTML).');
  }
  const rawText = await res.text().catch(() => '');
  let data = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new Error('Dữ liệu máy chủ trả về không đúng định dạng.');
    }
  }
  if (!res.ok) {
    throw new Error(data.error || data.message || `Lỗi máy chủ (${res.status})`);
  }
  return data;
}

async function apiJson(url, options = {}) {
  if (window.TFT_WEB_ADAPTER?.isWebMode) {
    return window.TFT_WEB_ADAPTER.handleApiJson(url, options, networkApiJson);
  }
  return networkApiJson(url, options);
}

function openModal(html) {
  const backdrop = document.getElementById('appModal');
  const box = document.getElementById('appModalBox');
  box.innerHTML = html;
  backdrop.classList.remove('hidden');
  return box;
}

function closeModal() {
  document.getElementById('appModal').classList.add('hidden');
  document.getElementById('appModalBox').innerHTML = '';
}

function getGameMaps() {
  const gd = window.TFT_HUB.state.gameData || {};
  const champMap = new Map((gd.champions || []).map((c) => [c.apiName, c]));
  const compMap = new Map((gd.components || []).map((c) => [c.apiName, c]));
  const completedMap = new Map((gd.completedItems || []).map((i) => [i.apiName, i]));
  const emblemMap = new Map((gd.emblems || []).map((i) => [i.apiName, i]));
  const artifactMap = new Map((gd.artifacts || []).map((i) => [i.apiName, i]));
  const radiantMap = new Map((gd.radiantItems || []).map((i) => [i.apiName, i]));
  const augMap = new Map((gd.augments || []).map((a) => [a.apiName, a]));
  const augByName = new Map((gd.augments || []).map((a) => [a.name, a]));
  const traitByName = new Map((gd.traits || []).map((t) => [t.name, t]));
  const allItemsMap = new Map([...compMap, ...completedMap, ...emblemMap, ...artifactMap, ...radiantMap]);
  return { champMap, compMap, completedMap, emblemMap, artifactMap, radiantMap, augMap, augByName, traitByName, allItemsMap };
}

function encodeTeamPlannerCode(champApiNames) {
  const gd = window.TFT_HUB.state.gameData || {};
  const { champMap } = getGameMaps();
  const slots = [];
  const seen = new Set();
  for (const api of champApiNames || []) {
    if (seen.has(api)) continue;
    seen.add(api);
    const ch = champMap.get(api);
    const hex = String(ch?.plannerCode || '').trim().toLowerCase();
    if (/^[0-9a-f]{3}$/.test(hex)) {
      slots.push(hex);
      if (slots.length >= 10) break;
    }
  }
  if (!slots.length) return '';
  while (slots.length < 10) slots.push('000');
  return `02${slots.join('')}${gd.setMutator || 'TFTSet19'}`;
}

function decodeTeamPlannerCode(rawCode) {
  const clean = String(rawCode || '').replace(/\s+/g, '');
  if (!clean) {
    return { ok: false, error: 'Vui lòng dán Mã Team Planner vào ô trước.' };
  }
  const m = clean.match(/^02([0-9a-f]{3,60})(TFTSet\d+)$/i);
  if (!m) {
    return {
      ok: false,
      error: 'Mã Team Planner chưa đúng định dạng Riot (phải bắt đầu bằng 02 và kết thúc bằng TFTSet19).',
    };
  }
  const bodyHex = m[1].toLowerCase();
  const codeSet = m[2];
  const gd = window.TFT_HUB.state.gameData || {};
  const currentSet = gd.setMutator || 'TFTSet19';
  if (codeSet.toLowerCase() !== currentSet.toLowerCase()) {
    return {
      ok: false,
      error: `Mã này thuộc mùa khác (${codeSet}), không dùng được cho ${gd.setName || currentSet}.`,
    };
  }
  if (bodyHex.length % 3 !== 0) {
    return { ok: false, error: 'Độ dài Mã Team Planner bị thiếu hoặc sai ký tự.' };
  }

  const byCode = new Map();
  for (const ch of gd.champions || []) {
    const code = String(ch.plannerCode || '').trim().toLowerCase();
    if (/^[0-9a-f]{3}$/.test(code) && !byCode.has(code)) {
      byCode.set(code, ch);
    }
  }

  const champions = [];
  const seenApi = new Set();
  let unknownCount = 0;
  for (let i = 0; i < bodyHex.length; i += 3) {
    const chunk = bodyHex.slice(i, i + 3);
    if (chunk === '000') continue;
    const ch = byCode.get(chunk);
    if (ch) {
      if (!seenApi.has(ch.apiName)) {
        seenApi.add(ch.apiName);
        champions.push(ch);
      }
    } else {
      unknownCount += 1;
    }
  }

  if (!champions.length) {
    return {
      ok: false,
      error: 'Không nhận diện được tướng nào từ mã này (có thể mã rỗng hoặc của mùa cũ).',
    };
  }

  return { ok: true, champions, setMutator: codeSet, unknownCount };
}

function buildSmartBoardFromChampions(champions) {
  const fCols = [2, 4, 1, 5, 3, 0, 6];
  const bCols = [0, 6, 3, 1, 5, 2, 4];
  const frontline = [];
  const backline = [];
  for (const c of champions || []) {
    const range = Number(c?.stats?.range) || 1;
    if (range <= 2 || /Tank/i.test(c?.role || '')) {
      frontline.push(c);
    } else {
      backline.push(c);
    }
  }
  const topCarry =
    [...(champions || [])].sort((a, b) => (Number(b.cost) || 1) - (Number(a.cost) || 1))[0]?.apiName || '';

  const board = [];
  frontline.forEach((u, i) => {
    board.push({
      row: i < 7 ? (i < 4 ? 0 : 1) : 1,
      col: fCols[i % fCols.length],
      championApiName: u.apiName,
      items: [],
      isCarry: u.apiName === topCarry,
    });
  });
  backline.forEach((u, i) => {
    board.push({
      row: i < 4 ? 3 : 2,
      col: bCols[i % bCols.length],
      championApiName: u.apiName,
      items: [],
      isCarry: u.apiName === topCarry,
    });
  });
  return board;
}

function trimBrief(text, maxLen = 250) {
  const s = String(text || '').trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen).replace(/\s+\S*$/, '')}...`;
}

function buildTooltipHtml(type, id) {
  const { champMap, augMap, augByName, traitByName, allItemsMap } = getGameMaps();
  const tierNames = { bronze: 'Đồng', silver: 'Bạc', gold: 'Vàng', prismatic: 'Kim Cương', unique: 'Độc nhất' };

  if (type === 'champion') {
    const c = champMap.get(id);
    if (!c) return '';
    const traitPills = (c.traits || []).map((t) => `<span class="tft-tip-pill">${escapeHtml(t)}</span>`).join('');
    const rolePill = c.roleLabel ? `<span class="tft-tip-pill" style="color:#a5f3fc;">${escapeHtml(c.roleLabel)}</span>` : '';
    const st = c.stats || {};
    const statItems = [];
    if (st.hp) statItems.push(`❤️ ${st.hp} Máu`);
    if (st.mana) statItems.push(`💧 ${st.initialMana ?? 0}/${st.mana} NL`);
    if (st.range) statItems.push(`🎯 Tầm ${st.range}`);
    if (st.attackSpeed) statItems.push(`⚡ ${st.attackSpeed}`);
    const statsHtml = statItems.length
      ? `<div class="tft-tip-stats">${statItems.map((s) => `<span class="tft-tip-stat-pill">${escapeHtml(s)}</span>`).join('')}</div>`
      : '';
    const abilityHtml = c.ability?.name || c.ability?.desc
      ? `<div class="tft-tip-ability">
          <div style="font-weight:800;color:#f7d774;margin-bottom:2px;">✨ ${escapeHtml(c.ability.name || 'Kỹ năng')}</div>
          <div>${escapeHtml(trimBrief(c.ability.desc, 260))}</div>
        </div>`
      : '';
    return `
      <div class="tft-tip-head">
        <img class="tft-tip-icon ${costClass(c.cost)}" src="${iconUrl(c.iconPath, c.name)}" />
        <div>
          <div class="tft-tip-title">${escapeHtml(c.name)}</div>
          <div class="tft-tip-sub">
            <span class="tft-tip-pill" style="color:#fde047;">${c.cost} Vàng</span>
            ${rolePill}
            ${traitPills}
          </div>
        </div>
      </div>
      ${statsHtml}
      ${abilityHtml}
    `;
  }

  if (type === 'item') {
    const it = allItemsMap.get(id);
    if (!it) return '';
    const statsHtml = Array.isArray(it.statsText) && it.statsText.length
      ? `<div class="tft-tip-stats">${it.statsText.map((s) => `<span class="tft-tip-stat-pill">${escapeHtml(s)}</span>`).join('')}</div>`
      : '';
    const emblemPill = it.traitName
      ? `<div class="tft-tip-sub"><span class="tft-tip-pill" style="color:#fde047;">Kích tộc/hệ: ${escapeHtml(it.traitName)}</span></div>`
      : '';
    let recipeHtml = '';
    if (Array.isArray(it.composition) && it.composition.length === 2) {
      const comps = it.composition.map((cid) => allItemsMap.get(cid)).filter(Boolean);
      if (comps.length === 2) {
        recipeHtml = `
          <div class="tft-tip-recipe">
            <span>Ghép từ:</span>
            <img src="${iconUrl(comps[0].iconPath, comps[0].name)}" />
            <span>+</span>
            <img src="${iconUrl(comps[1].iconPath, comps[1].name)}" />
            <span>(${escapeHtml(comps[0].name)} + ${escapeHtml(comps[1].name)})</span>
          </div>
        `;
      }
    }
    return `
      <div class="tft-tip-head">
        <img class="tft-tip-icon" src="${iconUrl(it.iconPath, it.name)}" />
        <div>
          <div class="tft-tip-title">${escapeHtml(it.name)}</div>
          ${emblemPill}
        </div>
      </div>
      ${statsHtml}
      ${it.desc ? `<div class="tft-tip-desc">${escapeHtml(trimBrief(it.desc, 260))}</div>` : ''}
      ${recipeHtml}
    `;
  }

  if (type === 'augment') {
    const aug = augMap.get(id) || augByName.get(id);
    if (!aug) return '';
    const rarityPill = aug.rarityVi
      ? `<span class="tft-tip-pill" style="color:#fde047;">Lõi ${escapeHtml(aug.rarityVi)}</span>`
      : `<span class="tft-tip-pill">Lõi nâng cấp</span>`;
    return `
      <div class="tft-tip-head">
        <img class="tft-tip-icon" src="${iconUrl(aug.iconPath, aug.name)}" />
        <div>
          <div class="tft-tip-title">${escapeHtml(aug.name)}</div>
          <div class="tft-tip-sub">${rarityPill}</div>
        </div>
      </div>
      ${aug.desc ? `<div class="tft-tip-desc">${escapeHtml(trimBrief(aug.desc, 260))}</div>` : ''}
    `;
  }

  if (type === 'trait') {
    const tr = traitByName.get(id);
    if (!tr) return '';
    const bpText = (tr.effects || [])
      .map((e) => `${e.minUnits} (${tierNames[e.tier] || ''})`)
      .join(' • ');
    const cleanTraitDesc = String(tr.desc || '')
      .replace(/%i:[^%]+%/g, '')
      .replace(/\(\?\)/g, '•')
      .replace(/\s+/g, ' ')
      .trim();
    const bpLinesHtml = Array.isArray(tr.breakpointLines) && tr.breakpointLines.length
      ? `<div class="tft-tip-breakpoints">${tr.breakpointLines
          .slice(0, 5)
          .map((line) => `<div style="color:#e2e8f0;">${escapeHtml(line)}</div>`)
          .join('')}</div>`
      : '';
    return `
      <div class="tft-tip-head">
        <img class="tft-tip-icon" src="${iconUrl(tr.iconPath, tr.name)}" />
        <div>
          <div class="tft-tip-title">${escapeHtml(tr.name)}</div>
          ${bpText ? `<div class="tft-tip-sub"><span class="tft-tip-pill">${escapeHtml(bpText)}</span></div>` : ''}
        </div>
      </div>
      ${cleanTraitDesc ? `<div class="tft-tip-desc">${escapeHtml(trimBrief(cleanTraitDesc, 200))}</div>` : ''}
      ${bpLinesHtml}
    `;
  }

  return '';
}

function initHoverTooltip() {
  if (window.matchMedia && window.matchMedia('(hover: none)').matches) return;
  const tipEl = document.getElementById('tftTooltip');
  if (!tipEl) return;
  let activeKey = '';
  let activeTarget = null;

  const hideTip = () => {
    activeKey = '';
    activeTarget = null;
    tipEl.classList.add('hidden');
  };

  const positionTip = (x, y, targetEl) => {
    const pad = 12;
    const tipRect = tipEl.getBoundingClientRect();
    let left;
    let top;

    if (targetEl && targetEl.getBoundingClientRect) {
      const tr = targetEl.getBoundingClientRect();
      // Place cleanly beside the hovered tile so adjacent icons in grid/row remain clear
      left = tr.right + 12;
      if (left + tipRect.width + pad > window.innerWidth) {
        left = tr.left - tipRect.width - 12;
      }
      if (left < pad) {
        left = Math.max(pad, Math.min(window.innerWidth - tipRect.width - pad, x + 16));
      }
      top = tr.top;
      if (top + tipRect.height + pad > window.innerHeight) {
        top = Math.max(pad, window.innerHeight - tipRect.height - pad);
      }
      if (top < pad) top = pad;
    } else {
      left = x + 16;
      top = y + 16;
      if (left + tipRect.width + pad > window.innerWidth) {
        left = Math.max(pad, x - tipRect.width - 16);
      }
      if (top + tipRect.height + pad > window.innerHeight) {
        top = Math.max(pad, y - tipRect.height - 16);
      }
    }

    tipEl.style.left = `${Math.round(left)}px`;
    tipEl.style.top = `${Math.round(top)}px`;
  };

  document.addEventListener('mouseover', (e) => {
    const target = e.target.closest('[data-tip-type][data-tip-id]');
    if (!target) {
      if (activeKey) hideTip();
      return;
    }
    const key = `${target.dataset.tipType}:${target.dataset.tipId}`;
    activeTarget = target;
    if (key !== activeKey) {
      const html = buildTooltipHtml(target.dataset.tipType, target.dataset.tipId);
      if (!html) {
        hideTip();
        return;
      }
      activeKey = key;
      tipEl.innerHTML = html;
      tipEl.classList.remove('hidden');
    }
    positionTip(e.clientX, e.clientY, target);
  });

  document.addEventListener('mousemove', (e) => {
    if (!activeKey || tipEl.classList.contains('hidden')) return;
    if (!activeTarget || !activeTarget.isConnected) {
      hideTip();
      return;
    }
    positionTip(e.clientX, e.clientY, activeTarget);
  });

  document.addEventListener('mouseout', (e) => {
    if (!activeKey) return;
    const related = e.relatedTarget?.closest?.('[data-tip-type][data-tip-id]');
    if (!related) hideTip();
  });

  window.addEventListener('scroll', hideTip, true);
  document.addEventListener('mousedown', hideTip);
  document.addEventListener('dragstart', hideTip);
}

function renderHeaderPatch() {
  const gd = window.TFT_HUB.state.gameData;
  const pill = document.getElementById('patchText');
  if (gd && gd.synced) {
    pill.textContent = `${gd.setName || 'TFT'} • Bản ${gd.patch || 'Mới nhất'}`;
  } else {
    pill.textContent = 'Chưa đồng bộ dữ liệu game';
  }
}

function renderTuHuyetBar() {
  const errBar = document.getElementById('topErrorsBar');
  const rulesBar = document.getElementById('pinnedRulesBar');
  if (!errBar && !rulesBar) return;

  const { matches, mistakes } = window.TFT_HUB.state;
  const tagMap = new Map((mistakes.errorTags || []).map((t) => [t.id, t]));
  const counts = new Map();

  for (const m of matches.slice(0, 30)) {
    if (Number(m.rank) >= 6) {
      for (const id of m.errorTagIds || []) {
        counts.set(id, (counts.get(id) || 0) + 1);
      }
    }
  }

  const top3 = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  if (errBar) {
    if (top3.length === 0) {
      errBar.innerHTML = `<span class="tuhuyet-title">🔥 Top 3 lỗi hay gặp:</span><span class="muted">Chưa ghi nhận lỗi Bot 4 nào</span>`;
    } else {
      const pills = top3
        .map(([id, cnt]) => {
          const tag = tagMap.get(id);
          const label = tag ? tag.label : id;
          return `<span class="error-pill">${escapeHtml(label)} <span class="error-pill-count">${cnt}x</span></span>`;
        })
        .join('');
      errBar.innerHTML = `<span class="tuhuyet-title">🔥 Top 3 lỗi hay gặp:</span>${pills}`;
    }
  }

  if (rulesBar) {
    const rules = mistakes.pinnedRules || [];
    if (rules.length === 0) {
      rulesBar.innerHTML = `<span class="muted">Chưa có ghi chú nào</span>`;
    } else {
      rulesBar.innerHTML = rules
        .map(
          (rule, idx) =>
            `<span class="rule-chip">${escapeHtml(rule)}<button type="button" data-unpin-idx="${idx}" title="Gỡ ghi chú">×</button></span>`
        )
        .join('');
    }
  }
}

async function pinRule(text) {
  const clean = String(text || '').trim();
  if (!clean) return;
  const mistakes = window.TFT_HUB.state.mistakes;
  if (mistakes.pinnedRules.includes(clean)) {
    showToast('Câu nhắc này đã được ghim sẵn.', 'info');
    return;
  }
  const next = { ...mistakes, pinnedRules: [clean, ...mistakes.pinnedRules] };
  try {
    const saved = await apiJson('/api/mistakes', { method: 'PUT', body: JSON.stringify(next) });
    window.TFT_HUB.state.mistakes = saved;
    renderTuHuyetBar();
    showToast('Đã ghim lên thanh cảnh báo đầu màn hình!', 'good');
  } catch (err) {
    showToast(err.message || 'Không thể ghim câu nhắc.', 'danger');
  }
}

async function unpinRule(idx) {
  const mistakes = window.TFT_HUB.state.mistakes;
  const nextRules = mistakes.pinnedRules.filter((_, i) => i !== idx);
  try {
    const saved = await apiJson('/api/mistakes', {
      method: 'PUT',
      body: JSON.stringify({ ...mistakes, pinnedRules: nextRules }),
    });
    window.TFT_HUB.state.mistakes = saved;
    renderTuHuyetBar();
  } catch (err) {
    showToast(err.message || 'Không thể gỡ câu nhắc.', 'danger');
  }
}

const NAV_TAB_GROUPS = {
  trongtran: ['chotbai', 'loi', 'roll', 'giaitoche'],
  giaoan: ['meta', 'tier', 'thachdau', 'phienban'],
  tracuu: ['tuong', 'thongke'],
  mobang: ['chongngu'],
};

const NAV_TAB_TO_GROUP = {};
Object.entries(NAV_TAB_GROUPS).forEach(([group, tabs]) => {
  tabs.forEach((tab) => {
    NAV_TAB_TO_GROUP[tab] = group;
  });
});

const navLastTabByGroup = {
  trongtran: 'chotbai',
  giaoan: 'meta',
  tracuu: 'tuong',
  mobang: 'chongngu',
};

function syncNavGroupUi(tabName) {
  const group = NAV_TAB_TO_GROUP[tabName] || 'trongtran';
  navLastTabByGroup[group] = tabName;

  document.querySelectorAll('#mainNavGroups .nav-group-btn').forEach((btn) => {
    const isActive = btn.dataset.group === group;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  document.querySelectorAll('#mainNavTabs .nav-tab').forEach((btn) => {
    const btnGroup = btn.dataset.group || NAV_TAB_TO_GROUP[btn.dataset.tab] || 'trongtran';
    btn.classList.toggle('nav-tab-hidden', btnGroup !== group);
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
}

const dirtyTabs = new Set();
const renderedTabs = new Set();

function markAllTabsDirty() {
  Object.keys(window.TFT_HUB.tabs || {}).forEach((k) => dirtyTabs.add(k));
}

function switchTab(tabName) {
  window.TFT_HUB.state.activeTab = tabName;
  syncNavGroupUi(tabName);
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
  });
  if (window.TFT_HUB.tabs[tabName]?.render && (!renderedTabs.has(tabName) || dirtyTabs.has(tabName))) {
    dirtyTabs.delete(tabName);
    renderedTabs.add(tabName);
    window.TFT_HUB.tabs[tabName].render();
  }
}

function renderAllTabs() {
  renderHeaderPatch();
  renderTuHuyetBar();
  markAllTabsDirty();
  const active = window.TFT_HUB.state.activeTab;
  if (window.TFT_HUB.tabs[active]?.render) {
    dirtyTabs.delete(active);
    renderedTabs.add(active);
    window.TFT_HUB.tabs[active].render();
  }
}

function triggerCooldownModal() {
  showToast('Bạn vừa có 2 trận Top 7–8 liên tiếp — nghỉ vài phút lấy lại bình tĩnh trước khi tìm trận mới nhé!', 'danger');
}

function updateSettingsUi() {
  const s = window.TFT_HUB.state.settings;
  const statusEl = document.getElementById('geminiKeyStatus');
  const clearBtn = document.getElementById('btnClearGeminiKeys');
  const maskedList = Array.isArray(s.maskedGeminiKeys) && s.maskedGeminiKeys.length
    ? s.maskedGeminiKeys
    : s.maskedGeminiKey
      ? [s.maskedGeminiKey]
      : [];
  const activeIdx = Number.isInteger(s.activeGeminiKeyIndex) ? s.activeGeminiKeyIndex : 0;

  if (s.hasGeminiKey && maskedList.length) {
    const chipsHtml = maskedList
      .map((mk, i) => {
        const isActive = i === activeIdx;
        return `<span class="gemini-key-pill ${isActive ? 'active' : ''}">#${i + 1}: ${escapeHtml(mk)}${isActive ? ' · Đang dùng' : ''}</span>`;
      })
      .join('');
    statusEl.innerHTML = `
      <div style="color:#6ee7b7;font-weight:700;margin-bottom:5px;">✓ Đã lưu ${maskedList.length} mã bảo mật${maskedList.length > 1 ? ' (tự xoay vòng khi chạm giới hạn)' : ''}:</div>
      <div class="gemini-key-list">${chipsHtml}</div>
    `;
    if (clearBtn) clearBtn.classList.remove('hidden');
  } else if (window.TFT_WEB_ADAPTER?.isWebMode) {
    statusEl.innerHTML = `
      <div style="color:#6ee7b7;font-weight:700;">✓ Đang dùng nguồn AI chung của Web (miễn phí, không cần nhập mã).</div>
      <div class="muted" style="font-size:12px;margin-top:4px;">Tùy chọn phụ: Nếu muốn ưu tiên dùng hạn mức cá nhân, bạn có thể dán mã Gemini riêng vào ô bên dưới; để trống sẽ tự dùng nguồn chung.</div>
    `;
    if (clearBtn) clearBtn.classList.add('hidden');
  } else {
    statusEl.innerHTML = `<span style="color:#fca5a5;">Chưa có Gemini API Key. Hãy dán 1 hoặc nhiều mã (mỗi dòng 1 mã) vào ô bên dưới.</span>`;
    if (clearBtn) clearBtn.classList.add('hidden');
  }

  if (window.TFT_HUB.chat?.syncUi) {
    window.TFT_HUB.chat.syncUi();
  }

  const riotStatusEl = document.getElementById('riotKeyStatus');
  if (riotStatusEl) {
    const idInput = document.getElementById('riotIdInput');
    const regSelect = document.getElementById('riotRegionSelect');
    if (idInput) idInput.value = s.riotId || '';
    if (regSelect) regSelect.value = s.riotRegion || 'VN2';

    if (s.hasRiotKey && s.riotId) {
      const rankPart = s.riotProfile?.rankText ? ` • ${escapeHtml(s.riotProfile.rankText)}` : '';
      riotStatusEl.innerHTML = `<span style="color:#6ee7b7;font-weight:700;">✓ Đã gắn ${escapeHtml(s.riotId)} (${escapeHtml(s.riotRegion || 'VN2')})${rankPart} • Mã: ${escapeHtml(s.maskedRiotKey)}</span>`;
    } else if (s.riotId || s.hasRiotKey) {
      riotStatusEl.innerHTML = `<span style="color:#fde047;font-weight:700;">⚠ Đã lưu một phần (${s.riotId ? escapeHtml(s.riotId) : 'chưa có Riot ID'} • ${s.hasRiotKey ? 'đã có mã' : 'chưa có mã Riot'}). Hãy điền đủ cả 2 để đồng bộ.</span>`;
    } else {
      riotStatusEl.innerHTML = `<span style="color:#fca5a5;">Chưa gắn tài khoản Riot. Điền Riot ID và mã kết nối bên dưới để tự kéo lịch sử trận.</span>`;
    }
  }

  const autoCard = document.getElementById('autoLaunchCard');
  const appVersionCard = document.getElementById('appVersionCard');
  const webDesktopPromoCard = document.getElementById('webDesktopPromoCard');
  if (autoCard) {
    if (window.TFT_WEB_ADAPTER?.isWebMode) {
      autoCard.classList.add('hidden');
      if (appVersionCard) appVersionCard.classList.add('hidden');
      if (webDesktopPromoCard) webDesktopPromoCard.classList.remove('hidden');
    } else {
      autoCard.classList.remove('hidden');
      if (appVersionCard) appVersionCard.classList.remove('hidden');
      if (webDesktopPromoCard) webDesktopPromoCard.classList.add('hidden');
      const enEl = document.getElementById('autoLaunchEnabled');
      const trEl = document.getElementById('autoLaunchTrigger');
      const tgEl = document.getElementById('autoLaunchTarget');
      const stEl = document.getElementById('autoLaunchStatus');
      const enabled = Boolean(s.autoLaunchEnabled);
      const trigger = s.autoLaunchTrigger === 'match' ? 'match' : 'client';
      const target = s.autoLaunchTarget === 'app' ? 'app' : 'hud';
      if (enEl) enEl.checked = enabled;
      if (trEl) trEl.value = trigger;
      if (tgEl) tgEl.value = target;
      if (stEl) {
        if (enabled) {
          const targetTxt = target === 'app' ? 'cửa sổ chính TFT RACE' : 'Cửa Sổ Nổi Mini HUD (phím F8)';
          const triggerTxt = trigger === 'match' ? 'khi vào trận đấu TFT' : 'khi mở Liên Minh / ĐTCL';
          stEl.innerHTML = `<span style="color:#6ee7b7;font-weight:700;">✓ Đang bật — tự mở ${targetTxt} ${triggerTxt}.</span>`;
        } else {
          stEl.innerHTML = `<span style="color:#94a3b8;">Đang tắt — tích chọn bên dưới nếu muốn TFT RACE tự mở kèm game.</span>`;
        }
      }
    }
  }
}

function openSettingsModal() {
  updateSettingsUi();
  document.getElementById('geminiTestResult').textContent = '';
  document.getElementById('geminiKeyInput').value = '';
  const riotResultEl = document.getElementById('riotTestResult');
  if (riotResultEl) riotResultEl.textContent = '';
  const riotKeyEl = document.getElementById('riotKeyInput');
  if (riotKeyEl) riotKeyEl.value = '';
  if (window.TFT_WEB_ADAPTER?.isWebMode) {
    const desc = document.getElementById('backupCardDesc');
    const actions = document.getElementById('webBackupActions');
    if (desc) {
      desc.textContent =
        'Mọi giáo án, bảng Tier, lịch sử trận và khóa riêng của bạn được lưu tách biệt hoàn toàn trên trình duyệt của chính bạn — bạn bè mở cùng đường link sẽ không bị lẫn dữ liệu với nhau. Hãy tải file sao lưu nếu muốn chuyển sang máy hoặc trình duyệt khác.';
    }
    if (actions) actions.classList.remove('hidden');
  }
  document.getElementById('settingsModal').classList.remove('hidden');
}

let isSyncingData = false;
let latestAppUpdateInfo = null;

function formatBytesShort(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return 'dưới 2 MB';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function updateAppVersionUi(info) {
  if (!info || info.webMode) return;
  latestAppUpdateInfo = info;
  const headerBtn = document.getElementById('btnAppUpdateNow');
  const badge = document.getElementById('appVersionBadge');
  const statusEl = document.getElementById('appUpdateStatusText');
  const applySettingsBtn = document.getElementById('btnApplyAppUpdateSettings');

  if (badge && info.currentVersion) {
    badge.textContent = `v${info.currentVersion}`;
  }

  if (info.hasUpdate) {
    const label = `⬆️ Cập nhật ngay (v${info.latestVersion})`;
    if (headerBtn) {
      headerBtn.textContent = label;
      headerBtn.classList.remove('hidden');
    }
    if (applySettingsBtn) {
      applySettingsBtn.textContent = label;
      applySettingsBtn.classList.remove('hidden');
    }
    if (statusEl) {
      const sizeTxt = formatBytesShort(info.patchAsset?.size);
      statusEl.innerHTML = `<span style="color:#6ee7b7;font-weight:700;">✨ Đã có bản mới v${escapeHtml(info.latestVersion)}</span> (gói cập nhật siêu nhẹ ${escapeHtml(sizeTxt)}, giữ nguyên toàn bộ giáo án và lịch sử trận).`;
    }
  } else {
    if (headerBtn) headerBtn.classList.add('hidden');
    if (applySettingsBtn) applySettingsBtn.classList.add('hidden');
    if (statusEl && info.ok) {
      statusEl.innerHTML = `<span style="color:#6ee7b7;font-weight:600;">✓ Đang dùng phiên bản mới nhất (v${escapeHtml(info.currentVersion || '1.0.0')}).</span>`;
    }
  }
}

async function checkForAppUpdateUi({ force = false, silent = true } = {}) {
  if (window.TFT_WEB_ADAPTER?.isWebMode) return null;
  try {
    const info = await apiJson(`/api/app-update/check${force ? '?force=1' : ''}`, { timeoutMs: 12000 });
    updateAppVersionUi(info);
    if (info.hasUpdate) {
      showToast(`✨ Có bản TFT RACE mới v${info.latestVersion}! Bấm nút "Cập nhật ngay" trên thanh đầu trang.`, 'good');
    } else if (!silent) {
      if (info.ok) {
        showToast(`Ứng dụng TFT RACE đang ở bản mới nhất (v${info.currentVersion || '1.0.0'}).`, 'info');
      } else {
        showToast(info.error || 'Chưa kiểm tra được bản cập nhật ứng dụng.', 'danger');
      }
    }
    return info;
  } catch (err) {
    if (!silent) {
      showToast(err.message || 'Không kiểm tra được bản cập nhật ứng dụng.', 'danger');
    }
    return null;
  }
}

function openAppUpdateModal() {
  const info = latestAppUpdateInfo;
  if (!info || !info.hasUpdate) {
    checkForAppUpdateUi({ force: true, silent: false });
    return;
  }
  const sizeTxt = formatBytesShort(info.patchAsset?.size);
  const notesHtml = info.releaseNotes
    ? `<div class="card" style="background:rgba(15,23,42,0.7);max-height:180px;overflow:auto;white-space:pre-wrap;font-size:12.5px;line-height:1.5;">${escapeHtml(info.releaseNotes)}</div>`
    : '';
  const box = openModal(`
    <div class="stack-md">
      <div class="flex-between">
        <h3 style="margin:0;">⬆️ Cập nhật TFT RACE lên v${escapeHtml(info.latestVersion)}</h3>
        <button id="btnCloseAppUpdateModal" class="btn-sm">Đóng</button>
      </div>
      <div class="muted" style="font-size:13.5px;line-height:1.55;">
        Phiên bản hiện tại: <strong>v${escapeHtml(info.currentVersion)}</strong> → Bản mới: <strong style="color:#6ee7b7;">v${escapeHtml(info.latestVersion)}</strong><br/>
        Gói cập nhật siêu nhẹ: <strong>${escapeHtml(sizeTxt)}</strong> (không cần tải lại bộ chạy, giữ nguyên 100% giáo án, phân tích sau trận và lịch sử trận).
      </div>
      ${notesHtml}
      <div id="appUpdateProgress" class="muted hidden" style="font-weight:700;color:#67e8f9;"></div>
      <div class="flex-row" style="justify-content:flex-end;gap:8px;">
        <button id="btnCancelAppUpdate" type="button">Để sau</button>
        <button id="btnConfirmAppUpdate" type="button" class="btn-update-now">⬆️ Tải gói nhẹ &amp; Cập nhật ngay</button>
      </div>
    </div>
  `);

  const closeBtn = box.querySelector('#btnCloseAppUpdateModal');
  const cancelBtn = box.querySelector('#btnCancelAppUpdate');
  const confirmBtn = box.querySelector('#btnConfirmAppUpdate');
  const progressEl = box.querySelector('#appUpdateProgress');

  if (closeBtn) closeBtn.addEventListener('click', closeModal);
  if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
  if (confirmBtn) {
    confirmBtn.addEventListener('click', async () => {
      confirmBtn.disabled = true;
      if (cancelBtn) cancelBtn.disabled = true;
      if (closeBtn) closeBtn.disabled = true;
      if (progressEl) {
        progressEl.classList.remove('hidden');
        progressEl.textContent = '⏳ Đang tải gói cập nhật nhẹ và cài đặt... Ứng dụng sẽ tự khởi động lại sau vài giây.';
      }
      try {
        await apiJson('/api/app-update/apply', { method: 'POST', body: '{}' });
        if (progressEl) {
          progressEl.textContent = '🔄 Đang khởi động lại ứng dụng với phiên bản mới...';
        }
        // Wait for server restart then reload
        let tries = 0;
        const waitRestart = async () => {
          tries += 1;
          try {
            const res = await fetch('/api/health', { cache: 'no-store' });
            if (res.ok) {
              const h = await res.json();
              if (h?.ok && (tries >= 3 || h.version === info.latestVersion)) {
                window.location.reload();
                return;
              }
            }
          } catch {}
          if (tries < 40) {
            setTimeout(waitRestart, 600);
          } else {
            window.location.reload();
          }
        };
        setTimeout(waitRestart, 1500);
      } catch (err) {
        confirmBtn.disabled = false;
        if (cancelBtn) cancelBtn.disabled = false;
        if (closeBtn) closeBtn.disabled = false;
        if (progressEl) {
          progressEl.style.color = '#fda4af';
          progressEl.textContent = `⚠ ${err.message || 'Không thể cập nhật tự động.'}`;
        }
      }
    });
  }
}

async function syncGameDataWithUi(silent = false) {
  const btn = document.getElementById('btnSyncGame');
  isSyncingData = true;
  btn.disabled = true;
  btn.textContent = '⟳ Đang đồng bộ...';
  try {
    const [gd] = await Promise.all([
      apiJson('/api/game-data/sync', { method: 'POST' }),
      !window.TFT_WEB_ADAPTER?.isWebMode ? checkForAppUpdateUi({ force: true, silent: true }) : Promise.resolve(null),
    ]);
    const [comps, itemStats, unitStats, patchReport] = await Promise.all([
      apiJson('/api/comps'),
      apiJson('/api/item-stats').catch(() => null),
      apiJson('/api/unit-stats').catch(() => null),
      apiJson('/api/patch-analysis').catch(() => null),
    ]);
    window.TFT_HUB.state.gameData = gd;
    window.TFT_HUB.state.comps = comps;
    window.TFT_HUB.state.itemStats = itemStats;
    window.TFT_HUB.state.unitStats = unitStats;
    window.TFT_HUB.state.unitDetails = {};
    window.TFT_HUB.state.patchReport = patchReport;
    renderAllTabs();
    if (!silent) {
      showToast(`Đã cập nhật ${gd.setName} (Bản ${gd.patch}) thành công!`, 'good');
    }
  } catch (err) {
    showToast(err.message || 'Không thể đồng bộ dữ liệu game.', 'danger');
  } finally {
    isSyncingData = false;
    btn.disabled = false;
    btn.textContent = '⟳ Cập nhật phiên bản mới';
  }
}

async function runSilentAutoUpdate() {
  if (isSyncingData) return;
  try {
    const res = await apiJson('/api/auto-update/check');
    if (res?.updated) {
      const [gd, comps, itemStats, unitStats, patchReport] = await Promise.all([
        apiJson('/api/game-data'),
        apiJson('/api/comps'),
        apiJson('/api/item-stats').catch(() => null),
        apiJson('/api/unit-stats').catch(() => null),
        apiJson('/api/patch-analysis').catch(() => null),
      ]);
      window.TFT_HUB.state.gameData = gd;
      window.TFT_HUB.state.comps = comps;
      window.TFT_HUB.state.itemStats = itemStats;
      window.TFT_HUB.state.unitStats = unitStats;
      window.TFT_HUB.state.unitDetails = {};
      window.TFT_HUB.state.patchReport = patchReport;
      renderAllTabs();
      showToast(
        res.patchChanged && res.patch
          ? `✨ Đã tự động cập nhật sang ${res.setName || 'Mùa mới'} (Bản ${res.patch}) & Meta mới nhất!`
          : '✨ Đã tự động làm mới dữ liệu Meta & chỉ số mới nhất!',
        'good'
      );
    }
  } catch {
    // Offline or silent background check skipped cleanly
  }
}

async function initInGameFeature() {
  const isHudMode = new URLSearchParams(window.location.search).get('hud') === '1';
  const isWeb = Boolean(window.TFT_WEB_ADAPTER?.isWebMode);
  if (isHudMode) {
    document.title = 'TFT RACE — Mini HUD';
    document.body.classList.add('hud-mode');
    const bar = document.getElementById('hudControlBar');
    if (bar) {
      bar.classList.remove('hidden');
      if (isWeb) {
        bar.innerHTML = `<div class="flex-row" style="gap:6px;"><span class="riot-badge">🎮 Mini Mode Web</span><span class="muted" style="font-size:11.5px;">Thu gọn cửa sổ trình duyệt để đặt cạnh game (bản Windows có phím F8)</span></div>`;
      }
    }

    if (!isWeb) {
      const opRange = document.getElementById('hudOpacityRange');
      const opVal = document.getElementById('hudOpacityVal');
      const pinToggle = document.getElementById('hudPinToggle');

      try {
        const info = await apiJson('/api/ingame-info');
        if (info?.hudState) {
          if (opRange) opRange.value = String(info.hudState.opacity || 96);
          if (opVal) opVal.textContent = `${info.hudState.opacity || 96}%`;
          if (pinToggle) pinToggle.checked = info.hudState.pinned !== false;
        }
      } catch {}

      let opTimer = null;
      if (opRange) {
        opRange.addEventListener('input', () => {
          const val = Number(opRange.value) || 96;
          if (opVal) opVal.textContent = `${val}%`;
          clearTimeout(opTimer);
          opTimer = setTimeout(() => {
            apiJson('/api/hud/state', { method: 'POST', body: JSON.stringify({ opacity: val }) }).catch(() => {});
          }, 120);
        });
      }
      if (pinToggle) {
        pinToggle.addEventListener('change', () => {
          apiJson('/api/hud/state', { method: 'POST', body: JSON.stringify({ pinned: pinToggle.checked }) }).catch(() => {});
        });
      }

      apiJson('/api/hud/launch', { method: 'POST', body: JSON.stringify({ ensureHostOnly: true }) }).catch(() => {});
    }
  }

  if (!isWeb && !window.__tftF8Bound) {
    window.__tftF8Bound = true;
    document.addEventListener('keydown', (e) => {
      if (e.key === 'F8' && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
        e.preventDefault();
        apiJson('/api/hud/launch', { method: 'POST', body: '{}' }).catch(() => {});
      }
    });
  }

  const openBtn = document.getElementById('btnOpenInGame');
  const closeBtn = document.getElementById('btnCloseInGame');
  const modal = document.getElementById('inGameModal');
  const modalTitle = document.getElementById('inGameModalTitle');
  const winDesc = document.getElementById('inGameWindowsDesc');
  const winGrid = document.getElementById('inGameWindowsGrid');
  const webDesktopBox = document.getElementById('inGameWebDesktopBox');
  const webShareInput = document.getElementById('webShareUrlInput');
  const copyWebShareBtn = document.getElementById('btnCopyWebShareUrl');
  const openDesktopFromSettings = document.getElementById('btnOpenDesktopGuideFromSettings');
  const qrBox = document.getElementById('inGameQrBox');
  const lanInput = document.getElementById('inGameLanUrl');
  const copyLanBtn = document.getElementById('btnCopyLanUrl');
  const launchHudBtn = document.getElementById('btnLaunchHud');

  if (isWeb) {
    const webDlBtn = document.getElementById('btnWebDownloadDesktop');
    const webNoticeBar = document.getElementById('webDesktopNoticeBar');
    if (webDlBtn) webDlBtn.classList.remove('hidden');
    if (webNoticeBar && !isHudMode) webNoticeBar.classList.remove('hidden');
    if (openBtn) {
      openBtn.textContent = '💻 Bản Desktop';
      openBtn.title = 'Xem gợi ý tải bản Desktop Windows (Mini HUD phím F8, tự mở kèm game, mã QR LAN)';
    }
    if (modalTitle) {
      modalTitle.textContent = '💻 Bản Desktop Windows — Đầy đủ tính năng chơi game';
    }
    if (winDesc) winDesc.classList.add('hidden');
    if (winGrid) winGrid.classList.add('hidden');
    if (webDesktopBox) webDesktopBox.classList.remove('hidden');
    if (webShareInput) webShareInput.value = window.location.origin;
  }

  if (copyWebShareBtn && webShareInput) {
    copyWebShareBtn.addEventListener('click', () => {
      const link = webShareInput.value || window.location.origin;
      copyText(link, 'Đã copy đường link trang web!', copyWebShareBtn);
    });
  }

  if (openDesktopFromSettings && modal) {
    openDesktopFromSettings.addEventListener('click', () => {
      document.getElementById('settingsModal')?.classList.add('hidden');
      if (webShareInput) webShareInput.value = window.location.origin;
      modal.classList.remove('hidden');
    });
  }

  if (openBtn && modal) {
    openBtn.addEventListener('click', async () => {
      modal.classList.remove('hidden');
      if (isWeb) {
        if (webShareInput) webShareInput.value = window.location.origin;
        return;
      }
      try {
        const info = await apiJson('/api/ingame-info');
        if (qrBox) {
          qrBox.innerHTML = info.qrSvg || '<div class="muted">Không tạo được mã QR.</div>';
        }
        if (lanInput) {
          lanInput.value = info.lanUrl || window.location.origin;
        }
      } catch (err) {
        if (qrBox) qrBox.innerHTML = `<div class="muted">${escapeHtml(err.message)}</div>`;
      }
    });
  }
  if (closeBtn && modal) {
    closeBtn.addEventListener('click', () => modal.classList.add('hidden'));
  }
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target.id === 'inGameModal') modal.classList.add('hidden');
    });
  }
  if (copyLanBtn && lanInput) {
    copyLanBtn.addEventListener('click', () => {
      if (!lanInput.value || !lanInput.value.startsWith('http')) {
        showToast('Chưa có địa chỉ Wi-Fi để copy.', 'danger');
        return;
      }
      copyText(lanInput.value, 'Đã copy địa chỉ mở trên điện thoại!', copyLanBtn);
    });
  }
  if (launchHudBtn) {
    launchHudBtn.addEventListener('click', async () => {
      launchHudBtn.disabled = true;
      launchHudBtn.textContent = '⏳ Đang mở Cửa Sổ Nổi...';
      try {
        const res = await apiJson('/api/hud/launch', { method: 'POST', body: '{}' });
        showToast(res.message || 'Đã mở Cửa Sổ Nổi Mini HUD! Nhấn F8 để ẩn/hiện.', 'good');
      } catch (err) {
        showToast(err.message || 'Không thể mở cửa sổ nổi.', 'danger');
      } finally {
        launchHudBtn.disabled = false;
        launchHudBtn.textContent = '🚀 Mở Cửa Sổ Nổi Mini HUD ngay';
      }
    });
  }
}

async function bootstrap() {
  document.addEventListener(
    'error',
    (e) => {
      const el = e.target;
      if (
        el &&
        el.tagName === 'IMG' &&
        !el.dataset.fallbackApplied &&
        /^https?:\/\//i.test(el.src || '')
      ) {
        el.dataset.fallbackApplied = '1';
        el.src = window.TFT_WEB_ADAPTER?.isWebMode
          ? makeSvgPlaceholder(el.alt || '?')
          : `/api/icon?path=&label=${encodeURIComponent(el.alt || '?')}`;
      }
    },
    true
  );
  initHoverTooltip();
  initInGameFeature();
  // Bind navigation & top bar
  const navGroupsEl = document.getElementById('mainNavGroups');
  if (navGroupsEl) {
    navGroupsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.nav-group-btn');
      if (!btn) return;
      const group = btn.dataset.group;
      const targetTab = navLastTabByGroup[group] || NAV_TAB_GROUPS[group]?.[0];
      if (targetTab) switchTab(targetTab);
    });
  }

  document.getElementById('mainNavTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-tab');
    if (btn) switchTab(btn.dataset.tab);
  });

  syncNavGroupUi(window.TFT_HUB.state.activeTab);

  document.getElementById('btnSyncGame').addEventListener('click', () => syncGameDataWithUi(false));

  const btnAppUpdateNow = document.getElementById('btnAppUpdateNow');
  if (btnAppUpdateNow) {
    btnAppUpdateNow.addEventListener('click', openAppUpdateModal);
  }
  const btnApplyAppUpdateSettings = document.getElementById('btnApplyAppUpdateSettings');
  if (btnApplyAppUpdateSettings) {
    btnApplyAppUpdateSettings.addEventListener('click', () => {
      document.getElementById('settingsModal')?.classList.add('hidden');
      openAppUpdateModal();
    });
  }
  const btnCheckAppUpdateSettings = document.getElementById('btnCheckAppUpdateSettings');
  if (btnCheckAppUpdateSettings) {
    btnCheckAppUpdateSettings.addEventListener('click', async () => {
      btnCheckAppUpdateSettings.disabled = true;
      btnCheckAppUpdateSettings.textContent = '⏳ Đang kiểm tra...';
      try {
        await checkForAppUpdateUi({ force: true, silent: false });
      } finally {
        btnCheckAppUpdateSettings.disabled = false;
        btnCheckAppUpdateSettings.textContent = '🔍 Kiểm tra bản mới';
      }
    });
  }

  const quickPinForm = document.getElementById('quickPinForm');
  if (quickPinForm) {
    quickPinForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('quickPinInput');
      if (!input) return;
      await pinRule(input.value);
      input.value = '';
    });
  }

  const pinnedRulesBar = document.getElementById('pinnedRulesBar');
  if (pinnedRulesBar) {
    pinnedRulesBar.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-unpin-idx]');
      if (btn) {
        await unpinRule(Number(btn.dataset.unpinIdx));
      }
    });
  }

  // Settings Modal
  document.getElementById('btnOpenSettings').addEventListener('click', openSettingsModal);

  document.getElementById('btnCloseSettings').addEventListener('click', () => {
    document.getElementById('settingsModal').classList.add('hidden');
  });

  document.getElementById('btnSaveRiot').addEventListener('click', async () => {
    const riotId = document.getElementById('riotIdInput').value.trim();
    const riotRegion = document.getElementById('riotRegionSelect').value;
    const draftKey = document.getElementById('riotKeyInput').value.trim();
    if (!riotId) {
      showToast('Vui lòng nhập Riot ID đúng dạng Tên#Tag.', 'danger');
      return;
    }
    const payload = { riotId, riotRegion };
    if (draftKey) payload.riotApiKey = draftKey;
    try {
      const updated = await apiJson('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      window.TFT_HUB.state.settings = updated;
      document.getElementById('riotKeyInput').value = '';
      updateSettingsUi();
      if (window.TFT_HUB.state.activeTab === 'chongngu' && window.TFT_HUB.tabs.chongngu?.render) {
        window.TFT_HUB.tabs.chongngu.render();
      }
      if (window.TFT_HUB.state.activeTab === 'thachdau' && window.TFT_HUB.tabs.thachdau?.render) {
        window.TFT_HUB.tabs.thachdau.render();
      }
      showToast('Đã lưu thông tin tài khoản Riot!', 'good');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  document.getElementById('btnTestRiot').addEventListener('click', async () => {
    const resEl = document.getElementById('riotTestResult');
    const riotId = document.getElementById('riotIdInput').value.trim();
    const riotRegion = document.getElementById('riotRegionSelect').value;
    const draftKey = document.getElementById('riotKeyInput').value.trim();
    resEl.textContent = 'Đang kiểm tra tài khoản Riot...';
    resEl.style.color = '#94a3b8';
    try {
      const result = await apiJson('/api/riot/test', {
        method: 'POST',
        body: JSON.stringify({
          riotId,
          riotRegion,
          ...(draftKey ? { riotApiKey: draftKey } : {}),
          save: true,
        }),
      });
      const updatedSettings = await apiJson('/api/settings');
      window.TFT_HUB.state.settings = updatedSettings;
      document.getElementById('riotKeyInput').value = '';
      updateSettingsUi();
      if (window.TFT_HUB.state.activeTab === 'chongngu' && window.TFT_HUB.tabs.chongngu?.render) {
        window.TFT_HUB.tabs.chongngu.render();
      }
      const rankTxt = result.profile?.rankText ? ` (${result.profile.rankText})` : '';
      resEl.textContent = `✓ Kết nối thành công: ${result.profile?.riotId || riotId}${rankTxt}`;
      resEl.style.color = '#6ee7b7';
    } catch (err) {
      resEl.textContent = err.message;
      resEl.style.color = '#fda4af';
    }
  });

  const autoSaveBtn = document.getElementById('btnSaveAutoLaunch');
  if (autoSaveBtn) {
    autoSaveBtn.addEventListener('click', async () => {
      const enabled = Boolean(document.getElementById('autoLaunchEnabled')?.checked);
      const trigger = document.getElementById('autoLaunchTrigger')?.value === 'match' ? 'match' : 'client';
      const target = document.getElementById('autoLaunchTarget')?.value === 'app' ? 'app' : 'hud';
      try {
        const updated = await apiJson('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({
            autoLaunchEnabled: enabled,
            autoLaunchTrigger: trigger,
            autoLaunchTarget: target,
          }),
        });
        window.TFT_HUB.state.settings = updated;
        updateSettingsUi();
        showToast(
          enabled
            ? '✓ Đã bật tự động mở TFT RACE kèm game!'
            : '✓ Đã tắt chế độ tự mở kèm game.',
          'good'
        );
      } catch (err) {
        showToast(err.message || 'Không thể lưu cài đặt tự mở.', 'danger');
      }
    });
  }

  const autoTestBtn = document.getElementById('btnTestAutoLaunch');
  if (autoTestBtn) {
    autoTestBtn.addEventListener('click', async () => {
      const target = document.getElementById('autoLaunchTarget')?.value === 'app' ? 'app' : 'hud';
      autoTestBtn.disabled = true;
      try {
        const res = await apiJson('/api/auto-launch/test', {
          method: 'POST',
          body: JSON.stringify({ target }),
        });
        showToast(res.message || 'Đã mở thử thành công!', 'good');
      } catch (err) {
        showToast(err.message || 'Không thể mở thử.', 'danger');
      } finally {
        autoTestBtn.disabled = false;
      }
    });
  }

  document.getElementById('btnSaveKey').addEventListener('click', async () => {
    const val = document.getElementById('geminiKeyInput').value.trim();
    if (!val) {
      showToast('Vui lòng dán ít nhất 1 mã Gemini API Key vào ô trước khi lưu.', 'danger');
      return;
    }
    try {
      const updated = await apiJson('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ geminiApiKeys: val }),
      });
      window.TFT_HUB.state.settings = updated;
      document.getElementById('geminiKeyInput').value = '';
      updateSettingsUi();
      const cnt = updated.geminiKeyCount || 1;
      showToast(
        cnt > 1
          ? `Đã lưu an toàn ${cnt} mã Gemini API Key (giữ nguyên toàn bộ lịch sử trò chuyện)!`
          : 'Đã lưu an toàn Gemini API Key (giữ nguyên toàn bộ lịch sử trò chuyện)!',
        'good'
      );
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  const btnClearKeys = document.getElementById('btnClearGeminiKeys');
  if (btnClearKeys) {
    btnClearKeys.addEventListener('click', async () => {
      try {
        const updated = await apiJson('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({ clearGeminiKeys: true }),
        });
        window.TFT_HUB.state.settings = updated;
        document.getElementById('geminiKeyInput').value = '';
        document.getElementById('geminiTestResult').textContent = '';
        updateSettingsUi();
        showToast('Đã xóa danh sách khóa (lịch sử trò chuyện vẫn được giữ nguyên).', 'info');
      } catch (err) {
        showToast(err.message || 'Không thể xóa khóa.', 'danger');
      }
    });
  }

  document.getElementById('btnTestGemini').addEventListener('click', async () => {
    const resEl = document.getElementById('geminiTestResult');
    const draftKey = document.getElementById('geminiKeyInput').value.trim();
    resEl.textContent = 'Đang kiểm tra kết nối...';
    resEl.style.color = '#94a3b8';
    try {
      const result = await apiJson('/api/ai/test', {
        method: 'POST',
        body: JSON.stringify(draftKey ? { geminiApiKeys: draftKey } : {}),
      });
      if (!draftKey) {
        const latestSettings = await apiJson('/api/settings').catch(() => null);
        if (latestSettings) {
          window.TFT_HUB.state.settings = latestSettings;
          updateSettingsUi();
        }
      }
      resEl.textContent = result.message;
      resEl.style.color = '#6ee7b7';
    } catch (err) {
      resEl.textContent = err.message;
      resEl.style.color = '#fda4af';
    }
  });

  const btnExport = document.getElementById('btnWebExportBackup');
  const btnImport = document.getElementById('btnWebImportBackup');
  const importFile = document.getElementById('webImportFile');
  if (btnExport && window.TFT_WEB_ADAPTER) {
    btnExport.addEventListener('click', () => {
      try {
        const json = window.TFT_WEB_ADAPTER.exportBackup();
        const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `TFT_FLEX_SaoLuu_${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        showToast('Đã tải file sao lưu dữ liệu cá nhân!', 'good');
      } catch (err) {
        showToast(err.message || 'Không thể xuất file sao lưu.', 'danger');
      }
    });
  }
  if (btnImport && importFile && window.TFT_WEB_ADAPTER) {
    btnImport.addEventListener('click', () => importFile.click());
    importFile.addEventListener('change', async () => {
      const file = importFile.files?.[0];
      importFile.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        window.TFT_WEB_ADAPTER.importBackup(text);
        const [comps, tiers, matches, mistakes, settings, patchReport] = await Promise.all([
          apiJson('/api/comps'),
          apiJson('/api/tiers'),
          apiJson('/api/matches'),
          apiJson('/api/mistakes'),
          apiJson('/api/settings'),
          apiJson('/api/patch-analysis').catch(() => null),
        ]);
        window.TFT_HUB.state.comps = comps;
        window.TFT_HUB.state.tiers = tiers;
        window.TFT_HUB.state.matches = matches;
        window.TFT_HUB.state.mistakes = mistakes;
        window.TFT_HUB.state.settings = settings;
        if (patchReport) window.TFT_HUB.state.patchReport = patchReport;
        updateSettingsUi();
        renderAllTabs();
        showToast('Đã khôi phục dữ liệu cá nhân từ file sao lưu!', 'good');
      } catch (err) {
        showToast(err.message || 'Không thể khôi phục từ file này.', 'danger');
      }
    });
  }

  document.getElementById('btnDismissCooldown').addEventListener('click', () => {
    document.getElementById('cooldownModal').classList.add('hidden');
    if (window.TFT_HUB.cooldownInterval) {
      clearInterval(window.TFT_HUB.cooldownInterval);
      window.TFT_HUB.cooldownInterval = null;
    }
  });

  document.getElementById('appModal').addEventListener('click', (e) => {
    if (e.target.id === 'appModal') closeModal();
  });

  // Load initial data
  try {
    const [gd, comps, tiers, matches, mistakes, settings, itemStats, unitStats, patchReport, liveSnap] = await Promise.all([
      apiJson('/api/game-data'),
      apiJson('/api/comps'),
      apiJson('/api/tiers'),
      apiJson('/api/matches'),
      apiJson('/api/mistakes'),
      apiJson('/api/settings'),
      apiJson('/api/item-stats').catch(() => null),
      apiJson('/api/unit-stats').catch(() => null),
      apiJson('/api/patch-analysis').catch(() => null),
      apiJson('/api/live/state').catch(() => null),
    ]);
    window.TFT_HUB.state.gameData = gd;
    window.TFT_HUB.state.comps = comps;
    window.TFT_HUB.state.tiers = tiers;
    window.TFT_HUB.state.matches = matches;
    window.TFT_HUB.state.mistakes = mistakes;
    window.TFT_HUB.state.settings = settings;
    window.TFT_HUB.state.itemStats = itemStats;
    window.TFT_HUB.state.unitStats = unitStats;
    window.TFT_HUB.state.unitDetails = {};
    window.TFT_HUB.state.patchReport = patchReport;
    window.TFT_HUB.state.liveState = liveSnap;

    updateSettingsUi();
    renderAllTabs();
    if (window.TFT_HUB.overlay?.init) {
      window.TFT_HUB.overlay.init();
    }
    if (window.TFT_HUB.chat?.init && !window.TFT_HUB.overlay?.ACTIVE_WIDGET) {
      window.TFT_HUB.chat.init();
    }

    if (!gd || !gd.synced) {
      await syncGameDataWithUi(true);
    } else {
      setTimeout(() => runSilentAutoUpdate(), 1200);
    }
    if (!window.TFT_WEB_ADAPTER?.isWebMode) {
      setTimeout(() => checkForAppUpdateUi({ force: false, silent: true }), 1800);
    }
    setInterval(() => runSilentAutoUpdate(), 60 * 60 * 1000);
  } catch (err) {
    updateSettingsUi();
    renderAllTabs();
    if (window.TFT_HUB.overlay?.init) {
      window.TFT_HUB.overlay.init();
    }
    if (window.TFT_HUB.chat?.init && !window.TFT_HUB.overlay?.ACTIVE_WIDGET) {
      window.TFT_HUB.chat.init();
    }
    showToast(`Lỗi tải dữ liệu ban đầu: ${err.message}`, 'danger');
  }
}

const POWER_CONDITION_META = {
  units: {
    type: 'units',
    label: '👑 Mạnh ở Tướng',
    shortLabel: '👑 Ở Tướng',
    className: 'power-badge-units',
  },
  items: {
    type: 'items',
    label: '⚔️ Đồ phải chuẩn',
    shortLabel: '⚔️ Đồ chuẩn',
    className: 'power-badge-items',
  },
  both: {
    type: 'both',
    label: '⚖️ Cần cả Tướng & Đồ',
    shortLabel: '⚖️ Tướng + Đồ',
    className: 'power-badge-both',
  },
  emblem: {
    type: 'emblem',
    label: '🛡️ Phụ thuộc Ấn / Lõi',
    shortLabel: '🛡️ Ấn / Lõi',
    className: 'power-badge-emblem',
  },
};

function getPowerConditionMeta(type) {
  return POWER_CONDITION_META[type] || POWER_CONDITION_META.both;
}

function getCompRerollTargets(comp) {
  const seen = new Set();
  const out = [];
  for (const id of comp?.rerollTargets || []) {
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  for (const u of comp?.board || []) {
    if (u?.isThreeStar && u.championApiName && !seen.has(u.championApiName)) {
      seen.add(u.championApiName);
      out.push(u.championApiName);
    }
  }
  return out;
}

window.TFT_HUB.helpers = {
  normalizeVi,
  escapeHtml,
  iconUrl,
  costClass,
  tipAttrs,
  showToast,
  flashButtonSuccess,
  copyText,
  apiJson,
  openModal,
  closeModal,
  getGameMaps,
  renderTuHuyetBar,
  pinRule,
  switchTab,
  triggerCooldownModal,
  openSettingsModal,
  encodeTeamPlannerCode,
  decodeTeamPlannerCode,
  buildSmartBoardFromChampions,
  getPowerConditionMeta,
  getCompRerollTargets,
  setLiveState(snap) {
    window.TFT_HUB.state.liveState = snap;
    if (window.TFT_HUB.state.activeTab === 'chotbai' && window.TFT_HUB.tabs.chotbai?.applyLiveSnapshot) {
      window.TFT_HUB.tabs.chotbai.applyLiveSnapshot(snap);
    } else {
      dirtyTabs.add('chotbai');
    }
  },
};

document.addEventListener('DOMContentLoaded', bootstrap);
