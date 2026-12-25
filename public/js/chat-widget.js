(function () {
  const state = {
    initialized: false,
    isOpen: false,
    isSending: false,
    historyLoaded: false,
    messages: [],
    tempError: '',
  };

  function H() {
    return window.TFT_HUB?.helpers || {};
  }

  function escapeText(str) {
    return H().escapeHtml ? H().escapeHtml(str) : String(str || '');
  }

  function formatAiText(raw) {
    const safe = escapeText(String(raw || '').trim());
    if (!safe) return '';
    const lines = safe.split(/\r?\n/);
    const htmlParts = [];
    let inList = false;

    const formatInline = (line) =>
      line
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/`([^`]+)`/g, '<span class="ai-inline-pill">$1</span>');

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        if (inList) {
          htmlParts.push('</ul>');
          inList = false;
        }
        continue;
      }
      const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
      if (bulletMatch) {
        if (!inList) {
          htmlParts.push('<ul class="ai-msg-list">');
          inList = true;
        }
        htmlParts.push(`<li>${formatInline(bulletMatch[1])}</li>`);
      } else {
        if (inList) {
          htmlParts.push('</ul>');
          inList = false;
        }
        htmlParts.push(`<p>${formatInline(line)}</p>`);
      }
    }
    if (inList) htmlParts.push('</ul>');
    return htmlParts.join('');
  }

  function buildClientSeasonContext() {
    const appState = window.TFT_HUB?.state || {};
    const gd = appState.gameData || {};
    const comps = Array.isArray(appState.comps) ? appState.comps : [];
    const unitStats = appState.unitStats;
    const itemStats = appState.itemStats;
    const patchReport = appState.patchReport;

    const lines = [];
    const setName = gd.setName || 'Đấu Trường Chân Lý (mùa hiện tại)';
    const patch = patchReport?.patch || gd.patch || 'mới nhất';
    lines.push('=== DỮ LIỆU MÙA GIẢI HIỆN TẠI ===');
    lines.push(`- Mùa giải: ${setName} | Phiên bản bản vá: ${patch}`);

    if (patchReport?.synced) {
      const styles = patchReport.metaPace?.styles || {};
      const paceParts = [];
      if (styles.reroll?.sharePct !== undefined) paceParts.push(`Reroll ${styles.reroll.sharePct}% (AVP ${styles.reroll.avgAvp ?? '?'})`);
      if (styles.fast8?.sharePct !== undefined) paceParts.push(`Fast 8 ${styles.fast8.sharePct}% (AVP ${styles.fast8.avgAvp ?? '?'})`);
      if (styles.fast9?.sharePct !== undefined) paceParts.push(`Fast 9 ${styles.fast9.sharePct}% (AVP ${styles.fast9.avgAvp ?? '?'})`);
      if (paceParts.length) lines.push(`- Nhịp độ Meta: ${paceParts.join(' | ')}`);
      if (patchReport.aiSummary?.metaStyle) {
        lines.push(`- Xu hướng bản vá: ${patchReport.aiSummary.metaStyle} — ${patchReport.aiSummary.metaSummary || ''}`);
      }
    }

    const champMap = new Map((gd.champions || []).map((c) => [c.apiName, c]));
    const itemMap = new Map(
      [
        ...(gd.components || []),
        ...(gd.completedItems || []),
        ...(gd.emblems || []),
        ...(gd.artifacts || []),
        ...(gd.radiantItems || []),
      ].map((i) => [i.apiName, i])
    );

    if (comps.length) {
      const sorted = [...comps].sort((a, b) => {
        const sA = Number(a?.rankScore ?? a?.metaStats?.rankScore) || 0;
        const sB = Number(b?.rankScore ?? b?.metaStats?.rankScore) || 0;
        if (sB !== sA) return sB - sA;
        const avpA = Number(a?.metaStats?.avp ?? a?.metaStats?.avgPlacement) || 9;
        const avpB = Number(b?.metaStats?.avp ?? b?.metaStats?.avgPlacement) || 9;
        return avpA - avpB;
      });
      lines.push('\n=== TOP ĐỘI HÌNH META MẠNH TRONG APP ===');
      for (const c of sorted.slice(0, 12)) {
        const carries = (c.carries || [])
          .map((id) => champMap.get(id)?.name || id)
          .filter(Boolean)
          .slice(0, 3);
        const bis = (c.bisItems || [])
          .map((id) => itemMap.get(id)?.name || id)
          .filter(Boolean)
          .slice(0, 4);
        const avpVal = c.metaStats?.avp ?? c.metaStats?.avgPlacement;
        const top4Val = c.metaStats?.top4 ?? c.metaStats?.top4Rate;
        const hasReal = avpVal != null && Number(c.metaStats?.count || 0) > 0;
        const tier = c.tier || c.metaStats?.tier ? `Tier ${c.tier || c.metaStats.tier}` : '';
        const avp = hasReal ? `AVP ${avpVal}` : '';
        const top4 = hasReal && top4Val != null ? `Top4 ${top4Val}%` : '';
        const src = !hasReal && c.source === 'TFTAcademy' ? 'Giáo án chuẩn' : '';
        const lvl = c.metaStats?.levelling || '';
        const statsStr = [tier, avp, top4, src, lvl].filter(Boolean).join(', ');
        const cond = c.condition ? ` | Chốt khi: ${String(c.condition).slice(0, 90)}` : '';
        lines.push(
          `- ${c.name} [${c.tag || 'Meta'}${statsStr ? ` · ${statsStr}` : ''}] | Chủ lực: ${carries.join(', ') || 'linh hoạt'} | Đồ chuẩn: ${bis.join(', ') || 'linh hoạt'}${cond}`
        );
      }
    }

    const unitsArr = Array.isArray(unitStats?.units) ? unitStats.units : [];
    if (unitsArr.length) {
      const pickTop = (minCost, maxCost, limit) =>
        unitsArr
          .filter((u) => {
            const cost = Number(u.cost ?? champMap.get(u.apiName)?.cost) || 1;
            return cost >= minCost && cost <= maxCost && Number(u.avgPlacement || u.avp) > 0;
          })
          .sort((a, b) => (Number(a.avgPlacement || a.avp) || 9) - (Number(b.avgPlacement || b.avp) || 9))
          .slice(0, limit)
          .map((u) => {
            const ch = champMap.get(u.apiName);
            const name = u.name || ch?.name || u.apiName;
            const traits = (ch?.traits || []).join('/');
            const avp = Number(u.avgPlacement || u.avp).toFixed(2);
            return `${name}${traits ? ` (${traits})` : ''} [AVP ${avp}]`;
          });
      const topHigh = pickTop(4, 7, 8);
      const topLow = pickTop(1, 3, 6);
      if (topHigh.length || topLow.length) {
        lines.push('\n=== TƯỚNG NỔI BẬT BẢN NÀY ===');
        if (topHigh.length) lines.push(`- Tướng 4-5+ vàng mạnh: ${topHigh.join(', ')}`);
        if (topLow.length) lines.push(`- Tướng 1-3 vàng giữ máu / reroll mạnh: ${topLow.join(', ')}`);
      }
    } else if (gd.champions?.length) {
      const highChamps = gd.champions
        .filter((c) => Number(c.cost) >= 4)
        .slice(0, 14)
        .map((c) => `${c.name} (${c.cost}v: ${(c.traits || []).join('/')})`);
      if (highChamps.length) {
        lines.push('\n=== MỘT SỐ TƯỚNG 4-5 VÀNG MÙA NÀY ===');
        lines.push(`- ${highChamps.join(', ')}`);
      }
    }

    const itemsArr = Array.isArray(itemStats?.items) ? itemStats.items : [];
    if (itemsArr.length) {
      const completedTop = itemsArr
        .filter((i) => i.category === 'completed' && Number(i.avgPlacement || i.avp) > 0)
        .sort((a, b) => (Number(a.avgPlacement || a.avp) || 9) - (Number(b.avgPlacement || b.avp) || 9))
        .slice(0, 10)
        .map((i) => `${i.name || itemMap.get(i.apiName)?.name || i.apiName} (${Number(i.avgPlacement || i.avp).toFixed(2)})`);
      const emblemTop = itemsArr
        .filter((i) => i.category === 'emblem' && Number(i.avgPlacement || i.avp) > 0)
        .sort((a, b) => (Number(a.avgPlacement || a.avp) || 9) - (Number(b.avgPlacement || b.avp) || 9))
        .slice(0, 6)
        .map((i) => `${i.name || itemMap.get(i.apiName)?.name || i.apiName} (${Number(i.avgPlacement || i.avp).toFixed(2)})`);
      if (completedTop.length || emblemTop.length) {
        lines.push('\n=== TRANG BỊ & ẤN NỔI BẬT ===');
        if (completedTop.length) lines.push(`- Trang bị mạnh: ${completedTop.join(', ')}`);
        if (emblemTop.length) lines.push(`- Ấn mạnh: ${emblemTop.join(', ')}`);
      }
    }

    return lines.join('\n');
  }

  function syncUi() {
    const appState = window.TFT_HUB?.state || {};
    const gd = appState.gameData || {};
    const s = appState.settings || {};

    const root = document.getElementById('aiChatRoot');
    const isEnabled = Boolean(s.aiChatEnabled);
    if (root) {
      root.classList.toggle('hidden', !isEnabled);
      if (!isEnabled && state.isOpen) {
        state.isOpen = false;
        document.getElementById('aiChatPanel')?.classList.add('hidden');
        document.getElementById('aiChatFab')?.classList.remove('is-open');
      }
    }

    const isWebMode = Boolean(window.TFT_WEB_ADAPTER?.isWebMode);
    const badge = document.getElementById('aiChatMetaBadge');
    if (badge) {
      const setLabel = gd.setName ? `${gd.setName}${gd.patch ? ` · ${gd.patch}` : ''}` : 'ĐTCL Meta hiện tại';
      const keyCount = Number(s.geminiKeyCount) || (s.hasGeminiKey ? 1 : 0);
      const activeLine = (Number(s.activeGeminiKeyIndex) || 0) + 1;
      const keyTag = s.hasGeminiKey
        ? keyCount > 1
          ? ` · Mã #${activeLine}/${keyCount}`
          : ' · Mã riêng'
        : isWebMode
          ? ' · AI sẵn sàng'
          : '';
      badge.textContent = `${setLabel}${keyTag}`;
    }

    const banner = document.getElementById('aiChatKeyBanner');
    if (banner) {
      banner.classList.toggle('hidden', Boolean(s.hasGeminiKey || isWebMode));
    }
  }

  function scrollMessagesToBottom() {
    const box = document.getElementById('aiChatMessages');
    if (!box) return;
    requestAnimationFrame(() => {
      box.scrollTop = box.scrollHeight;
    });
  }

  function renderMessages() {
    const box = document.getElementById('aiChatMessages');
    if (!box) return;

    const parts = [];
    if (!state.messages.length && !state.isSending) {
      const gd = window.TFT_HUB?.state?.gameData || {};
      const seasonLabel = gd.setName ? `<strong>${escapeText(gd.setName)}</strong>` : 'mùa giải hiện tại';
      parts.push(`
        <div class="ai-msg ai-msg-welcome">
          <div class="ai-msg-bubble">
            <p>Chào bạn! Mình là <strong>Trợ lý AI ĐTCL</strong> đã nạp sẵn dữ liệu ${seasonLabel}.</p>
            <p>Bạn có thể bấm nhanh một gợi ý bên dưới hoặc gõ thẳng mảnh đồ, lõi nâng cấp, hay thế trận đang gặp để mình tư vấn chốt bài nhé!</p>
          </div>
        </div>
      `);
    } else {
      for (const msg of state.messages) {
        if (msg.role === 'user') {
          parts.push(`
            <div class="ai-msg ai-msg-user">
              <div class="ai-msg-bubble">${escapeText(msg.text).replace(/\r?\n/g, '<br/>')}</div>
            </div>
          `);
        } else {
          const noticeHtml = msg.notice
            ? `<div class="ai-msg-notice">🔄 ${escapeText(msg.notice)}</div>`
            : '';
          parts.push(`
            <div class="ai-msg ai-msg-model">
              ${noticeHtml}
              <div class="ai-msg-bubble">${formatAiText(msg.text)}</div>
            </div>
          `);
        }
      }
    }

    if (state.isSending) {
      parts.push(`
        <div class="ai-msg ai-msg-model ai-msg-typing">
          <div class="ai-msg-bubble">
            <span class="ai-typing-dots"><span></span><span></span><span></span></span>
            <span>AI đang phân tích meta &amp; tính bài...</span>
          </div>
        </div>
      `);
    }

    if (state.tempError) {
      parts.push(`
        <div class="ai-msg-error">⚠ ${escapeText(state.tempError)}</div>
      `);
    }

    box.innerHTML = parts.join('');
    scrollMessagesToBottom();
  }

  async function loadHistory() {
    if (state.historyLoaded) return;
    try {
      const data = await H().apiJson('/api/chat/history');
      state.messages = Array.isArray(data?.messages) ? data.messages : [];
      state.historyLoaded = true;
      renderMessages();
    } catch {
      state.historyLoaded = true;
      renderMessages();
    }
  }

  function setOpen(open) {
    const panel = document.getElementById('aiChatPanel');
    const fab = document.getElementById('aiChatFab');
    if (!panel || !fab) return;
    state.isOpen = Boolean(open);
    panel.classList.toggle('hidden', !state.isOpen);
    fab.classList.toggle('is-open', state.isOpen);
    if (state.isOpen) {
      syncUi();
      loadHistory().then(() => {
        scrollMessagesToBottom();
        const input = document.getElementById('aiChatInput');
        if (input) input.focus();
      });
    }
  }

  function autoResizeInput(el) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(86, Math.max(36, el.scrollHeight))}px`;
  }

  async function sendMessage(text) {
    const clean = String(text || '').trim();
    if (!clean || state.isSending) return;

    const settings = window.TFT_HUB?.state?.settings || {};
    if (!settings.hasGeminiKey && !window.TFT_WEB_ADAPTER?.isWebMode) {
      state.tempError = 'Bạn chưa nhập mã Gemini API Key. Hãy bấm nút "Nhập mã" ở trên để cài đặt nhé!';
      renderMessages();
      return;
    }

    const input = document.getElementById('aiChatInput');
    const sendBtn = document.getElementById('btnAiChatSend');
    const prevMessages = [...state.messages];

    state.tempError = '';
    state.isSending = true;
    state.messages = [
      ...prevMessages,
      {
        id: `pending_${Date.now()}`,
        role: 'user',
        text: clean,
        createdAt: new Date().toISOString(),
      },
    ];
    if (input) {
      input.value = '';
      autoResizeInput(input);
    }
    if (sendBtn) sendBtn.disabled = true;
    renderMessages();

    try {
      const seasonContext = buildClientSeasonContext();
      const res = await H().apiJson('/api/chat/send', {
        method: 'POST',
        body: JSON.stringify({
          message: clean,
          seasonContext,
        }),
      });

      if (Array.isArray(res?.history?.messages)) {
        state.messages = res.history.messages;
      } else {
        state.messages = [
          ...prevMessages,
          res.userMessage || { role: 'user', text: clean },
          res.assistantMessage || { role: 'model', text: res.reply || '', notice: res.notice || '' },
        ];
      }

      if (res?.settings) {
        window.TFT_HUB.state.settings = res.settings;
        syncUi();
      } else if (window.TFT_HUB.state.settings.hasGeminiKey && Number.isInteger(res?.usedKeyIndex)) {
        window.TFT_HUB.state.settings.activeGeminiKeyIndex = res.usedKeyIndex;
        syncUi();
      }

      if (res?.notice && H().showToast) {
        H().showToast(res.notice, 'info');
      }
    } catch (err) {
      state.messages = prevMessages;
      state.tempError = err?.message || 'Không thể gửi câu hỏi lúc này. Hãy thử lại sau giây lát.';
      if (input && !input.value) {
        input.value = clean;
        autoResizeInput(input);
      }
    } finally {
      state.isSending = false;
      if (sendBtn) sendBtn.disabled = false;
      renderMessages();
      if (input && state.isOpen) input.focus();
    }
  }

  async function resetConversation() {
    if (state.isSending) return;
    try {
      await H().apiJson('/api/chat/history', { method: 'DELETE' });
      state.messages = [];
      state.tempError = '';
      renderMessages();
      if (H().showToast) {
        H().showToast('Đã làm mới cuộc trò chuyện!', 'good');
      }
    } catch (err) {
      if (H().showToast) {
        H().showToast(err?.message || 'Không thể làm mới cuộc trò chuyện.', 'danger');
      }
    }
  }

  function init() {
    if (state.initialized) {
      syncUi();
      return;
    }
    state.initialized = true;

    const fab = document.getElementById('aiChatFab');
    const closeBtn = document.getElementById('btnAiChatClose');
    const resetBtn = document.getElementById('btnAiChatReset');
    const settingsBtn = document.getElementById('btnAiChatSettings');
    const bannerSettingsBtn = document.getElementById('btnAiChatBannerSettings');
    const quickPrompts = document.getElementById('aiChatQuickPrompts');
    const form = document.getElementById('aiChatForm');
    const input = document.getElementById('aiChatInput');

    if (fab) {
      fab.addEventListener('click', () => setOpen(!state.isOpen));
    }
    if (closeBtn) {
      closeBtn.addEventListener('click', () => setOpen(false));
    }
    if (resetBtn) {
      resetBtn.addEventListener('click', resetConversation);
    }
    const openSettings = () => {
      if (H().openSettingsModal) H().openSettingsModal();
    };
    if (settingsBtn) settingsBtn.addEventListener('click', openSettings);
    if (bannerSettingsBtn) bannerSettingsBtn.addEventListener('click', openSettings);

    if (quickPrompts) {
      quickPrompts.addEventListener('click', (e) => {
        const chip = e.target.closest('.ai-quick-chip');
        if (!chip) return;
        const prompt = chip.dataset.prompt || chip.textContent || '';
        sendMessage(prompt);
      });
    }

    if (input) {
      input.addEventListener('input', () => autoResizeInput(input));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendMessage(input.value);
        }
      });
    }

    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        sendMessage(input ? input.value : '');
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.isOpen) {
        const settingsOpen = !document.getElementById('settingsModal')?.classList.contains('hidden');
        if (!settingsOpen) setOpen(false);
      }
    });

    syncUi();
  }

  window.TFT_HUB = window.TFT_HUB || {};
  window.TFT_HUB.chat = {
    init,
    syncUi,
    open: () => setOpen(true),
    close: () => setOpen(false),
  };
})();
