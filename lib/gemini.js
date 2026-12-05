const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const PREFERRED_MODEL_ORDER = [
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-flash-latest',
  'gemini-2.5-flash-lite',
  'gemini-3-flash-preview',
  'gemini-2.5-pro',
];

const DEFAULT_FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-flash-latest',
  'gemini-2.5-flash-lite',
];

const modelCacheByKey = new Map();
const MODEL_CACHE_TTL_MS = 15 * 60 * 1000;

function normalizeKeys(apiKeysOrKey) {
  let raw = [];
  if (Array.isArray(apiKeysOrKey)) {
    raw = apiKeysOrKey;
  } else if (typeof apiKeysOrKey === 'string') {
    raw = apiKeysOrKey.split(/[\r\n,;]+/);
  }
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const clean = String(item || '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

async function fetchJson(url, options = {}, timeoutMs = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      const apiMsg = data?.error?.message || text || `HTTP ${res.status}`;
      const err = new Error(apiMsg);
      err.status = res.status;
      err.apiStatus = data?.error?.status || '';
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function classifyGeminiError(err) {
  const msg = String(err?.message || '');
  const status = Number(err?.status) || 0;
  const apiStatus = String(err?.apiStatus || '');

  if (err?.name === 'AbortError') return 'timeout';

  if (
    status === 429 ||
    /RESOURCE_EXHAUSTED/i.test(apiStatus) ||
    /quota|rate.?limit|resource.?exhausted|too many requests|exceeded.*limit|limit exceeded|daily limit|per minute|\b(RPM|RPD|TPM)\b/i.test(msg)
  ) {
    return 'rate_limit';
  }

  if (
    status === 401 ||
    status === 403 ||
    /PERMISSION_DENIED|UNAUTHENTICATED/i.test(apiStatus) ||
    /API[_ ]?KEY[_ ]?(INVALID|SERVICE_BLOCKED)|API key not valid|API key expired|API key.*(blocked|suspended|leaked|revoked|disabled)|reported as leaked|key.*not.*valid/i.test(msg) ||
    (status === 400 && /api.?key|invalid.*key|permission|leaked|revoked/i.test(msg))
  ) {
    return 'invalid_key';
  }

  if (
    status === 404 ||
    /NOT_FOUND/i.test(apiStatus) ||
    /model.*not found|not supported for generateContent|is not available|unknown model|deprecated/i.test(msg)
  ) {
    return 'model_unsupported';
  }

  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /UNAVAILABLE|INTERNAL/i.test(apiStatus) ||
    /overloaded|unavailable|try again|fetch failed|network|ECONNRESET|ETIMEDOUT/i.test(msg)
  ) {
    return 'transient';
  }

  return 'other';
}

function mapGeminiError(err) {
  const kind = classifyGeminiError(err);
  if (kind === 'timeout') {
    return 'Hết thời gian chờ phản hồi từ Gemini. Hãy thử lại sau vài giây.';
  }
  if (kind === 'invalid_key') {
    return 'Mã Gemini API Key không hợp lệ hoặc đang bị khóa. Vui lòng kiểm tra lại trong Cài đặt.';
  }
  if (kind === 'rate_limit') {
    return 'Mã API đang chạm giới hạn lượt/phút hoặc hết lượt miễn phí trong ngày. Hãy thử lại sau 30 giây.';
  }
  if (kind === 'model_unsupported') {
    return 'Tài khoản này chưa hỗ trợ dòng AI đang chọn. Vui lòng thử lại hoặc đổi mã API khác.';
  }
  if (kind === 'transient') {
    return 'Máy chủ AI đang bận tạm thời, hãy thử lại sau 30 giây.';
  }
  return `Không thể kết nối Gemini: ${String(err?.message || 'Lỗi không xác định')}`;
}

async function discoverCandidateModels(apiKey, preferredModel = '') {
  const cacheKey = `${apiKey.slice(0, 12)}|${preferredModel || ''}`;
  const cached = modelCacheByKey.get(cacheKey);
  if (cached && Date.now() - cached.at < MODEL_CACHE_TTL_MS && cached.models.length) {
    return cached.models;
  }

  const url = `${GEMINI_BASE}/models?key=${encodeURIComponent(apiKey)}`;
  const data = await fetchJson(url, {}, 18000);
  const models = Array.isArray(data.models) ? data.models : [];
  const supported = models
    .filter(
      (m) =>
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes('generateContent') &&
        /gemini/i.test(m.name || '') &&
        !/tts|image|audio|embedding|aqa|robotics|computer-use|deep-research|veo|imagen/i.test(m.name || '')
    )
    .map((m) => (m.name || '').replace(/^models\//, ''));

  const ordered = [];
  const addIfSupported = (name) => {
    if (name && supported.includes(name) && !ordered.includes(name)) {
      ordered.push(name);
    }
  };

  if (preferredModel) addIfSupported(preferredModel);
  for (const name of PREFERRED_MODEL_ORDER) addIfSupported(name);
  for (const name of supported) {
    if (/flash/i.test(name) && !/exp/i.test(name)) addIfSupported(name);
  }
  for (const name of supported) addIfSupported(name);

  const finalList = ordered.length ? ordered.slice(0, 4) : [...DEFAULT_FALLBACK_MODELS];
  modelCacheByKey.set(cacheKey, { at: Date.now(), models: finalList });
  return finalList;
}

function buildQuickModelList(apiKey, preferredModel = '') {
  const cacheKey = `${apiKey.slice(0, 12)}|${preferredModel || ''}`;
  const cached = modelCacheByKey.get(cacheKey);
  if (cached && Date.now() - cached.at < MODEL_CACHE_TTL_MS && cached.models.length) {
    return { models: cached.models, discovered: true };
  }
  const list = [];
  if (preferredModel) list.push(preferredModel);
  for (const m of DEFAULT_FALLBACK_MODELS) {
    if (!list.includes(m)) list.push(m);
  }
  return { models: list, discovered: false };
}

function parseJsonResponse(text) {
  const cleaned = String(text || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

async function callGenerateContent(apiKey, model, payload, timeoutMs = 45000) {
  const url = `${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const data = await fetchJson(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    timeoutMs
  );
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.text || '').join('\n').trim();
  if (!text) {
    const finishReason = data?.candidates?.[0]?.finishReason || '';
    if (finishReason === 'SAFETY') {
      throw new Error('Nội dung bị bộ lọc an toàn chặn. Hãy diễn đạt lại câu hỏi.');
    }
    throw new Error('Gemini không trả về nội dung phản hồi.');
  }
  return text;
}

async function trySingleKeyWithModelFallback(apiKey, preferredModel, payload, timeoutMs = 45000) {
  const quick = buildQuickModelList(apiKey, preferredModel);
  let candidates = quick.models;
  let discoveredNow = quick.discovered;
  let lastErr = null;
  const tried = new Set();

  for (let pass = 0; pass < 2; pass++) {
    for (const model of candidates) {
      if (tried.has(model)) continue;
      tried.add(model);
      try {
        const text = await callGenerateContent(apiKey, model, payload, timeoutMs);
        const cacheKey = `${apiKey.slice(0, 12)}|${preferredModel || ''}`;
        if (!modelCacheByKey.has(cacheKey)) {
          modelCacheByKey.set(cacheKey, { at: Date.now(), models: [model, ...candidates.filter((m) => m !== model)] });
        }
        return { model, text };
      } catch (err) {
        lastErr = err;
        const kind = classifyGeminiError(err);
        if (kind === 'invalid_key' || kind === 'rate_limit') {
          throw err;
        }
        if (kind === 'model_unsupported' || kind === 'transient') {
          continue;
        }
        throw err;
      }
    }

    if (!discoveredNow && lastErr && classifyGeminiError(lastErr) === 'model_unsupported') {
      discoveredNow = true;
      try {
        candidates = await discoverCandidateModels(apiKey, preferredModel);
        continue;
      } catch (discErr) {
        throw discErr;
      }
    }
    break;
  }

  throw lastErr || new Error('Không thể nhận phản hồi từ Gemini.');
}

function buildRotationNotice(skipped, usedLineNum, isSharedPool = false) {
  if (isSharedPool || !skipped || !skipped.length) return '';
  const invalidLines = skipped.filter((s) => s.kind === 'invalid_key').map((s) => s.lineNum);
  const busyLines = skipped.filter((s) => s.kind === 'rate_limit' || s.kind === 'transient' || s.kind === 'timeout').map((s) => s.lineNum);

  if (invalidLines.length && busyLines.length) {
    return `Mã dòng số ${invalidLines.join(', ')} bị khóa/sai và dòng số ${busyLines.join(', ')} đang bận, đã tự chuyển sang mã dòng số ${usedLineNum}.`;
  }
  if (invalidLines.length) {
    return `Mã dòng số ${invalidLines.join(', ')} bị khóa/sai, đã tự chuyển sang mã dòng số ${usedLineNum}.`;
  }
  if (busyLines.length) {
    return `Mã dòng số ${busyLines.join(', ')} chạm giới hạn lượt, đã tự chuyển sang mã dòng số ${usedLineNum}.`;
  }
  return `Đã tự chuyển sang mã dòng số ${usedLineNum}.`;
}

function buildAllFailedError(skipped, totalKeys, lastErr, isSharedPool = false) {
  if (!skipped.length) {
    return new Error(mapGeminiError(lastErr));
  }
  const invalidLines = skipped.filter((s) => s.kind === 'invalid_key').map((s) => s.lineNum);
  const busyLines = skipped.filter((s) => s.kind === 'rate_limit' || s.kind === 'transient' || s.kind === 'timeout').map((s) => s.lineNum);

  if (isSharedPool) {
    if (busyLines.length > 0) {
      return new Error(
        'Hệ thống AI chung đang quá tải tạm thời (tất cả mã dự phòng đều đang bận hoặc chạm giới hạn lượt). Vui lòng thử lại sau 30 giây, hoặc dán mã Gemini cá nhân trong Cài đặt (⚙️) để dùng riêng nhé!'
      );
    }
    if (invalidLines.length === skipped.length) {
      return new Error(
        'Nguồn mã AI chung tạm thời không khả dụng. Vui lòng thử lại sau hoặc dán mã Gemini cá nhân trong Cài đặt (⚙️) để tiếp tục.'
      );
    }
    return new Error('Hệ thống AI chung đang bận tạm thời, vui lòng thử lại sau 30 giây.');
  }

  if (busyLines.length === skipped.length) {
    return new Error(
      totalKeys > 1
        ? 'Tất cả mã đang bận tạm thời hoặc chạm giới hạn lượt, hãy thử lại sau 30 giây.'
        : 'Mã đang bận tạm thời hoặc chạm giới hạn lượt, hãy thử lại sau 30 giây.'
    );
  }
  if (invalidLines.length === skipped.length) {
    return new Error(
      totalKeys > 1
        ? `Tất cả mã (dòng số ${invalidLines.join(', ')}) đều bị khóa hoặc không hợp lệ. Vui lòng kiểm tra lại trong Cài đặt.`
        : 'Mã dòng số 1 bị khóa hoặc không hợp lệ. Vui lòng kiểm tra lại trong Cài đặt.'
    );
  }
  if (invalidLines.length && busyLines.length) {
    return new Error(
      `Mã dòng số ${invalidLines.join(', ')} bị khóa/sai; các mã còn lại đang bận tạm thời, hãy thử lại sau 30 giây.`
    );
  }
  return new Error(mapGeminiError(lastErr));
}

async function executeWithKeyRotation({
  apiKeys,
  apiKey,
  activeKeyIndex = 0,
  preferredModel = '',
  payload,
  timeoutMs = 45000,
  isSharedPool = false,
}) {
  const keys = normalizeKeys(apiKeys && apiKeys.length ? apiKeys : apiKey);
  if (!keys.length) {
    throw new Error(
      isSharedPool
        ? 'Hệ thống AI chung chưa được kích hoạt mã kết nối. Bạn có thể dán mã Gemini cá nhân trong Cài đặt (⚙️) để dùng ngay.'
        : 'Bạn chưa nhập Gemini API Key trong mục Cài đặt (⚙️).'
    );
  }

  const startIdx = ((Number(activeKeyIndex) || 0) % keys.length + keys.length) % keys.length;
  const skipped = [];
  let lastErr = null;
  const perKeyTimeout = keys.length > 1 ? Math.min(timeoutMs, 18000) : timeoutMs;

  for (let offset = 0; offset < keys.length; offset++) {
    const idx = (startIdx + offset) % keys.length;
    const key = keys[idx];
    const lineNum = idx + 1;
    try {
      const { model, text } = await trySingleKeyWithModelFallback(key, preferredModel, payload, perKeyTimeout);
      return {
        text,
        model,
        usedKeyIndex: idx,
        totalKeys: keys.length,
        notice: buildRotationNotice(skipped, lineNum, isSharedPool),
        skipped,
      };
    } catch (err) {
      lastErr = err;
      const kind = classifyGeminiError(err);
      skipped.push({ lineNum, kind, message: String(err?.message || '') });
      // Continue rotating to next key for invalid_key, rate_limit, transient, timeout, model_unsupported
      if (kind === 'other' && keys.length === 1) {
        break;
      }
    }
  }

  throw buildAllFailedError(skipped, keys.length, lastErr, isSharedPool);
}

function buildSeasonContextSummary({ gameData, comps, unitStats, itemStats, patchReport, mistakes } = {}) {
  const lines = [];
  const setName = gameData?.setName || 'Đấu Trường Chân Lý (mùa hiện tại)';
  const patch = patchReport?.patch || gameData?.patch || 'mới nhất';
  lines.push(`=== DỮ LIỆU MÙA GIẢI HIỆN TẠI ===`);
  lines.push(`- Mùa giải: ${setName} | Phiên bản bản vá: ${patch}`);

  if (patchReport?.synced) {
    const styles = patchReport.metaPace?.styles || {};
    const paceParts = [];
    if (styles.reroll?.sharePct !== undefined) paceParts.push(`Reroll ${styles.reroll.sharePct}% (AVP ${styles.reroll.avgAvp ?? '?'})`);
    if (styles.fast8?.sharePct !== undefined) paceParts.push(`Fast 8 ${styles.fast8.sharePct}% (AVP ${styles.fast8.avgAvp ?? '?'})`);
    if (styles.fast9?.sharePct !== undefined) paceParts.push(`Fast 9 ${styles.fast9.sharePct}% (AVP ${styles.fast9.avgAvp ?? '?'})`);
    if (paceParts.length) {
      lines.push(`- Nhịp độ Meta hiện tại: ${paceParts.join(' | ')}`);
    }
    if (patchReport.aiSummary?.metaStyle) {
      lines.push(`- Xu hướng bản vá: ${patchReport.aiSummary.metaStyle} — ${patchReport.aiSummary.metaSummary || ''}`);
    }
  }

  const champMap = new Map((gameData?.champions || []).map((c) => [c.apiName, c]));
  const itemMap = new Map(
    [
      ...(gameData?.components || []),
      ...(gameData?.completedItems || []),
      ...(gameData?.emblems || []),
      ...(gameData?.artifacts || []),
      ...(gameData?.radiantItems || []),
    ].map((i) => [i.apiName, i])
  );

  const compList = Array.isArray(comps) ? comps : [];
  if (compList.length) {
    const sorted = [...compList].sort((a, b) => {
      const sA = Number(a?.rankScore ?? a?.metaStats?.rankScore) || 0;
      const sB = Number(b?.rankScore ?? b?.metaStats?.rankScore) || 0;
      if (sB !== sA) return sB - sA;
      const avpA = Number(a?.metaStats?.avp ?? a?.metaStats?.avgPlacement) || 9;
      const avpB = Number(b?.metaStats?.avp ?? b?.metaStats?.avgPlacement) || 9;
      return avpA - avpB;
    });
    lines.push(`\n=== TOP ĐỘI HÌNH META MẠNH TRONG APP ===`);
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
      const src = !hasReal && c.source === 'TFTAcademy' ? 'TFT Academy' : '';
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
      lines.push(`\n=== TƯỚNG NỔI BẬT BẢN NÀY ===`);
      if (topHigh.length) lines.push(`- Tướng 4-5+ vàng mạnh: ${topHigh.join(', ')}`);
      if (topLow.length) lines.push(`- Tướng 1-3 vàng giữ máu / reroll mạnh: ${topLow.join(', ')}`);
    }
  } else if (gameData?.champions?.length) {
    const highChamps = gameData.champions
      .filter((c) => Number(c.cost) >= 4)
      .slice(0, 14)
      .map((c) => `${c.name} (${c.cost}v: ${(c.traits || []).join('/')})`);
    if (highChamps.length) {
      lines.push(`\n=== MỘT SỐ TƯỚNG 4-5 VÀNG MÙA NÀY ===`);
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
      lines.push(`\n=== TRANG BỊ & ẤN NỔI BẬT ===`);
      if (completedTop.length) lines.push(`- Trang bị mạnh: ${completedTop.join(', ')}`);
      if (emblemTop.length) lines.push(`- Ấn mạnh: ${emblemTop.join(', ')}`);
    }
  }

  const pinnedRules = Array.isArray(mistakes?.pinnedRules) ? mistakes.pinnedRules.filter(Boolean).slice(0, 5) : [];
  if (pinnedRules.length) {
    lines.push(`\n=== LUẬT CHỐNG NGU NGƯỜI CHƠI ĐANG GHIM ===`);
    for (const r of pinnedRules) lines.push(`- ${r}`);
  }

  return lines.join('\n');
}

async function testConnection(apiKeysOrKey, preferredModel = '', activeKeyIndex = 0, isSharedPool = false) {
  const keys = normalizeKeys(apiKeysOrKey);
  if (!keys.length) {
    return {
      ok: false,
      message: isSharedPool
        ? 'Hệ thống AI chung chưa được kích hoạt mã kết nối. Bạn có thể dán mã cá nhân trong Cài đặt.'
        : 'Bạn chưa nhập Gemini API Key.',
    };
  }
  try {
    const res = await executeWithKeyRotation({
      apiKeys: keys,
      activeKeyIndex,
      preferredModel,
      isSharedPool,
      payload: {
        contents: [{ role: 'user', parts: [{ text: 'Trả lời đúng 1 chữ: OK' }] }],
        generationConfig: { maxOutputTokens: 16, temperature: 0 },
      },
      timeoutMs: 25000,
    });
    const keyLabel =
      !isSharedPool && keys.length > 1 ? ` (đang dùng mã dòng số ${res.usedKeyIndex + 1}/${keys.length})` : '';
    const noticePart = res.notice ? ` ${res.notice}` : '';
    return {
      ok: true,
      model: res.model,
      usedKeyIndex: res.usedKeyIndex,
      totalKeys: keys.length,
      notice: res.notice,
      message: isSharedPool
        ? 'Kết nối hệ thống AI chung thành công! Sẵn sàng tư vấn.'
        : `Kết nối Gemini thành công${keyLabel}! Sẵn sàng tư vấn.${noticePart}`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err?.message || mapGeminiError(err),
    };
  }
}

async function chatWithCoach({
  apiKeys,
  apiKey,
  activeKeyIndex = 0,
  preferredModel = '',
  history = [],
  message = '',
  seasonContext = '',
  isSharedPool = false,
}) {
  const cleanMsg = String(message || '').trim();
  if (!cleanMsg) {
    throw new Error('Vui lòng nhập câu hỏi trước khi gửi.');
  }

  const contents = [];
  const recent = Array.isArray(history) ? history.slice(-18) : [];
  for (const item of recent) {
    if (!item || (item.role !== 'user' && item.role !== 'model')) continue;
    const txt = String(item.text || '').trim();
    if (!txt) continue;
    // Merge consecutive same-role messages to keep valid Gemini turn structure
    if (contents.length && contents[contents.length - 1].role === item.role) {
      contents[contents.length - 1].parts[0].text += `\n${txt}`;
    } else {
      contents.push({ role: item.role, parts: [{ text: txt }] });
    }
  }
  // Ensure history doesn't end with duplicate of current user message
  if (contents.length && contents[contents.length - 1].role === 'user') {
    contents[contents.length - 1].parts[0].text += `\n${cleanMsg}`;
  } else {
    contents.push({ role: 'user', parts: [{ text: cleanMsg }] });
  }

  const systemText = [
    'Bạn là Trợ lý Chat AI tư vấn Đấu Trường Chân Lý (TFT) trình độ Thách Đấu tích hợp sẵn trong ứng dụng TFT FLEX.',
    'Phong cách trả lời:',
    '- Giao tiếp 100% tiếng Việt tự nhiên, đúng ngôn ngữ cộng đồng ĐTCL Việt Nam (slam đồ, roll, eco, tempo, scout, giữ máu, chốt bài, xoay bài, bài reroll, fast 8/9).',
    '- Ngắn gọn, thực chiến, chia ý rõ ràng bằng gạch đầu dòng, đi thẳng vào cách chơi và quyết định ngay trong trận.',
    '- Bám sát TUYỆT ĐỐI dữ liệu mùa giải, phiên bản bản vá, đội hình meta, tướng và trang bị hiện tại được cung cấp bên dưới. Không bịa tướng hoặc tộc hệ của mùa cũ.',
    '- Nếu người chơi hỏi chung chung (ví dụ "Đầu game ra đồ này xoay bài gì?" mà chưa nêu rõ mảnh đồ), hãy nêu nhanh 3 hướng chốt bài phổ biến nhất theo mảnh đồ Công (Kiếm/Cung), Phép (Gậy/Nước Mắt), và Thủ (Giáp/Đai) của bản hiện tại, rồi gợi ý người chơi gõ tên mảnh đồ cụ thể để chốt chuẩn hơn.',
    '',
    seasonContext || '(Chưa có dữ liệu mùa giải chi tiết — hãy tư vấn theo nguyên lý thực chiến ĐTCL.)',
  ].join('\n');

  const res = await executeWithKeyRotation({
    apiKeys,
    apiKey,
    activeKeyIndex,
    preferredModel,
    isSharedPool,
    payload: {
      systemInstruction: {
        parts: [{ text: systemText }],
      },
      contents,
      generationConfig: {
        temperature: 0.55,
        maxOutputTokens: 1024,
      },
    },
    timeoutMs: 45000,
  });

  return {
    reply: res.text,
    model: res.model,
    usedKeyIndex: res.usedKeyIndex,
    totalKeys: res.totalKeys,
    notice: res.notice,
  };
}

async function analyzeBot4Match({
  apiKeys,
  apiKey,
  activeKeyIndex = 0,
  preferredModel,
  match,
  description,
  imagesBase64,
  errorTags,
  gameContext,
  isSharedPool = false,
}) {
  const tagList = (errorTags || []).map((t) => `- [${t.phase}] ${t.label}`).join('\n') || '- Chưa chọn thẻ lỗi cụ thể';
  const augText = (match.augments || []).filter(Boolean).join(', ') || 'Chưa ghi nhận';
  const mr = match.matchReview;
  const reviewSummary = mr
    ? [
        `- Đánh giá 3 giai đoạn: Đầu trận (${mr.early?.grade || '?'}: ${mr.early?.comment || ''}) | Giữa trận (${mr.mid?.grade || '?'}: ${mr.mid?.comment || ''}) | Cuối trận (${mr.late?.grade || '?'}: ${mr.late?.comment || ''})`,
        `- Tempo Roll: ${mr.tempo?.statusLabel || '?'} (Nhịp ${mr.tempo?.effectiveType || '?'}, chuẩn ${mr.tempo?.benchmarkStage || '?'}, thực tế roll ở ${mr.tempo?.actualStage || '?'})`,
        `- Tối ưu trang bị: ${mr.items?.scorePct !== null && mr.items?.scorePct !== undefined ? `${mr.items.scorePct}%` : 'Chưa chấm'} (${mr.items?.comment || ''})`,
      ].join('\n')
    : '';

  const rd = match.riotData;
  const riotBoardSummary = rd
    ? [
        `- Dữ liệu thật từ Riot: Cấp cuối ${rd.level} | Dừng ở vòng ${rd.lastRoundLabel || '?'} | Vàng dư lúc chết: ${rd.goldLeft}v | Loại ${rd.playersEliminated || 0} nhà`,
        `- Tộc/hệ kích hoạt: ${(rd.traits || []).map((t) => `${t.numUnits} ${t.name}`).join(', ') || 'Không rõ'}`,
        `- Đội hình cuối trận: ${(rd.units || [])
          .map((u) => `${u.name} ${u.tier}★ (${(u.items || []).map((i) => i.name).join(', ') || 'không đồ'})`)
          .join(' | ')}`,
      ].join('\n')
    : '';

  const promptText = [
    `Bối cảnh phiên bản game hiện tại: ${gameContext?.setName || 'TFT hiện tại'} (Bản vá ${gameContext?.patch || 'mới nhất'}).`,
    `Thông tin trận đấu vừa out top:`,
    `- Thứ hạng: Top ${match.rank}`,
    `- Chế độ: ${match.mode || 'Rank'}`,
    `- Đội hình đã chơi: ${match.compName || 'Không rõ'}`,
    `- 3 Lõi nâng cấp: ${augText}`,
    ...(riotBoardSummary ? [riotBoardSummary] : []),
    ...(reviewSummary ? [reviewSummary] : []),
    `- Các lỗi người chơi tự nhận diện:\n${tagList}`,
    `- Mô tả chi tiết tình huống từ người chơi: ${description || 'Không có mô tả thêm (hãy phân tích dựa trên ảnh chụp và các lỗi đã chọn).'}`,
    ``,
    `YÊU CẦU: Trả về đúng 1 object JSON hợp lệ (không thêm chữ bên ngoài) với đúng 3 trường bằng tiếng Việt súc tích, đúng ngôn ngữ cộng đồng TFT Việt Nam (slam đồ, roll, eco, tempo, scout, giữ máu, out top):`,
    `{`,
    `  "turningPoint": "Mô tả chính xác bước ngoặt sai lầm chí mạng trong trận này (2-3 câu ngắn, đi thẳng vào vấn đề).",`,
    `  "mitigation": "Phương án giảm thiểu rủi ro tối ưu nếu gặp lại tình huống này (2-3 ý hành động rõ ràng).",`,
    `  "rule": "Đúng 1 câu Luật Chống Ngu cực kỳ súc tích dưới 18 chữ để người chơi ghim lên đầu màn hình."`,
    `}`,
  ].join('\n');

  const parts = [{ text: promptText }];
  for (const img of imagesBase64 || []) {
    if (img?.data && img?.mimeType) {
      parts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: img.data,
        },
      });
    }
  }

  const res = await executeWithKeyRotation({
    apiKeys,
    apiKey,
    activeKeyIndex,
    preferredModel,
    isSharedPool,
    payload: {
      systemInstruction: {
        parts: [
          {
            text: 'Bạn là huấn luyện viên Đấu Trường Chân Lý (TFT) trình độ Thách Đấu chuyên phân tích mổ băng cho người chơi bán chuyên. Nói thẳng, ngắn gọn, thực chiến, không lan man.',
          },
        ],
      },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: 'application/json',
      },
    },
    timeoutMs: 60000,
  });

  const parsed = parseJsonResponse(res.text);
  return {
    model: res.model,
    usedKeyIndex: res.usedKeyIndex,
    notice: res.notice,
    turningPoint: String(parsed.turningPoint || '').trim(),
    mitigation: String(parsed.mitigation || '').trim(),
    rule: String(parsed.rule || '').trim(),
  };
}

async function summarizeLast10Bot4({
  apiKeys,
  apiKey,
  activeKeyIndex = 0,
  preferredModel,
  matches,
  allErrorTags,
  gameContext,
  isSharedPool = false,
}) {
  if (!matches || matches.length === 0) {
    throw new Error('Chưa có trận Bot 4 nào trong lịch sử để tổng hợp.');
  }
  const tagById = new Map((allErrorTags || []).map((t) => [t.id, `[${t.phase}] ${t.label}`]));

  const lines = matches.slice(0, 10).map((m, idx) => {
    const tags = (m.errorTagIds || []).map((id) => tagById.get(id) || id).join(', ') || 'Không gắn thẻ';
    const augs = (m.augments || []).filter(Boolean).join(', ') || 'Không rõ';
    return `Trận ${idx + 1}: Top ${m.rank} | ${m.mode || 'Rank'} | Bài: ${m.compName || 'Không rõ'} | Lõi: ${augs} | Lỗi: ${tags} | Ghi chú: ${m.description || '-'} | Phân tích trước đó: ${m.aiAnalysis?.turningPoint || '-'}`;
  });

  const promptText = [
    `Bối cảnh: ${gameContext?.setName || 'TFT'} (Bản vá ${gameContext?.patch || 'mới nhất'}).`,
    `Dưới đây là ${Math.min(matches.length, 10)} trận Bot 4 (Top 6-8) gần nhất của người chơi:`,
    lines.join('\n'),
    ``,
    `Hãy tổng hợp và trả về đúng 1 object JSON hợp lệ bằng tiếng Việt tự nhiên theo cộng đồng TFT:`,
    `{`,
    `  "topBadHabit": "Chỉ rõ 1 thói quen xấu lặp lại nhiều nhất gây mất điểm kèm dẫn chứng ngắn gọn (2-3 câu).",`,
    `  "principles": [`,
    `    "Nguyên tắc vàng 1 cần sửa ngay trong buổi chơi tới (ngắn gọn dưới 20 chữ)",`,
    `    "Nguyên tắc vàng 2 cần sửa ngay trong buổi chơi tới (ngắn gọn dưới 20 chữ)",`,
    `    "Nguyên tắc vàng 3 cần sửa ngay trong buổi chơi tới (ngắn gọn dưới 20 chữ)"`,
    `  ]`,
    `}`,
  ].join('\n');

  const res = await executeWithKeyRotation({
    apiKeys,
    apiKey,
    activeKeyIndex,
    preferredModel,
    isSharedPool,
    payload: {
      systemInstruction: {
        parts: [
          {
            text: 'Bạn là huấn luyện viên TFT chuyên nghiệp đang tổng hợp chuỗi trận out top của học viên bán chuyên để sửa dứt điểm thói quen xấu.',
          },
        ],
      },
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: 'application/json',
      },
    },
    timeoutMs: 60000,
  });

  const parsed = parseJsonResponse(res.text);
  return {
    model: res.model,
    usedKeyIndex: res.usedKeyIndex,
    notice: res.notice,
    topBadHabit: String(parsed.topBadHabit || '').trim(),
    principles: Array.isArray(parsed.principles) ? parsed.principles.slice(0, 3).map((p) => String(p).trim()) : [],
  };
}

async function analyzePatchNotes({
  apiKeys,
  apiKey,
  activeKeyIndex = 0,
  preferredModel,
  patchNotesText,
  patchTitle,
  liveReport,
  gameContext,
  isSharedPool = false,
}) {
  const styles = liveReport?.metaPace?.styles || {};
  const champs = liveReport?.topChampions || {};
  const rising = liveReport?.risingComps || [];

  const statsSummary = [
    `- Số liệu thực tế (${Number(liveReport?.totalGames || 0).toLocaleString('vi-VN')} trận):`,
    `  + Reroll: ${styles.reroll?.sharePct ?? '?'}% lượt chơi, AVP ${styles.reroll?.avgAvp ?? '?'}, Top4 ${styles.reroll?.top4Rate ?? '?'}%`,
    `  + Fast 8: ${styles.fast8?.sharePct ?? '?'}% lượt chơi, AVP ${styles.fast8?.avgAvp ?? '?'}, Top4 ${styles.fast8?.top4Rate ?? '?'}%`,
    `  + Fast 9: ${styles.fast9?.sharePct ?? '?'}% lượt chơi, AVP ${styles.fast9?.avgAvp ?? '?'}, Top4 ${styles.fast9?.top4Rate ?? '?'}%`,
    `- Tướng 1-3 vàng nổi bật: ${(champs.rerollStars || []).map((c) => `${c.name} (${c.avp})`).join(', ') || 'Không rõ'}`,
    `- Tướng 4 vàng nổi bật: ${(champs.fourCostStars || []).map((c) => `${c.name} (${c.avp})`).join(', ') || 'Không rõ'}`,
    `- Tướng 5-7 vàng nổi bật: ${(champs.fiveCostStars || []).map((c) => `${c.name} (${c.avp})`).join(', ') || 'Không rõ'}`,
    `- Các bài đang nổi lên: ${rising.map((r) => `${r.name} (AVP ${r.avp}, xu hướng ${r.diffPlace >= 0 ? '+' : ''}${r.diffPlace})`).join(' | ') || 'Không rõ'}`,
  ].join('\n');

  const notesClip = String(patchNotesText || '').trim().slice(0, 12000);
  const promptText = [
    `Bối cảnh: ${gameContext?.setName || 'TFT'} (Bản vá ${liveReport?.patch || gameContext?.patch || 'mới nhất'}).`,
    `Tiêu đề ghi chú bản cập nhật: ${patchTitle || 'Ghi chú bản cập nhật ĐTCL'}`,
    ``,
    `DỮ LIỆU THỐNG KÊ THỰC TẾ:`,
    statsSummary,
    ``,
    notesClip
      ? `NỘI DUNG GHI CHÚ BẢN CẬP NHẬT:\n${notesClip}`
      : `Không có văn bản ghi chú đính kèm thêm — hãy tổng hợp dựa trên số liệu thống kê thực tế ở trên.`,
    ``,
    `YÊU CẦU: Phân tích bản cập nhật và trả về đúng 1 object JSON hợp lệ bằng tiếng Việt tự nhiên theo cộng đồng TFT Việt Nam (dễ hiểu, thực chiến, ngắn gọn, dùng thuật ngữ quen thuộc như Reroll, Fast 8, Fast 9, slam đồ, giữ máu, chốt bài):`,
    `{`,
    `  "metaStyle": "Chọn 1 nhãn ngắn: Fast 8/9 chủ đạo | Reroll chủ đạo | Cân bằng Reroll & Fast 8/9",`,
    `  "metaSummary": "Giải thích ngắn gọn 2-3 câu vì sao bản này chơi Reroll hay Fast 8/9 hiệu quả hơn.",`,
    `  "buffedHighlights": ["3 đến 5 gạch đầu dòng về tướng/tộc hệ mạnh nhất hoặc được tăng sức mạnh rõ rệt trong bản này"],`,
    `  "nerfedWarnings": ["2 đến 4 gạch đầu dòng về tướng/bài yếu đi hoặc cần cẩn trọng khi đánh"],`,
    `  "risingCompsTakeaways": ["3 đến 4 gạch đầu dòng về các bài đang nổi lên sau update và điều kiện chốt"],`,
    `  "climbTips": ["Đúng 3 mẹo leo rank cực gọn (mỗi câu dưới 18 chữ để người chơi ghim lên đầu màn hình)"]`,
    `}`,
  ].join('\n');

  const res = await executeWithKeyRotation({
    apiKeys,
    apiKey,
    activeKeyIndex,
    preferredModel,
    isSharedPool,
    payload: {
      systemInstruction: {
        parts: [
          {
            text: 'Bạn là huấn luyện viên Đấu Trường Chân Lý trình độ Thách Đấu chuyên đọc bản vá và tổng hợp xu hướng meta cho người chơi leo rank.',
          },
        ],
      },
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      generationConfig: {
        temperature: 0.35,
        responseMimeType: 'application/json',
      },
    },
    timeoutMs: 60000,
  });

  const parsed = parseJsonResponse(res.text);
  const cleanArr = (arr, limit) =>
    Array.isArray(arr) ? arr.slice(0, limit).map((x) => String(x || '').trim()).filter(Boolean) : [];

  return {
    model: res.model,
    usedKeyIndex: res.usedKeyIndex,
    notice: res.notice,
    metaStyle: String(parsed.metaStyle || 'Cân bằng Reroll & Fast 8/9').trim(),
    metaSummary: String(parsed.metaSummary || '').trim(),
    buffedHighlights: cleanArr(parsed.buffedHighlights, 5),
    nerfedWarnings: cleanArr(parsed.nerfedWarnings, 4),
    risingCompsTakeaways: cleanArr(parsed.risingCompsTakeaways, 4),
    climbTips: cleanArr(parsed.climbTips, 3),
  };
}

module.exports = {
  normalizeKeys,
  classifyGeminiError,
  mapGeminiError,
  executeWithKeyRotation,
  buildSeasonContextSummary,
  testConnection,
  chatWithCoach,
  analyzeBot4Match,
  summarizeLast10Bot4,
  analyzePatchNotes,
};
