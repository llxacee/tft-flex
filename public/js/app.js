window.TFT_HUB = {
  state: {
    activeTab: 'chotbai',
    gameData: null,
    comps: [],
    tiers: { champions: {}, items: {}, augments: {}, emblems: {}, artifacts: {} },
    matches: [],
    mistakes: { errorTags: [], pinnedRules: [] },
    settings: { samplesDismissed: false, hasGeminiKey: false, maskedGeminiKey: '' },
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

function iconUrl(iconPath, label = '?') {
  return `/api/icon?path=${encodeURIComponent(iconPath || '')}&label=${encodeURIComponent(label || '?')}`;
}

function costClass(cost) {
  const c = Math.min(5, Math.max(1, Number(cost) || 1));
  return `cost-${c}`;
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3200);
}

async function copyText(text, successMsg = 'Đã sao chép vào bộ nhớ tạm!') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg, 'good');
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
  }
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.message || `Lỗi máy chủ (${res.status})`);
  }
  return data;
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
  const augMap = new Map((gd.augments || []).map((a) => [a.apiName, a]));
  const allItemsMap = new Map([...compMap, ...completedMap, ...emblemMap, ...artifactMap]);
  return { champMap, compMap, completedMap, emblemMap, artifactMap, augMap, allItemsMap };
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

  const errBar = document.getElementById('topErrorsBar');
  if (top3.length === 0) {
    errBar.innerHTML = `<span class="tuhuyet-title">🔥 Top 3 tử huyệt gần đây:</span><span class="muted">Chưa ghi nhận lỗi Bot 4 nào</span>`;
  } else {
    const pills = top3
      .map(([id, cnt]) => {
        const tag = tagMap.get(id);
        const label = tag ? tag.label : id;
        return `<span class="error-pill">${escapeHtml(label)} <span class="error-pill-count">${cnt}x</span></span>`;
      })
      .join('');
    errBar.innerHTML = `<span class="tuhuyet-title">🔥 Top 3 tử huyệt gần đây:</span>${pills}`;
  }

  const rulesBar = document.getElementById('pinnedRulesBar');
  const rules = mistakes.pinnedRules || [];
  if (rules.length === 0) {
    rulesBar.innerHTML = `<span class="muted">Chưa ghim câu nhắc nào</span>`;
  } else {
    rulesBar.innerHTML = rules
      .map(
        (rule, idx) =>
          `<span class="rule-chip">${escapeHtml(rule)}<button type="button" data-unpin-idx="${idx}" title="Gỡ luật">×</button></span>`
      )
      .join('');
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
  const saved = await apiJson('/api/mistakes', { method: 'PUT', body: JSON.stringify(next) });
  window.TFT_HUB.state.mistakes = saved;
  renderTuHuyetBar();
  showToast('Đã ghim lên thanh cảnh báo đầu màn hình!', 'good');
}

async function unpinRule(idx) {
  const mistakes = window.TFT_HUB.state.mistakes;
  const nextRules = mistakes.pinnedRules.filter((_, i) => i !== idx);
  const saved = await apiJson('/api/mistakes', {
    method: 'PUT',
    body: JSON.stringify({ ...mistakes, pinnedRules: nextRules }),
  });
  window.TFT_HUB.state.mistakes = saved;
  renderTuHuyetBar();
}

function switchTab(tabName) {
  window.TFT_HUB.state.activeTab = tabName;
  document.querySelectorAll('#mainNavTabs .nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
  });
  if (window.TFT_HUB.tabs[tabName]?.render) {
    window.TFT_HUB.tabs[tabName].render();
  }
}

function renderAllTabs() {
  renderHeaderPatch();
  renderTuHuyetBar();
  const active = window.TFT_HUB.state.activeTab;
  if (window.TFT_HUB.tabs[active]?.render) {
    window.TFT_HUB.tabs[active].render();
  }
}

function triggerCooldownModal() {
  const modal = document.getElementById('cooldownModal');
  const timerEl = document.getElementById('cooldownTimer');
  modal.classList.remove('hidden');
  if (window.TFT_HUB.cooldownInterval) clearInterval(window.TFT_HUB.cooldownInterval);
  let secondsLeft = 600;
  const renderClock = () => {
    const m = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
    const s = String(secondsLeft % 60).padStart(2, '0');
    timerEl.textContent = `${m}:${s}`;
  };
  renderClock();
  window.TFT_HUB.cooldownInterval = setInterval(() => {
    secondsLeft = Math.max(0, secondsLeft - 1);
    renderClock();
    if (secondsLeft === 0) {
      clearInterval(window.TFT_HUB.cooldownInterval);
      window.TFT_HUB.cooldownInterval = null;
    }
  }, 1000);
}

function updateSettingsUi() {
  const s = window.TFT_HUB.state.settings;
  const statusEl = document.getElementById('geminiKeyStatus');
  if (s.hasGeminiKey) {
    statusEl.innerHTML = `<span style="color:#6ee7b7;font-weight:700;">✓ Đã lưu khóa bảo mật: ${escapeHtml(s.maskedGeminiKey)}</span>`;
  } else {
    statusEl.innerHTML = `<span style="color:#fca5a5;">Chưa có Gemini API Key. Hãy dán khóa vào ô bên dưới.</span>`;
  }
}

async function syncGameDataWithUi(silent = false) {
  const btn = document.getElementById('btnSyncGame');
  btn.disabled = true;
  btn.textContent = '⟳ Đang đồng bộ...';
  try {
    const [gd, comps] = await Promise.all([
      apiJson('/api/game-data/sync', { method: 'POST' }),
      apiJson('/api/comps'),
    ]);
    window.TFT_HUB.state.gameData = gd;
    window.TFT_HUB.state.comps = comps;
    renderAllTabs();
    if (!silent) {
      showToast(`Đã cập nhật ${gd.setName} (Bản ${gd.patch}) thành công!`, 'good');
    }
  } catch (err) {
    showToast(err.message || 'Không thể đồng bộ dữ liệu game.', 'danger');
  } finally {
    btn.disabled = false;
    btn.textContent = '⟳ Cập nhật phiên bản mới';
  }
}

async function bootstrap() {
  // Bind navigation & top bar
  document.getElementById('mainNavTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-tab');
    if (btn) switchTab(btn.dataset.tab);
  });

  document.getElementById('btnSyncGame').addEventListener('click', () => syncGameDataWithUi(false));

  document.getElementById('quickPinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('quickPinInput');
    await pinRule(input.value);
    input.value = '';
  });

  document.getElementById('pinnedRulesBar').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-unpin-idx]');
    if (btn) {
      await unpinRule(Number(btn.dataset.unpinIdx));
    }
  });

  // Settings Modal
  document.getElementById('btnOpenSettings').addEventListener('click', () => {
    updateSettingsUi();
    document.getElementById('geminiTestResult').textContent = '';
    document.getElementById('geminiKeyInput').value = '';
    document.getElementById('settingsModal').classList.remove('hidden');
  });

  document.getElementById('btnCloseSettings').addEventListener('click', () => {
    document.getElementById('settingsModal').classList.add('hidden');
  });

  document.getElementById('btnSaveKey').addEventListener('click', async () => {
    const val = document.getElementById('geminiKeyInput').value.trim();
    if (!val) {
      showToast('Vui lòng dán Gemini API Key vào ô trước khi lưu.', 'danger');
      return;
    }
    try {
      const updated = await apiJson('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ geminiApiKey: val }),
      });
      window.TFT_HUB.state.settings = updated;
      document.getElementById('geminiKeyInput').value = '';
      updateSettingsUi();
      showToast('Đã lưu Gemini API Key an toàn trên máy!', 'good');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  document.getElementById('btnTestGemini').addEventListener('click', async () => {
    const resEl = document.getElementById('geminiTestResult');
    const draftKey = document.getElementById('geminiKeyInput').value.trim();
    resEl.textContent = 'Đang kiểm tra kết nối...';
    resEl.style.color = '#94a3b8';
    try {
      const result = await apiJson('/api/ai/test', {
        method: 'POST',
        body: JSON.stringify(draftKey ? { geminiApiKey: draftKey } : {}),
      });
      resEl.textContent = result.message;
      resEl.style.color = '#6ee7b7';
    } catch (err) {
      resEl.textContent = err.message;
      resEl.style.color = '#fda4af';
    }
  });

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
    const [gd, comps, tiers, matches, mistakes, settings] = await Promise.all([
      apiJson('/api/game-data'),
      apiJson('/api/comps'),
      apiJson('/api/tiers'),
      apiJson('/api/matches'),
      apiJson('/api/mistakes'),
      apiJson('/api/settings'),
    ]);
    window.TFT_HUB.state.gameData = gd;
    window.TFT_HUB.state.comps = comps;
    window.TFT_HUB.state.tiers = tiers;
    window.TFT_HUB.state.matches = matches;
    window.TFT_HUB.state.mistakes = mistakes;
    window.TFT_HUB.state.settings = settings;

    renderAllTabs();

    if (!gd || !gd.synced) {
      await syncGameDataWithUi(true);
    }
  } catch (err) {
    showToast(`Lỗi tải dữ liệu ban đầu: ${err.message}`, 'danger');
  }
}

window.TFT_HUB.helpers = {
  normalizeVi,
  escapeHtml,
  iconUrl,
  costClass,
  showToast,
  copyText,
  apiJson,
  openModal,
  closeModal,
  getGameMaps,
  renderTuHuyetBar,
  pinRule,
  switchTab,
  triggerCooldownModal,
};

document.addEventListener('DOMContentLoaded', bootstrap);
