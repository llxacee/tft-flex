(function () {
  const params = new URLSearchParams(window.location.search);
  const host = window.location.hostname || '';
  const isLocalHost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    /^192\.168\./.test(host) ||
    /^10\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host);

  const IS_WEB_MODE = params.get('webmode') === '1' || !isLocalHost;
  const VERCEL_API_ORIGIN = 'https://tft-race-vn.vercel.app';
  const IS_VERCEL_HOST = /(^|\.)vercel\.app$/i.test(host);

  function resolveRemoteApiUrl(url) {
    const raw = String(url || '');
    if (!raw || /^https?:\/\//i.test(raw)) return raw;
    if (IS_WEB_MODE && !IS_VERCEL_HOST && raw.startsWith('/api/')) {
      return `${VERCEL_API_ORIGIN}${raw}`;
    }
    return raw;
  }

  const PREFIX = 'tft_flex_v1_';
  const KEYS = {
    userComps: PREFIX + 'user_comps',
    deletedMetaIds: PREFIX + 'deleted_meta_ids',
    metaCache: PREFIX + 'meta_cache',
    metaMeta: PREFIX + 'meta_cache_meta',
    tiers: PREFIX + 'tiers',
    matches: PREFIX + 'matches',
    mistakes: PREFIX + 'mistakes',
    settings: PREFIX + 'settings',
    secrets: PREFIX + 'secrets',
    chatHistory: PREFIX + 'chat_history',
    patchAi: PREFIX + 'patch_ai',
    challengerTrack: PREFIX + 'challenger_track',
    liveState: PREFIX + 'live_state',
    hudState: PREFIX + 'hud_state',
  };

  const DEFAULT_ERROR_TAGS = [
    {
      id: 'e_early_roll',
      phase: 'Đầu game',
      label: 'Xả tiền quá sớm',
      mitigation:
        'Chỉ roll trước 3-2 nếu đang chuỗi thua sâu cần ổn định cặp đôi ở vòng 2, tuyệt đối không đốt sạch lợi tức khi chưa đủ điều kiện chốt bài.',
    },
    {
      id: 'e_no_slam',
      phase: 'Đầu game',
      label: 'Không slam đồ sớm',
      mitigation:
        'Ghép ngay món đa dụng (Giáp Lửa, Thú Tượng, Nỏ Sét, Cuồng Đao, Bùa Đỏ) trước vòng 2-5 để giữ máu và ép nhịp lobby.',
    },
    {
      id: 'e_bad_aug',
      phase: 'Đầu game',
      label: 'Chọn sai lõi',
      mitigation:
        'Đọc kỹ mảnh đồ đang có và số nhà tranh bài trước khi chốt lõi ở 2-1; ưu tiên lõi kinh tế khi form yếu và lõi combat khi đã đủ khung.',
    },
    {
      id: 'e_weak_board',
      phase: 'Đầu game',
      label: 'Giữ máu quá yếu / không nâng khung',
      mitigation:
        'Mua đủ tướng 1-2 vàng 2 sao giữ máu ở vòng 2, giữ cặp trên hàng chờ thay vì cố giữ mốc 10 vàng sớm mà mất quá nhiều máu.',
    },
    {
      id: 'e_late_roll',
      phase: 'Giữa game',
      label: 'Roll muộn so với tempo lobby',
      mitigation:
        'Kiểm tra lượng máu và sức mạnh các nhà ở 3-2 và 4-1; nếu cả lobby xả tiền ở 4-1 thì phải roll ngay vòng đó để không hết tướng trong bể.',
    },
    {
      id: 'e_contested',
      phase: 'Giữa game',
      label: 'Cố chấp bài bị tranh',
      mitigation:
        'Soi hết 7 nhà ở 3-2 và 4-1; nếu có từ 2 nhà trở lên trùng chủ lực mà chưa ra sớm thì xoay sang bài Anti-Meta hoặc chủ lực phụ dùng chung đồ.',
    },
    {
      id: 'e_late_pivot',
      phase: 'Giữa game',
      label: 'Chuyển bài quá trễ',
      mitigation:
        'Chuẩn bị sẵn 1-2 phương án chuyển bài trước vòng 4-1 để khi roll không ra bài chính là xoay khung ngay trong 1 vòng.',
    },
    {
      id: 'e_eco_crash',
      phase: 'Giữa game',
      label: 'Kinh tế vỡ ở vòng 3',
      mitigation:
        'Không mua tướng linh tinh làm rớt mốc 30-40-50 vàng ở vòng 3 trừ khi máu tụt xuống mức báo động.',
    },
    {
      id: 'e_bad_pos',
      phase: 'Cuối game',
      label: 'Xếp bài thua combat cuối',
      mitigation:
        '5 giây cuối mỗi vòng đấu luôn soi nhà đối thủ mạnh nhất để né khống chế diện rộng và đảo góc chủ lực.',
    },
    {
      id: 'e_no_scout',
      phase: 'Cuối game',
      label: 'Không scout nhà đối thủ',
      mitigation:
        'Tập thói quen đảo màn hình soi 7 nhà giữa mỗi vòng chuẩn bị để biết nhà nào sắp lên cấp và đổi hướng xếp bài.',
    },
    {
      id: 'e_greedy_lvl',
      phase: 'Cuối game',
      label: 'Tham lên cấp thay vì roll ổn định',
      mitigation:
        'Khi máu xuống dưới 35, ưu tiên roll nâng 2 sao toàn bộ khung trước khi nghĩ đến việc lên cấp 9.',
    },
    {
      id: 'e_wrong_items',
      phase: 'Cuối game',
      label: 'Chia đồ sai chủ lực',
      mitigation:
        'Dồn đủ 3 món chuẩn cho 1 chủ lực chính và 1 chống chịu chính thay vì rải mỗi tướng 1 món lẻ.',
    },
    {
      id: 'e_tilt_roll',
      phase: 'Tâm lý',
      label: 'Cay cú xả cạn tiền (Tilt roll)',
      mitigation:
        'Sau một pha thua đau hoặc bị cướp tướng, hít thở 5 giây và giữ đúng kế hoạch mốc vàng, tuyệt đối không bấm roll vô thức.',
    },
    {
      id: 'e_unfocused',
      phase: 'Tâm lý',
      label: 'Mất tập trung / quên đổi vị trí',
      mitigation:
        'Tắt thông báo gây xao nhãng khi vào top 4, chỉ tập trung quan sát vị trí các nhà còn lại ở những vòng quyết định.',
    },
    {
      id: 'e_autopilot',
      phase: 'Tâm lý',
      label: 'Đánh theo cảm tính thay vì đọc lobby',
      mitigation:
        'Mỗi đầu vòng quái tự hỏi 2 câu: Mình đang mạnh hay yếu hơn lobby? Cần giữ tiền hay đẩy cấp?',
    },
  ];

  const DEFAULT_PINNED_RULES = [
    'Luôn soi đủ 7 nhà ở 3-2 và 4-1 trước khi chốt bài.',
    'Đừng giữ 50 vàng nếu đang mất máu quá nhanh ở vòng 3.',
  ];

  function readStore(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function writeStore(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      if (err && (err.name === 'QuotaExceededError' || err.code === 22)) {
        throw new Error('Bộ nhớ trình duyệt đã đầy (thường do lưu quá nhiều ảnh). Hãy xóa bớt ảnh trận cũ hoặc tải sao lưu!');
      }
      throw err;
    }
  }

  function maskApiKey(key) {
    if (!key || typeof key !== 'string') return '';
    const trimmed = key.trim();
    if (trimmed.length <= 8) return '••••••••';
    return `${trimmed.slice(0, 4)}••••••••••••${trimmed.slice(-4)}`;
  }

  function getSettingsRaw() {
    const raw = readStore(KEYS.settings, {}) || {};
    return {
      samplesDismissed: Boolean(raw.samplesDismissed),
      preferredModel: raw.preferredModel || '',
      riotId: raw.riotId || '',
      riotRegion: raw.riotRegion || 'VN2',
      riotProfile: raw.riotProfile || null,
    };
  }

  function saveSettingsRaw(patch) {
    const next = { ...getSettingsRaw(), ...patch };
    writeStore(KEYS.settings, next);
    return next;
  }

  function parseApiKeyList(input) {
    let rawItems = [];
    if (Array.isArray(input)) {
      rawItems = input;
    } else if (typeof input === 'string') {
      rawItems = input.split(/[\r\n,;]+/);
    }
    const seen = new Set();
    const out = [];
    for (const item of rawItems) {
      const clean = String(item || '').trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
    }
    return out;
  }

  function getSecretsRaw() {
    const raw = readStore(KEYS.secrets, {}) || {};
    const keys = Array.isArray(raw.geminiApiKeys) && raw.geminiApiKeys.length
      ? parseApiKeyList(raw.geminiApiKeys)
      : parseApiKeyList(raw.geminiApiKey || '');
    let activeIdx = Number.isInteger(raw.activeGeminiKeyIndex) ? raw.activeGeminiKeyIndex : 0;
    if (keys.length === 0) activeIdx = 0;
    else if (activeIdx < 0 || activeIdx >= keys.length) activeIdx = 0;
    return {
      geminiApiKey: keys[activeIdx] || '',
      geminiApiKeys: keys,
      activeGeminiKeyIndex: activeIdx,
      riotApiKey: String(raw.riotApiKey || '').trim(),
    };
  }

  function saveSecretsRaw(patch) {
    const current = getSecretsRaw();
    let nextKeys = current.geminiApiKeys;
    let nextActiveIdx = current.activeGeminiKeyIndex;

    if (patch.geminiApiKeys !== undefined) {
      nextKeys = parseApiKeyList(patch.geminiApiKeys);
      nextActiveIdx = 0;
    } else if (typeof patch.geminiApiKey === 'string') {
      nextKeys = parseApiKeyList(patch.geminiApiKey);
      nextActiveIdx = 0;
    }

    if (Number.isInteger(patch.activeGeminiKeyIndex) && nextKeys.length > 0) {
      nextActiveIdx = ((patch.activeGeminiKeyIndex % nextKeys.length) + nextKeys.length) % nextKeys.length;
    } else if (nextKeys.length === 0) {
      nextActiveIdx = 0;
    } else if (nextActiveIdx >= nextKeys.length) {
      nextActiveIdx = 0;
    }

    const nextRiotKey =
      typeof patch.riotApiKey === 'string' ? patch.riotApiKey.trim() : current.riotApiKey;

    const next = {
      geminiApiKey: nextKeys[nextActiveIdx] || '',
      geminiApiKeys: nextKeys,
      activeGeminiKeyIndex: nextActiveIdx,
      riotApiKey: nextRiotKey,
    };
    writeStore(KEYS.secrets, next);
    return next;
  }

  function buildPublicSettings() {
    const settings = getSettingsRaw();
    const secrets = getSecretsRaw();
    const keys = secrets.geminiApiKeys || [];
    const activeIdx = secrets.activeGeminiKeyIndex || 0;
    return {
      ...settings,
      hasGeminiKey: keys.length > 0,
      geminiKeyCount: keys.length,
      activeGeminiKeyIndex: activeIdx,
      maskedGeminiKey: keys[activeIdx] ? maskApiKey(keys[activeIdx]) : '',
      maskedGeminiKeys: keys.map((k) => maskApiKey(k)),
      hasRiotKey: Boolean(secrets.riotApiKey && secrets.riotApiKey.trim()),
      maskedRiotKey: maskApiKey(secrets.riotApiKey),
    };
  }

  function getChatHistoryLocal() {
    const raw = readStore(KEYS.chatHistory, { messages: [], updatedAt: null });
    const messages = Array.isArray(raw?.messages)
      ? raw.messages
          .filter((m) => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string' && m.text.trim())
          .slice(-80)
      : [];
    return {
      messages,
      updatedAt: raw?.updatedAt || null,
    };
  }

  function saveChatHistoryLocal(messages) {
    const next = {
      messages: Array.isArray(messages) ? messages.slice(-80) : [],
      updatedAt: new Date().toISOString(),
    };
    writeStore(KEYS.chatHistory, next);
    return next;
  }

  function clearChatHistoryLocal() {
    const next = { messages: [], updatedAt: new Date().toISOString() };
    writeStore(KEYS.chatHistory, next);
    return next;
  }

  // Direct browser Gemini REST client with key rotation (works 100% on static Cloudflare Pages / Vercel)
  const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
  const WEB_PREFERRED_MODELS = [
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-flash-latest',
    'gemini-2.5-flash-lite',
    'gemini-3-flash-preview',
    'gemini-2.5-pro',
  ];
  const WEB_DEFAULT_FALLBACK_MODELS = [
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-flash-latest',
    'gemini-2.5-flash-lite',
  ];
  const webModelCache = new Map();

  async function webFetchGeminiJson(url, options = {}, timeoutMs = 45000) {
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

  function classifyWebGeminiError(err) {
    const msg = String(err?.message || '');
    const status = Number(err?.status) || 0;
    const apiStatus = String(err?.apiStatus || '');
    if (err?.name === 'AbortError') return 'timeout';
    if (
      status === 429 ||
      /RESOURCE_EXHAUSTED/i.test(apiStatus) ||
      /quota|rate.?limit|resource.?exhausted|too many requests|exceeded.*limit/i.test(msg)
    ) {
      return 'rate_limit';
    }
    if (
      status === 401 ||
      status === 403 ||
      /PERMISSION_DENIED|UNAUTHENTICATED/i.test(apiStatus) ||
      /API[_ ]?KEY[_ ]?INVALID|API key not valid|API key expired|API key.*blocked|API key.*suspended|key.*not.*valid/i.test(msg) ||
      (status === 400 && /api.?key|invalid.*key|permission/i.test(msg))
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
      /overloaded|unavailable|try again|failed to fetch|network/i.test(msg)
    ) {
      return 'transient';
    }
    return 'other';
  }

  async function webDiscoverModels(apiKey, preferredModel = '') {
    const cacheKey = `${apiKey.slice(0, 12)}|${preferredModel || ''}`;
    const cached = webModelCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 15 * 60 * 1000 && cached.models.length) {
      return cached.models;
    }
    const data = await webFetchGeminiJson(`${GEMINI_API_BASE}/models?key=${encodeURIComponent(apiKey)}`, {}, 18000);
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
    const add = (name) => {
      if (name && supported.includes(name) && !ordered.includes(name)) ordered.push(name);
    };
    if (preferredModel) add(preferredModel);
    for (const m of WEB_PREFERRED_MODELS) add(m);
    for (const m of supported) if (/flash/i.test(m) && !/exp/i.test(m)) add(m);
    for (const m of supported) add(m);
    const finalList = ordered.length ? ordered.slice(0, 4) : [...WEB_DEFAULT_FALLBACK_MODELS];
    webModelCache.set(cacheKey, { at: Date.now(), models: finalList });
    return finalList;
  }

  async function webTrySingleKey(apiKey, preferredModel, payload, timeoutMs = 45000) {
    const cacheKey = `${apiKey.slice(0, 12)}|${preferredModel || ''}`;
    const cached = webModelCache.get(cacheKey);
    let candidates =
      cached && Date.now() - cached.at < 15 * 60 * 1000 && cached.models.length
        ? cached.models
        : [...(preferredModel ? [preferredModel] : []), ...WEB_DEFAULT_FALLBACK_MODELS.filter((m) => m !== preferredModel)];
    let discoveredNow = Boolean(cached);
    let lastErr = null;
    const tried = new Set();

    for (let pass = 0; pass < 2; pass++) {
      for (const model of candidates) {
        if (tried.has(model)) continue;
        tried.add(model);
        try {
          const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
          const data = await webFetchGeminiJson(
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
            throw new Error('Gemini không trả về nội dung phản hồi.');
          }
          if (!webModelCache.has(cacheKey)) {
            webModelCache.set(cacheKey, { at: Date.now(), models: [model, ...candidates.filter((m) => m !== model)] });
          }
          return { model, text };
        } catch (err) {
          lastErr = err;
          const kind = classifyWebGeminiError(err);
          if (kind === 'invalid_key' || kind === 'rate_limit') throw err;
          if (kind === 'model_unsupported' || kind === 'transient') continue;
          throw err;
        }
      }
      if (!discoveredNow && lastErr && classifyWebGeminiError(lastErr) === 'model_unsupported') {
        discoveredNow = true;
        candidates = await webDiscoverModels(apiKey, preferredModel);
        continue;
      }
      break;
    }
    throw lastErr || new Error('Không thể nhận phản hồi từ Gemini.');
  }

  async function callGeminiDirectWithRotation({ apiKeys, activeKeyIndex = 0, preferredModel = '', payload, timeoutMs = 45000 }) {
    const keys = parseApiKeyList(apiKeys);
    if (!keys.length) {
      throw new Error('Bạn chưa nhập Gemini API Key trong mục Cài đặt (⚙️).');
    }
    const startIdx = ((Number(activeKeyIndex) || 0) % keys.length + keys.length) % keys.length;
    const skipped = [];
    let lastErr = null;

    for (let offset = 0; offset < keys.length; offset++) {
      const idx = (startIdx + offset) % keys.length;
      const lineNum = idx + 1;
      try {
        const { model, text } = await webTrySingleKey(keys[idx], preferredModel, payload, timeoutMs);
        let notice = '';
        if (skipped.length) {
          const invalidLines = skipped.filter((s) => s.kind === 'invalid_key').map((s) => s.lineNum);
          const busyLines = skipped
            .filter((s) => s.kind === 'rate_limit' || s.kind === 'transient' || s.kind === 'timeout')
            .map((s) => s.lineNum);
          if (invalidLines.length && busyLines.length) {
            notice = `Mã dòng số ${invalidLines.join(', ')} bị khóa/sai và dòng số ${busyLines.join(', ')} đang bận, đã tự chuyển sang mã dòng số ${lineNum}.`;
          } else if (invalidLines.length) {
            notice = `Mã dòng số ${invalidLines.join(', ')} bị khóa/sai, đã tự chuyển sang mã dòng số ${lineNum}.`;
          } else if (busyLines.length) {
            notice = `Mã dòng số ${busyLines.join(', ')} chạm giới hạn lượt, đã tự chuyển sang mã dòng số ${lineNum}.`;
          } else {
            notice = `Đã tự chuyển sang mã dòng số ${lineNum}.`;
          }
        }
        return { text, model, usedKeyIndex: idx, totalKeys: keys.length, notice };
      } catch (err) {
        lastErr = err;
        const kind = classifyWebGeminiError(err);
        skipped.push({ lineNum, kind, message: String(err?.message || '') });
        if (kind === 'other' && keys.length === 1) break;
      }
    }

    const invalidLines = skipped.filter((s) => s.kind === 'invalid_key').map((s) => s.lineNum);
    const busyLines = skipped
      .filter((s) => s.kind === 'rate_limit' || s.kind === 'transient' || s.kind === 'timeout')
      .map((s) => s.lineNum);
    if (busyLines.length === skipped.length && skipped.length > 0) {
      throw new Error(
        keys.length > 1
          ? 'Tất cả mã đang bận tạm thời hoặc chạm giới hạn lượt, hãy thử lại sau 30 giây.'
          : 'Mã đang bận tạm thời hoặc chạm giới hạn lượt, hãy thử lại sau 30 giây.'
      );
    }
    if (invalidLines.length === skipped.length && skipped.length > 0) {
      throw new Error(
        keys.length > 1
          ? `Tất cả mã (dòng số ${invalidLines.join(', ')}) đều bị khóa hoặc không hợp lệ. Vui lòng kiểm tra lại trong Cài đặt.`
          : 'Mã dòng số 1 bị khóa hoặc không hợp lệ. Vui lòng kiểm tra lại trong Cài đặt.'
      );
    }
    if (invalidLines.length && busyLines.length) {
      throw new Error(
        `Mã dòng số ${invalidLines.join(', ')} bị khóa/sai; các mã còn lại đang bận tạm thời, hãy thử lại sau 30 giây.`
      );
    }
    throw new Error(`Không thể kết nối Gemini: ${String(lastErr?.message || 'Lỗi không xác định')}`);
  }

  function getTiersLocal() {
    const raw = readStore(KEYS.tiers, {}) || {};
    return {
      champions: raw.champions || {},
      items: raw.items || {},
      augments: raw.augments || {},
      emblems: raw.emblems || {},
      artifacts: raw.artifacts || {},
    };
  }

  function getMistakesLocal() {
    const raw = readStore(KEYS.mistakes, null);
    if (!raw || !Array.isArray(raw.errorTags) || raw.errorTags.length === 0) {
      const initial = {
        errorTags: DEFAULT_ERROR_TAGS,
        pinnedRules: [...DEFAULT_PINNED_RULES],
      };
      writeStore(KEYS.mistakes, initial);
      return initial;
    }
    return {
      errorTags: raw.errorTags,
      pinnedRules: Array.isArray(raw.pinnedRules) ? raw.pinnedRules : [],
    };
  }

  function getMatchesLocal() {
    const raw = readStore(KEYS.matches, []);
    return Array.isArray(raw) ? raw : [];
  }

  const META_REFRESH_TTL_MS = 6 * 3600 * 1000;
  const WEB_API_TIMEOUT_MS = 2000;
  const fallbackMemCache = new Map();

  async function fetchStaticFallback(filename) {
    if (fallbackMemCache.has(filename)) {
      return fallbackMemCache.get(filename);
    }
    const res = await fetch(`/fallback-data/${filename}`, { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`Không nạp được dữ liệu dự phòng (${filename}).`);
    }
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) {
      throw new Error(`Dữ liệu dự phòng (${filename}) không hợp lệ.`);
    }
    const data = await res.json();
    fallbackMemCache.set(filename, data);
    return data;
  }

  async function fetchApiWithFallback(networkFetchJson, apiUrl, fallbackFile, options = {}, validator = null) {
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : WEB_API_TIMEOUT_MS;
    try {
      const data = await networkFetchJson(apiUrl, { ...options, timeoutMs });
      if (!validator || validator(data)) {
        return data;
      }
    } catch {
      // Fallback gracefully to bundled static data
    }
    return fetchStaticFallback(fallbackFile);
  }

  async function ensureMetaComps(networkFetchJson, force = false) {
    const settings = getSettingsRaw();
    if (settings.samplesDismissed) return [];
    let cached = readStore(KEYS.metaCache, null);
    const metaInfo = readStore(KEYS.metaMeta, null);
    const metaAt = metaInfo?.fetchedAt ? new Date(metaInfo.fetchedAt).getTime() : 0;
    const isFreshByAge = Boolean(metaAt) && Date.now() - metaAt < META_REFRESH_TTL_MS;
    if (
      !force &&
      isFreshByAge &&
      Array.isArray(cached) &&
      cached.length &&
      cached.every((c) => c && c.powerCondition && Array.isArray(c.rerollTargets))
    ) {
      return cached;
    }
    try {
      const fresh = await fetchApiWithFallback(
        networkFetchJson,
        '/api/comps/meta',
        'meta-comps.json',
        { timeoutMs: force ? 4000 : WEB_API_TIMEOUT_MS },
        (d) => Array.isArray(d) && d.length > 0
      );
      if (Array.isArray(fresh) && fresh.length) {
        writeStore(KEYS.metaCache, fresh);
        writeStore(KEYS.metaMeta, {
          ...(metaInfo || {}),
          fetchedAt: new Date().toISOString(),
        });
        return fresh;
      }
    } catch {}
    return Array.isArray(cached) ? cached : [];
  }

  async function getMergedComps(networkFetchJson) {
    const userComps = readStore(KEYS.userComps, []);
    const userArr = Array.isArray(userComps) ? userComps : [];
    const userIds = new Set(userArr.map((c) => c.id));
    const deletedMeta = new Set(readStore(KEYS.deletedMetaIds, []));
    const metaComps = await ensureMetaComps(networkFetchJson);
    const visibleMeta = metaComps.filter((c) => c && !userIds.has(c.id) && !deletedMeta.has(c.id));
    return [...userArr, ...visibleMeta];
  }

  function compressDataUrl(dataUrl) {
    return new Promise((resolve, reject) => {
      if (typeof dataUrl !== 'string' || !/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(dataUrl)) {
        reject(new Error('Chỉ hỗ trợ ảnh PNG, JPG hoặc WEBP.'));
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxSide = 960;
        let w = img.naturalWidth || img.width || 800;
        let h = img.naturalHeight || img.height || 600;
        if (w > maxSide || h > maxSide) {
          const ratio = Math.min(maxSide / w, maxSide / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }
        try {
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const outUrl = canvas.toDataURL('image/jpeg', 0.72);
          resolve({
            filename: `shot_${Date.now()}_${Math.random().toString(16).slice(2, 8)}.jpg`,
            url: outUrl,
          });
        } catch {
          resolve({
            filename: `shot_${Date.now()}.png`,
            url: dataUrl,
          });
        }
      };
      img.onerror = () => reject(new Error('Không đọc được tệp ảnh đã chọn.'));
      img.src = dataUrl;
    });
  }

  function parseBody(options) {
    if (!options || !options.body) return {};
    if (typeof options.body === 'string') {
      try {
        return JSON.parse(options.body);
      } catch {
        return {};
      }
    }
    return options.body;
  }

  // ==================== WEB CHUNKED RADAR SCANNER & INDEXEDDB CACHE ====================
  const WEB_MATCH_DB_NAME = 'tft_flex_match_cache';
  const WEB_MATCH_STORE = 'matches';
  const WEB_MATCH_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
  const WEB_MATCH_MAX_ENTRIES = 400;
  const memMatchCache = new Map();
  let webMatchDbPromise = null;

  function openWebMatchDb() {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return Promise.resolve(null);
    }
    if (webMatchDbPromise) return webMatchDbPromise;
    webMatchDbPromise = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(WEB_MATCH_DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(WEB_MATCH_STORE)) {
            db.createObjectStore(WEB_MATCH_STORE, { keyPath: 'matchId' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return webMatchDbPromise;
  }

  function isMatchCacheFresh(entry) {
    if (!entry || !Array.isArray(entry.participants)) return false;
    const ts = Number(entry.gameDatetime) || Number(entry.cachedAt) || 0;
    if (!ts) return true;
    return Date.now() - ts <= WEB_MATCH_MAX_AGE_MS;
  }

  async function getWebCachedMatch(matchId) {
    if (!matchId) return null;
    if (memMatchCache.has(matchId)) {
      const m = memMatchCache.get(matchId);
      if (isMatchCacheFresh(m)) return m;
      memMatchCache.delete(matchId);
    }
    const db = await openWebMatchDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(WEB_MATCH_STORE, 'readonly');
        const req = tx.objectStore(WEB_MATCH_STORE).get(matchId);
        req.onsuccess = () => {
          const val = req.result || null;
          if (val && isMatchCacheFresh(val)) {
            memMatchCache.set(matchId, val);
            resolve(val);
          } else {
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function putWebCachedMatch(match) {
    if (!match || !match.matchId) return;
    const entry = { ...match, cachedAt: match.cachedAt || Date.now() };
    memMatchCache.set(entry.matchId, entry);
    if (memMatchCache.size > WEB_MATCH_MAX_ENTRIES) {
      const oldestKey = memMatchCache.keys().next().value;
      if (oldestKey) memMatchCache.delete(oldestKey);
    }
    const db = await openWebMatchDb();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(WEB_MATCH_STORE, 'readwrite');
        tx.objectStore(WEB_MATCH_STORE).put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async function pruneAndCountWebCachedMatches() {
    const db = await openWebMatchDb();
    if (!db) return memMatchCache.size;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(WEB_MATCH_STORE, 'readwrite');
        const store = tx.objectStore(WEB_MATCH_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          const all = Array.isArray(req.result) ? req.result : [];
          const fresh = [];
          for (const item of all) {
            if (!isMatchCacheFresh(item)) {
              if (item?.matchId) store.delete(item.matchId);
            } else {
              fresh.push(item);
            }
          }
          if (fresh.length > WEB_MATCH_MAX_ENTRIES) {
            fresh.sort(
              (a, b) =>
                (Number(b.gameDatetime) || Number(b.cachedAt) || 0) -
                (Number(a.gameDatetime) || Number(a.cachedAt) || 0)
            );
            for (const extra of fresh.slice(WEB_MATCH_MAX_ENTRIES)) {
              if (extra?.matchId) store.delete(extra.matchId);
            }
            resolve(WEB_MATCH_MAX_ENTRIES);
          } else {
            resolve(fresh.length);
          }
        };
        req.onerror = () => resolve(memMatchCache.size);
      } catch {
        resolve(memMatchCache.size);
      }
    });
  }

  async function countWebCachedMatches() {
    const db = await openWebMatchDb();
    if (!db) return memMatchCache.size;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(WEB_MATCH_STORE, 'readonly');
        const req = tx.objectStore(WEB_MATCH_STORE).count();
        req.onsuccess = () => resolve(Number(req.result) || 0);
        req.onerror = () => resolve(memMatchCache.size);
      } catch {
        resolve(memMatchCache.size);
      }
    });
  }

  const webRadarJob = {
    running: false,
    cancelled: false,
    abortController: null,
    region: '',
    progress: null,
    lastError: '',
    startedAt: null,
    finishedAt: null,
    cachedCount: 0,
  };

  function sleepAbortable(ms, signal) {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        const abortErr = new Error('Đã dừng quét Radar.');
        abortErr.name = 'AbortError';
        return reject(abortErr);
      }
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        const abortErr = new Error('Đã dừng quét Radar.');
        abortErr.name = 'AbortError';
        reject(abortErr);
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  async function callVercelRadarStep(pathname, payload, apiKey, signal, timeoutMs = 20000) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const onParentAbort = () => controller?.abort();
    if (signal && controller) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const timer = controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(resolveRemoteApiUrl(pathname), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { 'X-Riot-Api-Key': apiKey } : {}),
        },
        body: JSON.stringify(payload),
        ...(controller ? { signal: controller.signal } : {}),
      });
      const text = await res.text().catch(() => '');
      let data = {};
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          throw new Error('Phản hồi máy chủ không đúng định dạng.');
        }
      }
      if (!res.ok) {
        const err = new Error(data.error || data.message || `Lỗi máy chủ (${res.status})`);
        err.status = res.status;
        err.code = data.code || (res.status === 401 || res.status === 403 ? 'key_expired' : res.status === 429 ? 'rate_limit' : 'step_error');
        err.retryAfterSec = Number(data.retryAfterSec) || (res.status === 429 ? 10 : 0);
        throw err;
      }
      return data;
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') {
        const abortErr = new Error(signal?.aborted ? 'Đã dừng quét Radar.' : 'Máy chủ phản hồi quá chậm.');
        abortErr.name = signal?.aborted ? 'AbortError' : 'TimeoutError';
        throw abortErr;
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
      if (signal && controller) signal.removeEventListener('abort', onParentAbort);
    }
  }

  async function callStepWithRateLimitRetry(fn, signal, updateMsg) {
    let attempt = 0;
    while (true) {
      try {
        return await fn();
      } catch (err) {
        if (signal?.aborted || err?.name === 'AbortError') throw err;
        if (err?.code === 'rate_limit' || err?.status === 429) {
          if (attempt >= 2) throw err;
          attempt += 1;
          const waitSec = Math.min(30, Math.max(2, Number(err?.retryAfterSec) || 10));
          updateMsg(`Đang chạm giới hạn Riot (429), tự chờ ${waitSec}s rồi thử lại...`);
          await sleepAbortable(waitSec * 1000, signal);
          continue;
        }
        throw err;
      }
    }
  }

  function startWebChunkedRadarScan({ apiKey, region, topCount, windowHours, matchesPerPlayer, networkFetchJson }) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const signal = controller ? controller.signal : null;
    webRadarJob.running = true;
    webRadarJob.cancelled = false;
    webRadarJob.abortController = controller;
    webRadarJob.region = region;
    webRadarJob.lastError = '';
    webRadarJob.startedAt = new Date().toISOString();
    webRadarJob.finishedAt = null;
    webRadarJob.progress = {
      region,
      stage: 'league',
      message: `Đang lấy Top ${topCount} BXH (${region})...`,
      done: 0,
      total: topCount,
      apiCalls: 0,
      cachedHits: 0,
    };

    const setProgress = (patch) => {
      webRadarJob.progress = { ...webRadarJob.progress, ...patch };
    };

    (async () => {
      let apiCalls = 0;
      let cachedHits = 0;
      try {
        const leagueRes = await callStepWithRateLimitRetry(
          () =>
            callVercelRadarStep(
              '/api/challenger/radar/step-league',
              { region, topCount },
              apiKey,
              signal,
              20000
            ),
          signal,
          (msg) => setProgress({ message: msg })
        );
        apiCalls += 1;
        const topPlayers = Array.isArray(leagueRes?.entries) ? leagueRes.entries : [];
        if (!topPlayers.length) {
          throw new Error(`Không tìm thấy danh sách xếp hạng cao cho máy chủ ${region}.`);
        }

        await sleepAbortable(1300, signal);

        const matchIdSet = new Set();
        const BATCH_SIZE = 2;
        for (let i = 0; i < topPlayers.length; i += BATCH_SIZE) {
          if (webRadarJob.cancelled) throw Object.assign(new Error('Đã dừng quét Radar.'), { name: 'AbortError' });
          const batch = topPlayers.slice(i, i + BATCH_SIZE);
          setProgress({
            stage: 'match_ids',
            message: `Đang lấy danh sách trận (${Math.min(i + batch.length, topPlayers.length)}/${topPlayers.length})...`,
            done: i,
            total: topPlayers.length,
            apiCalls,
            cachedHits,
          });
          const idsRes = await callStepWithRateLimitRetry(
            () =>
              callVercelRadarStep(
                '/api/challenger/radar/step-match-ids',
                {
                  region,
                  puuids: batch.map((p) => p.puuid),
                  matchesPerPlayer,
                  windowHours,
                },
                apiKey,
                signal,
                20000
              ),
            signal,
            (msg) => setProgress({ message: msg })
          );
          const batchCalls = Math.max(1, Number(idsRes?.apiCalls) || batch.length);
          apiCalls += batchCalls;
          for (const id of Array.isArray(idsRes?.matchIds) ? idsRes.matchIds : []) {
            if (id) matchIdSet.add(id);
          }
          await sleepAbortable(1300 * Math.max(1, batchCalls), signal);
        }

        const uniqueMatchIds = Array.from(matchIdSet);
        const collectedMatches = [];
        for (let i = 0; i < uniqueMatchIds.length; i++) {
          if (webRadarJob.cancelled) throw Object.assign(new Error('Đã dừng quét Radar.'), { name: 'AbortError' });
          const matchId = uniqueMatchIds[i];
          setProgress({
            stage: 'matches',
            message: `Đang tải & phân tích trận (${i + 1}/${uniqueMatchIds.length}, cache: ${cachedHits})...`,
            done: i,
            total: uniqueMatchIds.length,
            apiCalls,
            cachedHits,
          });

          let matchObj = await getWebCachedMatch(matchId);
          if (matchObj) {
            cachedHits += 1;
            collectedMatches.push(matchObj);
          } else {
            const detailRes = await callStepWithRateLimitRetry(
              () =>
                callVercelRadarStep(
                  '/api/challenger/radar/step-match-detail',
                  { region, matchId },
                  apiKey,
                  signal,
                  20000
                ),
              signal,
              (msg) => setProgress({ message: msg })
            );
            apiCalls += 1;
            if (detailRes?.match && Array.isArray(detailRes.match.participants)) {
              matchObj = detailRes.match;
              await putWebCachedMatch(matchObj);
              collectedMatches.push(matchObj);
              webRadarJob.cachedCount = Math.max(webRadarJob.cachedCount, memMatchCache.size);
            }
            if (i + 1 < uniqueMatchIds.length) {
              await sleepAbortable(1300, signal);
            }
          }
        }

        if (webRadarJob.cancelled) throw Object.assign(new Error('Đã dừng quét Radar.'), { name: 'AbortError' });

        setProgress({
          stage: 'aggregate',
          message: `Đang tổng hợp ${collectedMatches.length} trận đấu...`,
          done: uniqueMatchIds.length,
          total: uniqueMatchIds.length,
          apiCalls,
          cachedHits,
        });

        const comps = await getMergedComps(networkFetchJson).catch(() => []);
        const compactComps = comps.map((c) => ({
          id: c.id,
          name: c.name,
          carries: c.carries,
          board: c.board,
        }));

        const aggRes = await callVercelRadarStep(
          '/api/challenger/radar/aggregate',
          {
            region,
            windowHours,
            topPlayers,
            matches: collectedMatches,
            cachedHits,
            apiCalls,
            comps: compactComps,
          },
          '',
          signal,
          30000
        );

        const localTrack = readStore(KEYS.challengerTrack, {}) || {};
        localTrack.radarByRegion = localTrack.radarByRegion && typeof localTrack.radarByRegion === 'object' ? localTrack.radarByRegion : {};
        if (aggRes?.radar) {
          localTrack.radarByRegion[region] = aggRes.radar;
          localTrack.updatedAt = aggRes.radar.scannedAt || new Date().toISOString();
        }
        localTrack.keyStatus = {
          status: 'valid',
          message: 'Riot API Key đang hoạt động tốt.',
          lastCheckedAt: new Date().toISOString(),
          retryAfterSec: 0,
        };
        writeStore(KEYS.challengerTrack, localTrack);

        webRadarJob.cachedCount = await pruneAndCountWebCachedMatches();
        setProgress({
          stage: 'done',
          message: `Hoàn tất quét Top ${topPlayers.length} (${region}): ${collectedMatches.length} trận.`,
          done: uniqueMatchIds.length,
          total: uniqueMatchIds.length,
          apiCalls,
          cachedHits,
        });
      } catch (err) {
        if (webRadarJob.cancelled || err?.name === 'AbortError') {
          webRadarJob.lastError = '';
          setProgress({
            stage: 'cancelled',
            message: 'Đã dừng quét Radar. Các trận đã tải đã được lưu trong cache.',
            apiCalls,
            cachedHits,
          });
        } else {
          webRadarJob.lastError = err?.message || 'Không thể quét Radar Thách Đấu.';
          if (err?.code === 'key_expired' || err?.status === 401 || err?.status === 403 || err?.code === 'rate_limit' || err?.status === 429) {
            const localTrack = readStore(KEYS.challengerTrack, {}) || {};
            localTrack.keyStatus = {
              status: err?.code === 'rate_limit' || err?.status === 429 ? 'rate_limited' : 'expired',
              message: webRadarJob.lastError,
              lastCheckedAt: new Date().toISOString(),
              retryAfterSec: Number(err?.retryAfterSec) || 0,
            };
            writeStore(KEYS.challengerTrack, localTrack);
          }
        }
        try {
          webRadarJob.cachedCount = await pruneAndCountWebCachedMatches();
        } catch {}
      } finally {
        webRadarJob.running = false;
        webRadarJob.abortController = null;
        webRadarJob.finishedAt = new Date().toISOString();
      }
    })();
  }

  async function handleApiJson(url, options = {}, rawNetworkFetchJson) {
    const networkFetchJson = (targetUrl, fetchOpts) =>
      rawNetworkFetchJson(resolveRemoteApiUrl(targetUrl), fetchOpts);
    const parsedUrl = new URL(url, window.location.origin);
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';
    const method = String(options.method || 'GET').toUpperCase();
    const body = parseBody(options);

    // 0. Auto-update check: keep Meta cache fresh every 6h or immediately on patch change
    if (pathname === '/api/auto-update/check' && method === 'GET') {
      let remote = null;
      try {
        remote = await networkFetchJson('/api/auto-update/check', { timeoutMs: WEB_API_TIMEOUT_MS });
      } catch {
        return { ok: true, updated: false, patchChanged: false, offlineFallback: true };
      }
      if (!remote || typeof remote !== 'object' || !remote.ok) {
        return { ok: true, updated: false, patchChanged: false, offlineFallback: true };
      }
      const settings = getSettingsRaw();
      const prevMeta = readStore(KEYS.metaMeta, null);
      const patchChanged = Boolean(
        prevMeta &&
          ((prevMeta.ddragonVersion && remote?.ddragonVersion && prevMeta.ddragonVersion !== remote.ddragonVersion) ||
            (prevMeta.patch && remote?.patch && prevMeta.patch !== remote.patch) ||
            (prevMeta.setMutator && remote?.setMutator && prevMeta.setMutator !== remote.setMutator))
      );
      const prevAt = prevMeta?.fetchedAt ? new Date(prevMeta.fetchedAt).getTime() : 0;
      const stale = !prevAt || Date.now() - prevAt >= META_REFRESH_TTL_MS;

      let updated = false;
      if (!settings.samplesDismissed && (patchChanged || stale)) {
        const refreshed = await ensureMetaComps(networkFetchJson, true);
        updated = Array.isArray(refreshed) && refreshed.length > 0;
      }
      writeStore(KEYS.metaMeta, {
        fetchedAt: new Date().toISOString(),
        patch: remote?.patch || '',
        setMutator: remote?.setMutator || '',
        ddragonVersion: remote?.ddragonVersion || '',
      });
      return {
        ok: true,
        updated: Boolean(patchChanged || updated),
        patchChanged,
        patch: remote?.patch || '',
        setName: remote?.setName || '',
      };
    }

    // 1. Game Data (live API with fast 2s static fallback)
    if (pathname === '/api/game-data' && method === 'GET') {
      return fetchApiWithFallback(
        networkFetchJson,
        '/api/game-data',
        'game-data.json',
        { timeoutMs: WEB_API_TIMEOUT_MS },
        (d) => Boolean(d && d.synced && Array.isArray(d.champions) && d.champions.length > 0)
      );
    }

    // 1b. Game Data sync: also refresh meta comps in browser when game data updates
    if (pathname === '/api/game-data/sync' && method === 'POST') {
      const gd = await fetchApiWithFallback(
        networkFetchJson,
        url,
        'game-data.json',
        { ...options, timeoutMs: 4000 },
        (d) => Boolean(d && d.synced && Array.isArray(d.champions) && d.champions.length > 0)
      );
      try {
        const freshMeta = await fetchApiWithFallback(
          networkFetchJson,
          '/api/comps/meta',
          'meta-comps.json',
          { timeoutMs: 4000 },
          (d) => Array.isArray(d) && d.length > 0
        );
        if (Array.isArray(freshMeta) && freshMeta.length) {
          writeStore(KEYS.metaCache, freshMeta);
          writeStore(KEYS.metaMeta, {
            fetchedAt: new Date().toISOString(),
            patch: gd?.patch || '',
            setMutator: gd?.setMutator || '',
            ddragonVersion: gd?.ddragonVersion || '',
          });
        }
      } catch {}
      return gd;
    }

    // 1c. Item Stats & Unit Stats (live API with fast 2s static fallback)
    if (pathname === '/api/item-stats' && method === 'GET') {
      return fetchApiWithFallback(
        networkFetchJson,
        '/api/item-stats',
        'item-stats.json',
        { timeoutMs: WEB_API_TIMEOUT_MS },
        (d) => Boolean(d && d.synced && Array.isArray(d.items))
      );
    }
    if (pathname === '/api/item-stats/sync' && method === 'POST') {
      return fetchApiWithFallback(
        networkFetchJson,
        '/api/item-stats/sync',
        'item-stats.json',
        { method: 'POST', body: '{}', timeoutMs: 4000 },
        (d) => Boolean(d && d.synced && Array.isArray(d.items))
      );
    }
    if (pathname === '/api/unit-stats' && method === 'GET') {
      return fetchApiWithFallback(
        networkFetchJson,
        '/api/unit-stats',
        'unit-stats.json',
        { timeoutMs: WEB_API_TIMEOUT_MS },
        (d) => Boolean(d && d.synced && Array.isArray(d.units))
      );
    }
    if (pathname === '/api/unit-stats/sync' && method === 'POST') {
      return fetchApiWithFallback(
        networkFetchJson,
        '/api/unit-stats/sync',
        'unit-stats.json',
        { method: 'POST', body: '{}', timeoutMs: 4000 },
        (d) => Boolean(d && d.synced && Array.isArray(d.units))
      );
    }

    // 2. Comps (Personal + Live Meta merged cleanly)
    if (pathname === '/api/comps' && method === 'GET') {
      return getMergedComps(networkFetchJson);
    }

    if (pathname === '/api/comps' && method === 'POST') {
      const userComps = Array.isArray(readStore(KEYS.userComps, [])) ? readStore(KEYS.userComps, []) : [];
      const newComp = {
        id: body.id || `comp_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`,
        name: String(body.name || 'Đội hình mới').trim(),
        tag: body.tag === 'Anti-Meta' ? 'Anti-Meta' : 'Hot Meta',
        isSample: Boolean(body.isSample),
        condition: String(body.condition || '').trim(),
        powerCondition:
          body.powerCondition && typeof body.powerCondition === 'object'
            ? {
                type: ['units', 'items', 'both', 'emblem'].includes(body.powerCondition.type)
                  ? body.powerCondition.type
                  : 'both',
                note: String(body.powerCondition.note || '').trim(),
              }
            : { type: 'both', note: '' },
        rerollTargets: Array.isArray(body.rerollTargets) ? body.rerollTargets.filter(Boolean) : [],
        angleTriggers: {
          emblems: Array.isArray(body.angleTriggers?.emblems) ? body.angleTriggers.emblems : [],
          artifacts: Array.isArray(body.angleTriggers?.artifacts) ? body.angleTriggers.artifacts : [],
          augments: Array.isArray(body.angleTriggers?.augments) ? body.angleTriggers.augments : [],
          components: Array.isArray(body.angleTriggers?.components) ? body.angleTriggers.components : [],
        },
        carries: Array.isArray(body.carries) ? body.carries : [],
        earlyMidFrame: String(body.earlyMidFrame || '').trim(),
        board: Array.isArray(body.board) ? body.board : [],
        bisItems: Array.isArray(body.bisItems) ? body.bisItems : [],
        slamItems: Array.isArray(body.slamItems) ? body.slamItems : [],
        positioningTips: String(body.positioningTips || '').trim(),
        teamPlannerCode: String(body.teamPlannerCode || '').trim(),
        updatedAt: new Date().toISOString(),
      };
      userComps.unshift(newComp);
      writeStore(KEYS.userComps, userComps);
      return newComp;
    }

    if (pathname === '/api/comps/samples' && method === 'DELETE') {
      const userComps = (readStore(KEYS.userComps, []) || []).filter((c) => !c.isSample);
      const metaComps = readStore(KEYS.metaCache, []) || [];
      const deletedSet = new Set(readStore(KEYS.deletedMetaIds, []) || []);
      for (const m of metaComps) {
        if (m?.id) deletedSet.add(m.id);
      }
      writeStore(KEYS.userComps, userComps);
      writeStore(KEYS.deletedMetaIds, Array.from(deletedSet));
      saveSettingsRaw({ samplesDismissed: true });
      return { ok: true, comps: userComps };
    }

    if (pathname === '/api/comps/sync-meta' && method === 'POST') {
      saveSettingsRaw({ samplesDismissed: false });
      writeStore(KEYS.deletedMetaIds, []);
      let freshMeta = [];
      try {
        const res = await networkFetchJson('/api/comps/sync-meta', {
          method: 'POST',
          body: JSON.stringify({ webStateless: true }),
          timeoutMs: 4000,
        });
        freshMeta = Array.isArray(res?.comps) ? res.comps : [];
      } catch {}
      if (!freshMeta.length) {
        freshMeta = await fetchStaticFallback('meta-comps.json').catch(() => []);
      }
      writeStore(KEYS.metaCache, freshMeta);
      const pureUser = (readStore(KEYS.userComps, []) || []).filter((c) => !c.isSample && !c.isMetaSynced);
      writeStore(KEYS.userComps, pureUser);
      const userIds = new Set(pureUser.map((c) => c.id));
      const merged = [...pureUser, ...freshMeta.filter((c) => !userIds.has(c.id))];
      return { ok: true, count: freshMeta.length, comps: merged };
    }

    const compMatch = pathname.match(/^\/api\/comps\/([^/]+)$/);
    if (compMatch) {
      const id = decodeURIComponent(compMatch[1]);
      if (method === 'PUT') {
        const userComps = Array.isArray(readStore(KEYS.userComps, [])) ? readStore(KEYS.userComps, []) : [];
        const metaComps = Array.isArray(readStore(KEYS.metaCache, [])) ? readStore(KEYS.metaCache, []) : [];
        const userIdx = userComps.findIndex((c) => c.id === id);
        const existing = userIdx !== -1 ? userComps[userIdx] : metaComps.find((c) => c.id === id);
        if (!existing) throw new Error('Không tìm thấy đội hình.');
        const updated = {
          ...existing,
          ...body,
          id,
          isSample: Boolean(body.isSample ?? existing.isSample),
          updatedAt: new Date().toISOString(),
        };
        if (userIdx !== -1) {
          userComps[userIdx] = updated;
        } else {
          userComps.unshift(updated);
        }
        writeStore(KEYS.userComps, userComps);
        return updated;
      }
      if (method === 'DELETE') {
        const allBefore = await getMergedComps(networkFetchJson);
        const target = allBefore.find((c) => c.id === id);
        const metaComps = readStore(KEYS.metaCache, []) || [];
        const userComps = (readStore(KEYS.userComps, []) || []).filter((c) => c.id !== id);
        writeStore(KEYS.userComps, userComps);
        if (target?.isMetaSynced || target?.isSample || metaComps.some((m) => m?.id === id)) {
          const del = new Set(readStore(KEYS.deletedMetaIds, []) || []);
          del.add(id);
          writeStore(KEYS.deletedMetaIds, Array.from(del));
        }
        const remaining = await getMergedComps(networkFetchJson);
        if (target?.isSample && !remaining.some((c) => c.isSample)) {
          saveSettingsRaw({ samplesDismissed: true });
        }
        return { ok: true, comps: remaining };
      }
    }

    // 3. Tiers
    if (pathname === '/api/tiers' && method === 'GET') {
      return getTiersLocal();
    }
    if (pathname === '/api/tiers' && method === 'PUT') {
      const cur = getTiersLocal();
      const updated = {
        champions: body.champions ?? cur.champions,
        items: body.items ?? cur.items,
        augments: body.augments ?? cur.augments,
        emblems: body.emblems ?? cur.emblems,
        artifacts: body.artifacts ?? cur.artifacts,
      };
      writeStore(KEYS.tiers, updated);
      return updated;
    }

    // 4. Matches
    if (pathname === '/api/matches' && method === 'GET') {
      return getMatchesLocal();
    }
    if (pathname === '/api/matches' && method === 'POST') {
      const matches = getMatchesLocal();
      const newMatch = {
        id: body.id || `match_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`,
        rank: Number(body.rank) || 4,
        compName: String(body.compName || '').trim(),
        augments: Array.isArray(body.augments) ? body.augments.slice(0, 3) : [],
        mode: ['Rank', 'Scrim', 'Giải', 'Thường', 'Cặp Đôi'].includes(body.mode) ? body.mode : 'Rank',
        errorTagIds: Array.isArray(body.errorTagIds) ? body.errorTagIds : [],
        description: String(body.description || '').trim(),
        screenshots: Array.isArray(body.screenshots) ? body.screenshots : [],
        aiAnalysis: body.aiAnalysis || null,
        matchReview: body.matchReview || null,
        riotData: body.riotData || null,
        createdAt: body.createdAt || new Date().toISOString(),
      };
      matches.unshift(newMatch);
      writeStore(KEYS.matches, matches);

      const recentTwo = matches.slice(0, 2);
      const cooldownTriggered =
        recentTwo.length === 2 && recentTwo.every((m) => Number(m.rank) >= 7) && Number(newMatch.rank) >= 7;

      return { match: newMatch, matches, cooldownTriggered };
    }

    const matchRoute = pathname.match(/^\/api\/matches\/([^/]+)$/);
    if (matchRoute) {
      const id = decodeURIComponent(matchRoute[1]);
      if (method === 'PUT') {
        const matches = getMatchesLocal();
        const idx = matches.findIndex((m) => m.id === id);
        if (idx === -1) throw new Error('Không tìm thấy trận đấu.');
        matches[idx] = { ...matches[idx], ...body, id };
        writeStore(KEYS.matches, matches);
        return matches[idx];
      }
      if (method === 'DELETE') {
        const next = getMatchesLocal().filter((m) => m.id !== id);
        writeStore(KEYS.matches, next);
        return { ok: true, matches: next };
      }
    }

    // 5. Screenshots (compressed local Data URLs)
    if (pathname === '/api/screenshots' && method === 'POST') {
      return compressDataUrl(body.dataUrl);
    }

    // 6. Mistakes & Pinned Rules
    if (pathname === '/api/mistakes' && method === 'GET') {
      return getMistakesLocal();
    }
    if (pathname === '/api/mistakes' && method === 'PUT') {
      const cur = getMistakesLocal();
      const next = {
        errorTags: Array.isArray(body.errorTags) ? body.errorTags : cur.errorTags,
        pinnedRules: Array.isArray(body.pinnedRules) ? body.pinnedRules : cur.pinnedRules,
      };
      writeStore(KEYS.mistakes, next);
      return next;
    }

    // 7. Settings & API Keys (never leave browser except per-user runtime call)
    if (pathname === '/api/settings' && method === 'GET') {
      return buildPublicSettings();
    }
    if (pathname === '/api/settings' && method === 'PUT') {
      const secretPatch = {};
      if (body.clearGeminiKeys === true) {
        secretPatch.geminiApiKeys = [];
        secretPatch.activeGeminiKeyIndex = 0;
      } else if (Array.isArray(body.geminiApiKeys)) {
        secretPatch.geminiApiKeys = body.geminiApiKeys;
      } else if (typeof body.geminiApiKeys === 'string') {
        secretPatch.geminiApiKeys = body.geminiApiKeys;
      } else if (typeof body.geminiApiKey === 'string') {
        secretPatch.geminiApiKeys = body.geminiApiKey;
      }
      if (Number.isInteger(body.activeGeminiKeyIndex)) {
        secretPatch.activeGeminiKeyIndex = body.activeGeminiKeyIndex;
      }
      if (typeof body.riotApiKey === 'string') secretPatch.riotApiKey = body.riotApiKey.trim();
      if (Object.keys(secretPatch).length) saveSecretsRaw(secretPatch);

      const patch = {};
      if (typeof body.preferredModel === 'string') patch.preferredModel = body.preferredModel.trim();
      if (typeof body.samplesDismissed === 'boolean') patch.samplesDismissed = body.samplesDismissed;
      if (typeof body.riotId === 'string') patch.riotId = body.riotId.trim();
      if (typeof body.riotRegion === 'string') patch.riotRegion = body.riotRegion.trim().toUpperCase() || 'VN2';
      if (Object.keys(patch).length) saveSettingsRaw(patch);

      return buildPublicSettings();
    }

    // 8. Riot ID Test & Sync (passes visitor's key/ID to stateless API, merges in browser)
    if (pathname === '/api/riot/test' && method === 'POST') {
      const secrets = getSecretsRaw();
      const settings = getSettingsRaw();
      const apiKey =
        typeof body.riotApiKey === 'string' && body.riotApiKey.trim() ? body.riotApiKey.trim() : secrets.riotApiKey;
      const riotId = typeof body.riotId === 'string' && body.riotId.trim() ? body.riotId.trim() : settings.riotId;
      const region =
        typeof body.riotRegion === 'string' && body.riotRegion.trim()
          ? body.riotRegion.trim().toUpperCase()
          : settings.riotRegion || 'VN2';

      const res = await networkFetchJson('/api/riot/test', {
        method: 'POST',
        body: JSON.stringify({
          riotApiKey: apiKey,
          riotId,
          riotRegion: region,
          webStateless: true,
        }),
      });

      if (body.save && res?.profile) {
        if (typeof body.riotApiKey === 'string' && body.riotApiKey.trim()) {
          saveSecretsRaw({ riotApiKey: body.riotApiKey.trim() });
        }
        saveSettingsRaw({
          riotId: res.profile.riotId,
          riotRegion: region,
          riotProfile: { ...res.profile, lastCheckedAt: new Date().toISOString() },
        });
      }
      return res;
    }

    if (pathname === '/api/riot/sync' && method === 'POST') {
      const secrets = getSecretsRaw();
      const settings = getSettingsRaw();
      const apiKey =
        typeof body.riotApiKey === 'string' && body.riotApiKey.trim() ? body.riotApiKey.trim() : secrets.riotApiKey;
      const riotId = typeof body.riotId === 'string' && body.riotId.trim() ? body.riotId.trim() : settings.riotId;
      const region =
        typeof body.riotRegion === 'string' && body.riotRegion.trim()
          ? body.riotRegion.trim().toUpperCase()
          : settings.riotRegion || 'VN2';
      const existingMatches = getMatchesLocal();
      const comps = await getMergedComps(networkFetchJson);

      const res = await networkFetchJson('/api/riot/sync', {
        method: 'POST',
        body: JSON.stringify({
          riotApiKey: apiKey,
          riotId,
          riotRegion: region,
          count: Number(body.count) || 10,
          existingMatches: existingMatches
            .map((m) => (m?.riotData?.matchId ? { riotData: { matchId: m.riotData.matchId } } : null))
            .filter(Boolean),
          comps: comps.map((c) => ({
            id: c.id,
            name: c.name,
            carries: c.carries,
            board: c.board,
            bisItems: c.bisItems,
            slamItems: c.slamItems,
            metaStats: c.metaStats ? { levelling: c.metaStats.levelling } : undefined,
          })),
          webStateless: true,
        }),
      });

      if (typeof body.riotApiKey === 'string' && body.riotApiKey.trim()) {
        saveSecretsRaw({ riotApiKey: body.riotApiKey.trim() });
      }
      const newMatches = Array.isArray(res?.newMatches) ? res.newMatches : [];
      const merged = [...newMatches, ...existingMatches].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      writeStore(KEYS.matches, merged);
      if (res?.profile) {
        saveSettingsRaw({
          riotId: res.profile.riotId,
          riotRegion: region,
          riotProfile: res.profile,
        });
      }

      const recentTwo = merged.slice(0, 2);
      const cooldownTriggered =
        Number(res?.importedCount) > 0 &&
        recentTwo.length === 2 &&
        recentTwo.every((m) => Number(m.rank) >= 7);

      return {
        ok: true,
        importedCount: res.importedCount,
        skippedCount: res.skippedCount,
        totalFetched: res.totalFetched,
        profile: res.profile,
        matches: merged,
        cooldownTriggered,
        settings: buildPublicSettings(),
      };
    }

    // 8a. Challenger Radar & Watchlist (Web reads /fallback-data/challenger-track.json + localStorage + IndexedDB Chunked Scanner)
    // IndexedDB helpers & Web Chunked Radar orchestrator are defined on window.TFT_WEB_ADAPTER helpers below.
    if (pathname === '/api/challenger/state' && method === 'GET') {
      const secrets = getSecretsRaw();
      const localTrack = readStore(KEYS.challengerTrack, {}) || {};
      let fallback = { updatedAt: null, patch: '', radarByRegion: {}, watchlist: [] };
      try {
        fallback = await fetchStaticFallback('challenger-track.json');
      } catch {}

      const mergedRadarByRegion = {};
      const fbRadar = fallback.radarByRegion && typeof fallback.radarByRegion === 'object' ? fallback.radarByRegion : {};
      const lcRadar = localTrack.radarByRegion && typeof localTrack.radarByRegion === 'object' ? localTrack.radarByRegion : {};
      for (const reg of new Set([...Object.keys(fbRadar), ...Object.keys(lcRadar)])) {
        const a = fbRadar[reg];
        const b = lcRadar[reg];
        if (a && b) {
          const tsA = Date.parse(a.scannedAt || 0) || 0;
          const tsB = Date.parse(b.scannedAt || 0) || 0;
          mergedRadarByRegion[reg] = tsB >= tsA ? b : a;
        } else {
          mergedRadarByRegion[reg] = b || a;
        }
      }

      const deletedSet = new Set(Array.isArray(localTrack.deletedIds) ? localTrack.deletedIds : []);
      const customList = Array.isArray(localTrack.watchlist) ? localTrack.watchlist : [];
      const mergedMap = new Map();
      for (const p of Array.isArray(fallback.watchlist) ? fallback.watchlist : []) {
        if (p?.id && !deletedSet.has(p.id)) mergedMap.set(p.id, p);
      }
      for (const p of customList) {
        if (p?.id) mergedMap.set(p.id, p);
      }

      const cachedMatchCount = await countWebCachedMatches();
      webRadarJob.cachedCount = cachedMatchCount;

      const fbUpdatedTs = Date.parse(fallback.updatedAt || 0) || 0;
      const lcUpdatedTs = Date.parse(localTrack.updatedAt || 0) || 0;
      const latestUpdatedAt = lcUpdatedTs >= fbUpdatedTs ? (localTrack.updatedAt || fallback.updatedAt) : fallback.updatedAt;

      const hasRiotKey = Boolean(secrets.riotApiKey);
      const keyStatus = !hasRiotKey
        ? {
            status: 'missing',
            message: 'Chế độ Web đang xem dữ liệu snapshot. Dán Riot Key cá nhân để quét Radar trực tiếp hoặc cập nhật Watchlist.',
            lastCheckedAt: null,
            retryAfterSec: 0,
          }
        : localTrack.keyStatus || {
            status: 'unknown',
            message: 'Đã lưu Riot Key trên trình duyệt. Bấm Lưu & Kiểm tra để xác thực.',
            lastCheckedAt: null,
            retryAfterSec: 0,
          };

      return {
        ok: true,
        isWebFallback: true,
        updatedAt: latestUpdatedAt || null,
        patch: fallback.patch || '',
        radarByRegion: mergedRadarByRegion,
        watchlist: Array.from(mergedMap.values()),
        cachedMatchCount,
        hasRiotKey,
        maskedRiotKey: maskApiKey(secrets.riotApiKey),
        keyStatus,
        scanJob: {
          running: webRadarJob.running,
          cancelled: webRadarJob.cancelled,
          region: webRadarJob.region,
          progress: webRadarJob.progress,
          lastError: webRadarJob.lastError,
        },
      };
    }

    if (pathname === '/api/challenger/status' && method === 'GET') {
      const localTrack = readStore(KEYS.challengerTrack, {}) || {};
      return {
        ok: true,
        scanJob: {
          running: webRadarJob.running,
          cancelled: webRadarJob.cancelled,
          region: webRadarJob.region,
          progress: webRadarJob.progress,
          lastError: webRadarJob.lastError,
        },
        keyStatus: localTrack.keyStatus || { status: 'unknown', message: '', lastCheckedAt: null, retryAfterSec: 0 },
        cachedMatchCount: webRadarJob.cachedCount,
      };
    }

    if (pathname === '/api/challenger/key' && method === 'POST') {
      const secrets = getSecretsRaw();
      const settings = getSettingsRaw();
      const apiKey =
        typeof body.riotApiKey === 'string' ? body.riotApiKey.trim() : secrets.riotApiKey;
      if (typeof body.riotApiKey === 'string') {
        saveSecretsRaw({ riotApiKey: apiKey });
      }
      const res = await networkFetchJson('/api/challenger/key', {
        method: 'POST',
        timeoutMs: 15000,
        body: JSON.stringify({
          riotApiKey: apiKey,
          region: body.region || settings.riotRegion || 'VN2',
          webStateless: true,
        }),
      });
      const localTrack = readStore(KEYS.challengerTrack, {}) || {};
      if (res?.keyStatus) {
        localTrack.keyStatus = res.keyStatus;
        writeStore(KEYS.challengerTrack, localTrack);
      }
      const updatedSecrets = getSecretsRaw();
      return {
        ok: Boolean(res?.ok),
        keyStatus: res?.keyStatus,
        hasRiotKey: Boolean(updatedSecrets.riotApiKey),
        maskedRiotKey: maskApiKey(updatedSecrets.riotApiKey),
        settings: buildPublicSettings(),
      };
    }

    if (pathname === '/api/challenger/radar/cancel' && method === 'POST') {
      webRadarJob.cancelled = true;
      if (webRadarJob.abortController) {
        try {
          webRadarJob.abortController.abort();
        } catch {}
      }
      return {
        ok: true,
        cancelled: true,
        scanJob: {
          running: webRadarJob.running,
          cancelled: true,
          region: webRadarJob.region,
          progress: webRadarJob.progress,
          lastError: webRadarJob.lastError,
        },
      };
    }

    if (pathname === '/api/challenger/radar/scan' && method === 'POST') {
      if (webRadarJob.running) {
        throw new Error('Đang có tiến trình quét Radar đang chạy, vui lòng đợi hoàn tất hoặc bấm Dừng quét.');
      }
      const secrets = getSecretsRaw();
      const settings = getSettingsRaw();
      const apiKey =
        typeof body.riotApiKey === 'string' && body.riotApiKey.trim()
          ? body.riotApiKey.trim()
          : secrets.riotApiKey;
      if (!apiKey) {
        throw new Error('Bạn chưa nhập mã kết nối Riot (RGAPI-...). Hãy dán mã vào ô bên trên rồi bấm Lưu & Kiểm tra.');
      }
      if (typeof body.riotApiKey === 'string' && body.riotApiKey.trim()) {
        saveSecretsRaw({ riotApiKey: apiKey });
      }
      const region = String(body.region || settings.riotRegion || 'VN2').trim().toUpperCase() || 'VN2';
      const topCount = Math.min(20, Math.max(5, Number(body.topCount) || 15));
      const windowHours = Math.min(72, Math.max(12, Number(body.windowHours) || 48));
      const matchesPerPlayer = Math.min(12, Math.max(3, Number(body.matchesPerPlayer) || 6));

      startWebChunkedRadarScan({
        apiKey,
        region,
        topCount,
        windowHours,
        matchesPerPlayer,
        networkFetchJson,
      });

      return {
        ok: true,
        async: true,
        scanJob: {
          running: webRadarJob.running,
          cancelled: webRadarJob.cancelled,
          region: webRadarJob.region,
          progress: webRadarJob.progress,
          lastError: webRadarJob.lastError,
        },
      };
    }

    if (
      (pathname === '/api/challenger/watchlist/add' || pathname === '/api/challenger/watchlist/sync') &&
      method === 'POST'
    ) {
      const secrets = getSecretsRaw();
      const settings = getSettingsRaw();
      const apiKey =
        typeof body.riotApiKey === 'string' && body.riotApiKey.trim()
          ? body.riotApiKey.trim()
          : secrets.riotApiKey;
      if (!apiKey) {
        throw new Error('Bạn chưa nhập mã kết nối Riot (RGAPI-...).');
      }
      if (typeof body.riotApiKey === 'string' && body.riotApiKey.trim()) {
        saveSecretsRaw({ riotApiKey: apiKey });
      }
      const comps = await getMergedComps(networkFetchJson).catch(() => []);
      const compactComps = comps.map((c) => ({
        id: c.id,
        name: c.name,
        carries: c.carries,
        board: c.board,
      }));

      const localTrack = readStore(KEYS.challengerTrack, {}) || {};
      const customList = Array.isArray(localTrack.watchlist) ? [...localTrack.watchlist] : [];
      const deletedSet = new Set(Array.isArray(localTrack.deletedIds) ? localTrack.deletedIds : []);

      const targets = body.syncAll
        ? customList.map((p) => ({ riotId: p.riotId, region: p.region || 'VN2' }))
        : [{ riotId: body.riotId, region: body.region || settings.riotRegion || 'VN2' }];

      let lastRes = null;
      for (const t of targets) {
        if (!t.riotId) continue;
        const res = await networkFetchJson('/api/challenger/watchlist/add', {
          method: 'POST',
          timeoutMs: 45000,
          body: JSON.stringify({
            riotApiKey: apiKey,
            riotId: t.riotId,
            region: t.region,
            count: Math.min(12, Number(body.count) || 10),
            comps: compactComps,
            webStateless: true,
          }),
        });
        if (res?.player) {
          const idx = customList.findIndex((w) => w.id === res.player.id || w.puuid === res.player.puuid);
          if (idx >= 0) customList[idx] = res.player;
          else customList.unshift(res.player);
          deletedSet.delete(res.player.id);
        }
        lastRes = res;
      }

      localTrack.watchlist = customList;
      localTrack.deletedIds = Array.from(deletedSet);
      localTrack.keyStatus = {
        status: 'valid',
        message: 'Riot API Key đang hoạt động tốt.',
        lastCheckedAt: new Date().toISOString(),
        retryAfterSec: 0,
      };
      writeStore(KEYS.challengerTrack, localTrack);

      const refreshedState = await handleApiJson('/api/challenger/state', { method: 'GET' }, networkFetchJson);
      return {
        ok: true,
        player: lastRes?.player || null,
        watchlist: refreshedState.watchlist,
        keyStatus: localTrack.keyStatus,
      };
    }

    if (pathname.startsWith('/api/challenger/watchlist/') && method === 'DELETE') {
      const rawId = pathname.slice('/api/challenger/watchlist/'.length);
      let targetId = rawId;
      try {
        targetId = decodeURIComponent(rawId);
      } catch {}
      const localTrack = readStore(KEYS.challengerTrack, {}) || {};
      const customList = Array.isArray(localTrack.watchlist) ? localTrack.watchlist : [];
      const deletedIds = new Set(Array.isArray(localTrack.deletedIds) ? localTrack.deletedIds : []);
      localTrack.watchlist = customList.filter(
        (w) => w.id !== targetId && w.puuid !== targetId && w.riotId !== targetId
      );
      if (targetId) deletedIds.add(targetId);
      localTrack.deletedIds = Array.from(deletedIds);
      writeStore(KEYS.challengerTrack, localTrack);
      const refreshedState = await handleApiJson('/api/challenger/state', { method: 'GET' }, networkFetchJson);
      return { ok: true, removed: true, watchlist: refreshedState.watchlist };
    }

    // 8b. Gemini AI Chat Coach (runs directly in browser with key rotation & persistent local history)
    if (pathname === '/api/chat/history' && method === 'GET') {
      const hist = getChatHistoryLocal();
      const pub = buildPublicSettings();
      return {
        ...hist,
        hasGeminiKey: pub.hasGeminiKey,
        geminiKeyCount: pub.geminiKeyCount,
        activeGeminiKeyIndex: pub.activeGeminiKeyIndex,
        maskedGeminiKey: pub.maskedGeminiKey,
        maskedGeminiKeys: pub.maskedGeminiKeys,
      };
    }

    if (pathname === '/api/chat/history' && method === 'DELETE') {
      const cleared = clearChatHistoryLocal();
      return { ok: true, ...cleared };
    }

    if (pathname === '/api/chat/send' && method === 'POST') {
      const userText = String(body.message || '').trim();
      if (!userText) {
        throw new Error('Vui lòng nhập câu hỏi trước khi gửi.');
      }
      const secrets = getSecretsRaw();
      const settings = getSettingsRaw();
      const existing = getChatHistoryLocal();

      let replyText = '';
      let usedModel = '';
      let usedKeyIndex = secrets.activeGeminiKeyIndex;
      let totalKeys = secrets.geminiApiKeys.length;
      let notice = '';

      if (secrets.geminiApiKeys.length > 0) {
        const contents = [];
        for (const item of existing.messages.slice(-18)) {
          const txt = String(item.text || '').trim();
          if (!txt) continue;
          if (contents.length && contents[contents.length - 1].role === item.role) {
            contents[contents.length - 1].parts[0].text += `\n${txt}`;
          } else {
            contents.push({ role: item.role, parts: [{ text: txt }] });
          }
        }
        if (contents.length && contents[contents.length - 1].role === 'user') {
          contents[contents.length - 1].parts[0].text += `\n${userText}`;
        } else {
          contents.push({ role: 'user', parts: [{ text: userText }] });
        }

        const systemText = [
          'Bạn là Trợ lý Chat AI tư vấn Đấu Trường Chân Lý (TFT) trình độ Thách Đấu tích hợp sẵn trong ứng dụng TFT RACE.',
          'Phong cách trả lời:',
          '- Giao tiếp 100% tiếng Việt tự nhiên, đúng ngôn ngữ cộng đồng ĐTCL Việt Nam (slam đồ, roll, eco, tempo, scout, giữ máu, chốt bài, xoay bài, bài reroll, fast 8/9).',
          '- Ngắn gọn, thực chiến, chia ý rõ ràng bằng gạch đầu dòng, đi thẳng vào cách chơi và quyết định ngay trong trận.',
          '- Bám sát TUYỆT ĐỐI dữ liệu mùa giải, phiên bản bản vá, đội hình meta, tướng và trang bị hiện tại được cung cấp bên dưới. Không bịa tướng hoặc tộc hệ của mùa cũ.',
          '- Nếu người chơi hỏi chung chung (ví dụ "Đầu game ra đồ này xoay bài gì?" mà chưa nêu rõ mảnh đồ), hãy nêu nhanh 3 hướng chốt bài phổ biến nhất theo mảnh đồ Công (Kiếm/Cung), Phép (Gậy/Nước Mắt), và Thủ (Giáp/Đai) của bản hiện tại, rồi gợi ý người chơi gõ tên mảnh đồ cụ thể để chốt chuẩn hơn.',
          '',
          String(body.seasonContext || '').trim() || '(Chưa có dữ liệu mùa giải chi tiết — hãy tư vấn theo nguyên lý thực chiến ĐTCL.)',
        ].join('\n');

        const aiRes = await callGeminiDirectWithRotation({
          apiKeys: secrets.geminiApiKeys,
          activeKeyIndex: secrets.activeGeminiKeyIndex,
          preferredModel: settings.preferredModel,
          payload: {
            systemInstruction: { parts: [{ text: systemText }] },
            contents,
            generationConfig: { temperature: 0.55, maxOutputTokens: 1024 },
          },
          timeoutMs: 45000,
        });

        if (aiRes.usedKeyIndex !== secrets.activeGeminiKeyIndex) {
          saveSecretsRaw({ activeGeminiKeyIndex: aiRes.usedKeyIndex });
        }
        replyText = aiRes.text;
        usedModel = aiRes.model;
        usedKeyIndex = aiRes.usedKeyIndex;
        totalKeys = aiRes.totalKeys;
        notice = aiRes.notice || '';
      } else {
        const serverRes = await networkFetchJson('/api/chat/send', {
          method: 'POST',
          timeoutMs: 50000,
          body: JSON.stringify({
            message: userText,
            history: existing.messages.slice(-18).map((m) => ({ role: m.role, text: m.text })),
            seasonContext: body.seasonContext || '',
            preferredModel: settings.preferredModel || '',
          }),
        });
        replyText = serverRes.reply || '';
        usedModel = serverRes.model || '';
        usedKeyIndex = Number.isInteger(serverRes.usedKeyIndex) ? serverRes.usedKeyIndex : 0;
        totalKeys = Number(serverRes.totalKeys) || 1;
        notice = serverRes.notice || '';
      }

      const now = new Date().toISOString();
      const userMessage = {
        id: `msg_u_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
        role: 'user',
        text: userText,
        createdAt: now,
      };
      const assistantMessage = {
        id: `msg_a_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
        role: 'model',
        text: replyText,
        createdAt: new Date().toISOString(),
        model: usedModel,
        notice,
      };
      const savedHistory = saveChatHistoryLocal([...existing.messages, userMessage, assistantMessage]);

      return {
        ok: true,
        reply: replyText,
        model: usedModel,
        usedKeyIndex,
        totalKeys,
        notice,
        userMessage,
        assistantMessage,
        history: savedHistory,
        settings: buildPublicSettings(),
      };
    }

    // 9. Gemini AI endpoints (injects visitor's own Gemini keys from localStorage, or uses shared Vercel server key)
    if (pathname === '/api/ai/test' && method === 'POST') {
      const secrets = getSecretsRaw();
      const settings = getSettingsRaw();
      const customKeys = parseApiKeyList(
        Array.isArray(body.geminiApiKeys) && body.geminiApiKeys.length ? body.geminiApiKeys : body.geminiApiKey || ''
      );
      const keysToTest = customKeys.length ? customKeys : secrets.geminiApiKeys;
      const startIdx = customKeys.length ? 0 : secrets.activeGeminiKeyIndex;

      if (!keysToTest.length) {
        return networkFetchJson('/api/ai/test', {
          method: 'POST',
          timeoutMs: 25000,
          body: JSON.stringify({ preferredModel: settings.preferredModel || '' }),
        });
      }

      const aiRes = await callGeminiDirectWithRotation({
        apiKeys: keysToTest,
        activeKeyIndex: startIdx,
        preferredModel: settings.preferredModel,
        payload: {
          contents: [{ role: 'user', parts: [{ text: 'Trả lời đúng 1 chữ: OK' }] }],
          generationConfig: { maxOutputTokens: 16, temperature: 0 },
        },
        timeoutMs: 25000,
      });

      if (!customKeys.length && aiRes.usedKeyIndex !== secrets.activeGeminiKeyIndex) {
        saveSecretsRaw({ activeGeminiKeyIndex: aiRes.usedKeyIndex });
      }
      const keyLabel = keysToTest.length > 1 ? ` (đang dùng mã dòng số ${aiRes.usedKeyIndex + 1}/${keysToTest.length})` : '';
      const noticePart = aiRes.notice ? ` ${aiRes.notice}` : '';
      return {
        ok: true,
        model: aiRes.model,
        usedKeyIndex: aiRes.usedKeyIndex,
        totalKeys: keysToTest.length,
        notice: aiRes.notice || '',
        message: `Kết nối Gemini thành công${keyLabel}! Sẵn sàng tư vấn.${noticePart}`,
      };
    }

    if (pathname === '/api/ai/analyze-match' && method === 'POST') {
      const secrets = getSecretsRaw();
      const settings = getSettingsRaw();
      const mistakes = getMistakesLocal();
      const tagMap = new Map((mistakes.errorTags || []).map((t) => [t.id, t]));
      const errorTags = (body.errorTagIds || []).map((id) => tagMap.get(id)).filter(Boolean);
      const imagesBase64 = [];
      for (const shot of body.screenshots || []) {
        const rawUrl = typeof shot === 'string' ? shot : shot?.url;
        const m = typeof rawUrl === 'string' && rawUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/i);
        if (m) {
          imagesBase64.push({ mimeType: m[1], data: m[2] });
        }
      }
      const res = await networkFetchJson('/api/ai/analyze-match', {
        method: 'POST',
        body: JSON.stringify({
          ...body,
          geminiApiKey: secrets.geminiApiKey,
          geminiApiKeys: secrets.geminiApiKeys,
          activeGeminiKeyIndex: secrets.activeGeminiKeyIndex,
          preferredModel: settings.preferredModel,
          errorTags,
          imagesBase64,
          webStateless: true,
        }),
      });
      if (secrets.geminiApiKeys.length > 0 && Number.isInteger(res?.usedKeyIndex) && res.usedKeyIndex !== secrets.activeGeminiKeyIndex) {
        saveSecretsRaw({ activeGeminiKeyIndex: res.usedKeyIndex });
      }
      return res;
    }

    if (pathname === '/api/ai/summarize-bot4' && method === 'POST') {
      const secrets = getSecretsRaw();
      const settings = getSettingsRaw();
      const mistakes = getMistakesLocal();
      const bot4Matches = getMatchesLocal().filter((m) => Number(m.rank) >= 6);
      const res = await networkFetchJson('/api/ai/summarize-bot4', {
        method: 'POST',
        body: JSON.stringify({
          geminiApiKey: secrets.geminiApiKey,
          geminiApiKeys: secrets.geminiApiKeys,
          activeGeminiKeyIndex: secrets.activeGeminiKeyIndex,
          preferredModel: settings.preferredModel,
          matches: bot4Matches,
          allErrorTags: mistakes.errorTags,
          webStateless: true,
        }),
      });
      if (secrets.geminiApiKeys.length > 0 && Number.isInteger(res?.usedKeyIndex) && res.usedKeyIndex !== secrets.activeGeminiKeyIndex) {
        saveSecretsRaw({ activeGeminiKeyIndex: res.usedKeyIndex });
      }
      return res;
    }

    // 10. Patch Analysis AI + local cached AI summary merge (with 2s static fallback)
    if (pathname === '/api/patch-analysis' && method === 'GET') {
      const report = await fetchApiWithFallback(
        networkFetchJson,
        '/api/patch-analysis',
        'patch-analysis.json',
        { timeoutMs: WEB_API_TIMEOUT_MS },
        (d) => Boolean(d && d.synced)
      );
      const cachedAi = readStore(KEYS.patchAi, null);
      if (report && cachedAi?.aiSummary && (cachedAi.title || '') === (report.patchNotes?.title || '')) {
        return {
          ...report,
          aiSummary: cachedAi.aiSummary,
          aiUpdatedAt: cachedAi.aiUpdatedAt || null,
        };
      }
      return report;
    }

    if (pathname === '/api/patch-analysis/sync' && method === 'POST') {
      const report = await fetchApiWithFallback(
        networkFetchJson,
        '/api/patch-analysis/sync',
        'patch-analysis.json',
        { method: 'POST', body: '{}', timeoutMs: 4000 },
        (d) => Boolean(d && d.synced)
      );
      const cachedAi = readStore(KEYS.patchAi, null);
      if (report && cachedAi?.aiSummary && (cachedAi.title || '') === (report.patchNotes?.title || '')) {
        return {
          ...report,
          aiSummary: cachedAi.aiSummary,
          aiUpdatedAt: cachedAi.aiUpdatedAt || null,
        };
      }
      return report;
    }

    if (pathname === '/api/patch-analysis/ai' && method === 'POST') {
      const secrets = getSecretsRaw();
      const settings = getSettingsRaw();
      const res = await networkFetchJson('/api/patch-analysis/ai', {
        method: 'POST',
        body: JSON.stringify({
          ...body,
          geminiApiKey: secrets.geminiApiKey,
          geminiApiKeys: secrets.geminiApiKeys,
          activeGeminiKeyIndex: secrets.activeGeminiKeyIndex,
          preferredModel: settings.preferredModel,
          webStateless: true,
        }),
      });
      if (secrets.geminiApiKeys.length > 0 && Number.isInteger(res?.aiSummary?.usedKeyIndex) && res.aiSummary.usedKeyIndex !== secrets.activeGeminiKeyIndex) {
        saveSecretsRaw({ activeGeminiKeyIndex: res.aiSummary.usedKeyIndex });
      }
      if (res?.aiSummary) {
        writeStore(KEYS.patchAi, {
          title: res.report?.patchNotes?.title || '',
          aiSummary: res.aiSummary,
          aiUpdatedAt: res.report?.aiUpdatedAt || new Date().toISOString(),
        });
      }
      return res;
    }

    // 11. In-game info & desktop-only app updater in Web mode
    if (pathname === '/api/app-update/check' && method === 'GET') {
      return {
        ok: true,
        webMode: true,
        hasUpdate: false,
        currentVersion: 'web',
        latestVersion: 'web',
      };
    }

    if (pathname === '/api/app-update/apply' && method === 'POST') {
      throw new Error('Tính năng tự cập nhật gói nhẹ chỉ dành cho bản Desktop Windows.');
    }

    // 11b. Live State, Pivot Engine & Loot Tables (shared client calculator for Desktop 0ms & Web parity)
    if (pathname === '/api/loot-tables' && method === 'GET') {
      const data = await fetchStaticFallback('loot-tables.json').catch(() => null);
      if (data && typeof data === 'object') {
        return { ok: true, ...data };
      }
      return { ok: true, setNumber: null, setName: 'TFT', patch: '', tables: [] };
    }

    if (pathname === '/api/hud/state' && (method === 'GET' || method === 'POST')) {
      const cur = readHudStateLocal();
      const next = method === 'POST' ? writeHudStateLocal(body || {}) : cur;
      return { ok: true, hudState: next, version: Number(getLiveStateLocal().version || 1) };
    }

    if (
      (pathname === '/api/live/state' && method === 'GET') ||
      (pathname === '/api/live/pin' && method === 'POST') ||
      (pathname === '/api/live/items' && method === 'POST') ||
      (pathname === '/api/live/cv-event' && method === 'POST')
    ) {
      let cur = getLiveStateLocal();
      if (pathname === '/api/live/pin' && method === 'POST') {
        const compId = body.pinnedCompId !== undefined ? body.pinnedCompId : body.compId;
        cur.pinnedCompId = compId ? String(compId).trim() : null;
        cur.version = Number(cur.version || 0) + 1;
        cur.updatedAt = new Date().toISOString();
        saveLiveStateLocal(cur);
      } else if (pathname === '/api/live/items' && method === 'POST') {
        cur = applyLiveItemsLocal(cur, body || {});
        saveLiveStateLocal(cur);
      } else if (pathname === '/api/live/cv-event' && method === 'POST') {
        cur = applyCvEventLocal(cur, body || {});
        saveLiveStateLocal(cur);
      }

      const gd = window.TFT_HUB?.state?.gameData || (await fetchStaticFallback('game-data.json').catch(() => ({}))) || {};
      const comps =
        Array.isArray(window.TFT_HUB?.state?.comps) && window.TFT_HUB.state.comps.length
          ? window.TFT_HUB.state.comps
          : await getMergedComps(networkFetchJson).catch(() => []);
      const itemStats =
        window.TFT_HUB?.state?.itemStats || (await fetchStaticFallback('item-stats.json').catch(() => null));
      const hud = readHudStateLocal();
      const evaluated = PIVOT_CALC.evaluateLiveState(cur, comps, gd, itemStats);
      return {
        ok: true,
        version: Number(cur.version || 1),
        updatedAt: cur.updatedAt || new Date().toISOString(),
        pinnedCompId: cur.pinnedCompId || null,
        ownedItems: cur.ownedItems,
        ownedChamps: cur.ownedChamps,
        overlaySettings: hud.overlaySettings,
        widgetLayout: hud.widgetLayout,
        hudOpacity: hud.opacity,
        hudPinned: hud.pinned,
        cvEvents: evaluated.cvEvents,
        derived: evaluated.derived,
      };
    }

    if (pathname === '/api/ingame-info' && method === 'GET') {
      return {
        ok: true,
        mode: 'web',
        localUrl: window.location.origin,
        lanUrl: window.location.origin,
        allLanUrls: [window.location.origin],
        qrSvg: '',
        hudState: readHudStateLocal(),
      };
    }

    // 12. All remaining stateless endpoints go directly to the server
    return networkFetchJson(url, options);
  }

  function exportBackup() {
    const payload = {
      app: 'TFT RACE',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: {
        user_comps: readStore(KEYS.userComps, []),
        deleted_meta_ids: readStore(KEYS.deletedMetaIds, []),
        tiers: getTiersLocal(),
        matches: getMatchesLocal(),
        mistakes: getMistakesLocal(),
        settings: getSettingsRaw(),
        patch_ai: readStore(KEYS.patchAi, null),
        chat_history: getChatHistoryLocal(),
      },
    };
    return JSON.stringify(payload, null, 2);
  }

  function importBackup(jsonText) {
    let parsed;
    try {
      parsed = JSON.parse(String(jsonText || ''));
    } catch {
      throw new Error('File sao lưu không đúng định dạng.');
    }
    const d = parsed?.data || parsed;
    if (!d || typeof d !== 'object') {
      throw new Error('Không tìm thấy dữ liệu hợp lệ trong file sao lưu.');
    }
    if (Array.isArray(d.user_comps)) writeStore(KEYS.userComps, d.user_comps);
    if (Array.isArray(d.deleted_meta_ids)) writeStore(KEYS.deletedMetaIds, d.deleted_meta_ids);
    if (d.tiers && typeof d.tiers === 'object') writeStore(KEYS.tiers, d.tiers);
    if (Array.isArray(d.matches)) writeStore(KEYS.matches, d.matches);
    if (d.mistakes && typeof d.mistakes === 'object') writeStore(KEYS.mistakes, d.mistakes);
    if (d.settings && typeof d.settings === 'object') saveSettingsRaw(d.settings);
    if (d.patch_ai && typeof d.patch_ai === 'object') writeStore(KEYS.patchAi, d.patch_ai);
    if (d.chat_history && Array.isArray(d.chat_history.messages)) saveChatHistoryLocal(d.chat_history.messages);
    return true;
  }

  // =========================================================================
  // Shared Pivot Calculator (matches lib/pivotEngine.js for 0ms UI & Web mode)
  // =========================================================================
  const DEFAULT_OVERLAY_SETTINGS = {
    pinnedBoard: true,
    autoBenchItems: true,
    autoLootPopup: true,
    matchItems: true,
    augmentTier: true,
    armoryTier: true,
    carouselGuide: true,
    shopHighlight: true,
    starCue: true,
    lootTable: false,
    lockHotkey: 'Alt+L',
    lockedClickThrough: false,
    exclusiveFullscreenDetected: false,
  };

  const DEFAULT_WIDGET_LAYOUT = {
    'pinned-comp': { x: 24, y: 20, opacity: 96, enabled: true },
    'carousel-items': { x: 24, y: 180, opacity: 95, enabled: true },
    'loot-table': { x: 24, y: 460, opacity: 95, enabled: false },
  };

  const PIVOT_SCORE_WEIGHTS = {
    emblems: 35,
    majorItems: 28,
    components: 22,
    champions: 15,
  };

  const PIVOT_TIER_ORDER = { S: 5, X: 4.5, A: 4, B: 3, C: 2, D: 1 };

  function pvUniqueArr(val) {
    if (!val) return [];
    const list = Array.isArray(val) ? val : [val];
    const seen = new Set();
    const out = [];
    for (const item of list) {
      const s = String(item || '').trim();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
    return out;
  }

  function pvNormVi(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .trim();
  }

  function pvNormalizeOwnedItems(input) {
    const src = input && typeof input === 'object' ? input : {};
    return {
      components: pvUniqueArr(src.components),
      completed: pvUniqueArr(src.completed),
      emblems: pvUniqueArr(src.emblems),
      artifacts: pvUniqueArr(src.artifacts),
      radiant: pvUniqueArr(src.radiant),
    };
  }

  function pvBuildLookupMaps(gameData) {
    const gd = gameData && typeof gameData === 'object' ? gameData : {};
    const champMap = new Map();
    const compMap = new Map();
    const completedMap = new Map();
    const emblemMap = new Map();
    const artifactMap = new Map();
    const radiantMap = new Map();
    const augMap = new Map();
    const traitMap = new Map();
    const allItemsMap = new Map();
    const radiantToBase = new Map();
    const baseToRadiant = new Map();
    const completedByNormName = new Map();

    for (const c of gd.champions || []) if (c?.apiName) champMap.set(c.apiName, c);
    for (const t of gd.traits || []) if (t?.apiName) traitMap.set(t.apiName, t);
    for (const it of gd.components || []) {
      if (!it?.apiName) continue;
      compMap.set(it.apiName, it);
      allItemsMap.set(it.apiName, { ...it, _cat: 'components' });
    }
    for (const it of gd.completedItems || []) {
      if (!it?.apiName) continue;
      completedMap.set(it.apiName, it);
      allItemsMap.set(it.apiName, { ...it, _cat: 'completed' });
      if (it.name) completedByNormName.set(pvNormVi(it.name), it.apiName);
    }
    for (const it of gd.emblems || []) {
      if (!it?.apiName) continue;
      emblemMap.set(it.apiName, it);
      allItemsMap.set(it.apiName, { ...it, _cat: 'emblems' });
    }
    for (const it of gd.artifacts || []) {
      if (!it?.apiName) continue;
      artifactMap.set(it.apiName, it);
      allItemsMap.set(it.apiName, { ...it, _cat: 'artifacts' });
    }
    for (const it of gd.radiantItems || []) {
      if (!it?.apiName) continue;
      radiantMap.set(it.apiName, it);
      allItemsMap.set(it.apiName, { ...it, _cat: 'radiant' });
      const strippedApi = String(it.apiName).replace(/_?Radiant$/i, '');
      if (completedMap.has(strippedApi)) {
        radiantToBase.set(it.apiName, strippedApi);
        if (!baseToRadiant.has(strippedApi)) baseToRadiant.set(strippedApi, it.apiName);
      } else if (it.name) {
        const baseName = pvNormVi(String(it.name).replace(/\s*ánh sáng\s*/gi, ' '));
        if (completedByNormName.has(baseName)) {
          const bApi = completedByNormName.get(baseName);
          radiantToBase.set(it.apiName, bApi);
          if (!baseToRadiant.has(bApi)) baseToRadiant.set(bApi, it.apiName);
        }
      }
    }
    for (const aug of gd.augments || []) if (aug?.apiName) augMap.set(aug.apiName, aug);
    return { champMap, compMap, completedMap, emblemMap, artifactMap, radiantMap, augMap, traitMap, allItemsMap, radiantToBase, baseToRadiant };
  }

  function pvGetCompMetaInfo(comp) {
    const ms = comp?.metaStats || null;
    const hasRealStats = Boolean(ms && ms.avp != null && Number(ms.count || 0) > 0);
    const rawTier = String(comp?.tier || comp?.academyTier || ms?.tier || '').toUpperCase();
    let tier = rawTier;
    if (!tier && hasRealStats) {
      tier = ms.avp <= 4.1 ? 'S' : ms.avp <= 4.35 ? 'A' : ms.avp <= 4.55 ? 'B' : 'C';
    }
    return {
      source: comp?.source || (hasRealStats ? 'MetaTFT' : 'TFTAcademy'),
      tier: tier || (hasRealStats ? 'B' : 'A'),
      hasRealStats,
      avp: hasRealStats ? Number(ms.avp) : null,
      top4: hasRealStats && ms.top4 != null ? Number(ms.top4) : null,
      winrate: hasRealStats && ms.winrate != null ? Number(ms.winrate) : null,
      count: hasRealStats ? Number(ms.count) : 0,
      rankScore: Number(comp?.rankScore ?? ms?.rankScore ?? 0),
      levelling: ms?.levelling || '',
    };
  }

  function pvResolveBase(itemApi, maps) {
    if (!itemApi) return '';
    if (maps.completedMap.has(itemApi)) return itemApi;
    if (maps.radiantToBase.has(itemApi)) return maps.radiantToBase.get(itemApi);
    return '';
  }

  function pvInferCompNeeds(comp, maps) {
    const emblems = new Set(pvUniqueArr(comp?.angleTriggers?.emblems));
    const artifacts = new Set(pvUniqueArr(comp?.angleTriggers?.artifacts));
    const augments = new Set(pvUniqueArr(comp?.angleTriggers?.augments));
    const components = new Set(pvUniqueArr(comp?.angleTriggers?.components));
    const completed = new Set();
    const radiant = new Set();
    const champions = new Set();
    const carries = new Set(pvUniqueArr(comp?.carries));
    const rerollTargets = new Set(pvUniqueArr(comp?.rerollTargets));
    const traits = new Set();
    const craftNeeds = [];
    const seenKey = new Set();

    const pushCraft = (itemApi, carryApi, priority) => {
      const baseApi = pvResolveBase(itemApi, maps);
      if (!baseApi) return;
      const item = maps.completedMap.get(baseApi);
      if (!item || !Array.isArray(item.composition) || item.composition.length < 2) return;
      const key = `${baseApi}:${carryApi || ''}`;
      if (seenKey.has(key)) return;
      seenKey.add(key);
      craftNeeds.push({
        itemApi: baseApi,
        itemName: item.name || baseApi,
        composition: item.composition.slice(0, 2),
        carryApi: carryApi || '',
        carryName: carryApi ? maps.champMap.get(carryApi)?.name || '' : '',
        priority,
      });
    };

    for (const id of pvUniqueArr(comp?.bisItems)) {
      if (maps.emblemMap.has(id)) emblems.add(id);
      else if (maps.artifactMap.has(id)) artifacts.add(id);
      else if (maps.radiantMap.has(id)) {
        radiant.add(id);
        const base = maps.radiantToBase.get(id);
        if (base) completed.add(base);
      } else if (maps.completedMap.has(id)) completed.add(id);
      pushCraft(id, comp?.carries?.[0] || '', 3);
    }
    for (const id of pvUniqueArr(comp?.slamItems)) {
      if (maps.emblemMap.has(id)) emblems.add(id);
      else if (maps.artifactMap.has(id)) artifacts.add(id);
      else if (maps.radiantMap.has(id)) {
        radiant.add(id);
        const base = maps.radiantToBase.get(id);
        if (base) completed.add(base);
      } else if (maps.completedMap.has(id)) completed.add(id);
      pushCraft(id, comp?.carries?.[1] || comp?.carries?.[0] || '', 2);
    }
    for (const u of comp?.board || []) {
      if (!u?.championApiName) continue;
      champions.add(u.championApiName);
      if (u.isCarry) carries.add(u.championApiName);
      if (u.isThreeStar) rerollTargets.add(u.championApiName);
      const ch = maps.champMap.get(u.championApiName);
      for (const tr of ch?.traits || []) traits.add(tr);
      const prio = u.isCarry ? 4 : u.isThreeStar ? 3 : 2;
      for (const id of pvUniqueArr(u.items)) {
        if (maps.emblemMap.has(id)) emblems.add(id);
        else if (maps.artifactMap.has(id)) artifacts.add(id);
        else if (maps.radiantMap.has(id)) {
          radiant.add(id);
          const base = maps.radiantToBase.get(id);
          if (base) completed.add(base);
        } else if (maps.completedMap.has(id)) completed.add(id);
        pushCraft(id, u.championApiName, prio);
      }
    }
    for (const id of carries) {
      champions.add(id);
      for (const tr of maps.champMap.get(id)?.traits || []) traits.add(tr);
    }
    for (const id of rerollTargets) champions.add(id);
    for (const itemApi of completed) {
      for (const cApi of maps.completedMap.get(itemApi)?.composition || []) components.add(cApi);
    }
    for (const embApi of emblems) {
      for (const cApi of maps.emblemMap.get(embApi)?.composition || []) components.add(cApi);
    }
    craftNeeds.sort((a, b) => b.priority - a.priority);
    return { emblems, completed, artifacts, radiant, components, champions, carries, rerollTargets, augments, traits, craftNeeds };
  }

  function pvCompareMeta(a, b) {
    const ma = a.metaInfo;
    const mb = b.metaInfo;
    const ta = PIVOT_TIER_ORDER[ma.tier] || 0;
    const tb = PIVOT_TIER_ORDER[mb.tier] || 0;
    if (tb !== ta) return tb - ta;
    if (ma.hasRealStats && mb.hasRealStats && ma.avp !== mb.avp) return ma.avp - mb.avp;
    if (ma.hasRealStats !== mb.hasRealStats) return ma.hasRealStats ? -1 : 1;
    return (mb.rankScore || 0) - (ma.rankScore || 0);
  }

  function pvScoreComp(comp, ownedItems, ownedChamps, maps) {
    const owned = pvNormalizeOwnedItems(ownedItems);
    const champs = pvUniqueArr(ownedChamps);
    const needs = pvInferCompNeeds(comp, maps);
    const metaInfo = pvGetCompMetaInfo(comp);

    const selE = owned.emblems.length;
    const selM = owned.completed.length + owned.artifacts.length + owned.radiant.length;
    const selC = owned.components.length;
    const selU = champs.length;
    const totalSel = selE + selM + selC + selU;

    const matched = { emblems: [], completed: [], artifacts: [], radiant: [], components: [], champions: [] };
    for (const id of owned.emblems) if (needs.emblems.has(id)) matched.emblems.push(id);
    for (const id of owned.completed) if (needs.completed.has(id)) matched.completed.push(id);
    for (const id of owned.artifacts) if (needs.artifacts.has(id)) matched.artifacts.push(id);
    for (const id of owned.radiant) {
      const base = maps.radiantToBase.get(id);
      if (needs.radiant.has(id) || (base && needs.completed.has(base))) matched.radiant.push(id);
    }
    for (const id of owned.components) if (needs.components.has(id)) matched.components.push(id);
    for (const id of champs) if (needs.champions.has(id)) matched.champions.push(id);

    const hitE = matched.emblems.length;
    const hitM = matched.completed.length + matched.artifacts.length + matched.radiant.length;
    const hitC = matched.components.length;
    const hitU = matched.champions.length;
    const matchedTotal = hitE + hitM + hitC + hitU;

    let rawWeighted = 0;
    let activeMax = 0;
    if (selE > 0) { activeMax += PIVOT_SCORE_WEIGHTS.emblems; rawWeighted += PIVOT_SCORE_WEIGHTS.emblems * (hitE / selE); }
    if (selM > 0) { activeMax += PIVOT_SCORE_WEIGHTS.majorItems; rawWeighted += PIVOT_SCORE_WEIGHTS.majorItems * (hitM / selM); }
    if (selC > 0) { activeMax += PIVOT_SCORE_WEIGHTS.components; rawWeighted += PIVOT_SCORE_WEIGHTS.components * (hitC / selC); }
    if (selU > 0) { activeMax += PIVOT_SCORE_WEIGHTS.champions; rawWeighted += PIVOT_SCORE_WEIGHTS.champions * (hitU / selU); }

    let matchPct = 0;
    if (totalSel > 0 && activeMax > 0 && matchedTotal > 0) {
      matchPct = Math.min(100, Math.round(rawWeighted * 0.4 + ((rawWeighted / activeMax) * 100) * 0.6));
    }

    const parts = [];
    if (hitE > 0) parts.push(`${hitE} Ấn chuẩn`);
    if (hitM > 0) parts.push(`${hitM} Đồ lớn/Tạo tác/Ánh sáng`);
    if (hitC > 0) parts.push(`${hitC} Mảnh ghép`);
    if (hitU > 0) parts.push(`${hitU} Tướng khung`);

    return {
      comp,
      id: comp.id,
      name: comp.name,
      source: metaInfo.source,
      tier: metaInfo.tier,
      avp: metaInfo.avp,
      top4: metaInfo.top4,
      winrate: metaInfo.winrate,
      count: metaInfo.count,
      hasRealStats: metaInfo.hasRealStats,
      levelling: metaInfo.levelling,
      matchPct,
      rawWeighted: Math.round(rawWeighted * 10) / 10,
      matchedTotal,
      matched,
      reason: parts.length ? parts.join(' • ') : totalSel > 0 ? 'Chưa khớp yếu tố đã chọn' : 'Gợi ý theo Meta hiện tại',
      carries: pvUniqueArr(comp.carries),
      bisItems: pvUniqueArr(comp.bisItems),
      metaInfo,
    };
  }

  function pvRankComps(comps, ownedItems, ownedChamps, maps) {
    const owned = pvNormalizeOwnedItems(ownedItems);
    const champs = pvUniqueArr(ownedChamps);
    const totalSel =
      owned.emblems.length + owned.completed.length + owned.artifacts.length + owned.radiant.length + owned.components.length + champs.length;
    const list = (Array.isArray(comps) ? comps : []).map((c) => pvScoreComp(c, owned, champs, maps));
    if (totalSel === 0) list.sort(pvCompareMeta);
    else {
      list.sort((a, b) => {
        if (b.matchPct !== a.matchPct) return b.matchPct - a.matchPct;
        if (b.rawWeighted !== a.rawWeighted) return b.rawWeighted - a.rawWeighted;
        if (b.matchedTotal !== a.matchedTotal) return b.matchedTotal - a.matchedTotal;
        return pvCompareMeta(a, b);
      });
    }
    return list;
  }

  function pvNormItemKey(itemApi, maps) {
    if (!itemApi) return '';
    if (maps.emblemMap.has(itemApi) || maps.artifactMap.has(itemApi)) return itemApi;
    if (maps.radiantMap.has(itemApi)) return maps.radiantToBase.get(itemApi) || itemApi;
    if (maps.completedMap.has(itemApi)) return itemApi;
    return '';
  }

  function pvBuildItemAllocation(pinnedComp, ownedItems, maps, equippedUnits, benchSlots) {
    if (!pinnedComp) return { unitProgress: [], fullUnits: [], activeNeeds: [], activeItemApis: new Set(), fullItemApis: new Set(), allUnitsFull: false };
    const owned = pvNormalizeOwnedItems(ownedItems);
    const carriesArr = pvUniqueArr(pinnedComp.carries);
    const primaryCarryApi = carriesArr[0] || '';
    const carrySet = new Set(carriesArr);
    const unitMap = new Map();
    const ensureU = (champApi, priority, nameOverride) => {
      if (!champApi) return null;
      if (!unitMap.has(champApi)) {
        const ch = maps.champMap.get(champApi);
        unitMap.set(champApi, { champApi, name: nameOverride || ch?.name || champApi, iconPath: ch?.iconPath || '', isCarry: carrySet.has(champApi), priority, wantedItems: [], assignedBarCount: 0, assignedBarItems: [] });
      } else if (priority > unitMap.get(champApi).priority) {
        unitMap.get(champApi).priority = priority;
      }
      return unitMap.get(champApi);
    };
    for (const u of pinnedComp.board || []) {
      if (!u?.championApiName || !Array.isArray(u.items) || !u.items.length) continue;
      const isMain = u.championApiName === primaryCarryApi || Boolean(u.isCarry);
      const tgt = ensureU(u.championApiName, isMain ? 4 : carrySet.has(u.championApiName) || u.isThreeStar ? 3 : 2);
      if (isMain) tgt.isCarry = true;
      for (const rawId of u.items) {
        const k = pvNormItemKey(rawId, maps);
        if (k && tgt.wantedItems.length < 3) tgt.wantedItems.push(k);
      }
    }
    const bisList = pvUniqueArr(pinnedComp.bisItems);
    if (primaryCarryApi && bisList.length && (!unitMap.get(primaryCarryApi) || unitMap.get(primaryCarryApi).wantedItems.length === 0)) {
      const tgt = ensureU(primaryCarryApi, 4);
      for (const rawId of bisList) { const k = pvNormItemKey(rawId, maps); if (k && tgt.wantedItems.length < 3) tgt.wantedItems.push(k); }
    }
    const existingWanted = new Set();
    for (const t of unitMap.values()) for (const k of t.wantedItems) existingWanted.add(k);
    const missingSlam = pvUniqueArr(pinnedComp.slamItems).map((id) => pvNormItemKey(id, maps)).filter((k) => k && !existingWanted.has(k));
    if (missingSlam.length) {
      const sec = carriesArr.find((id) => id !== primaryCarryApi);
      const tgt = sec && unitMap.has(sec) && unitMap.get(sec).wantedItems.length < 3 ? unitMap.get(sec) : ensureU('__slam__', 2, 'Tướng phụ / giữ máu');
      for (const k of missingSlam) if (tgt.wantedItems.length < 3) tgt.wantedItems.push(k);
    }
    const targetUnits = Array.from(unitMap.values()).sort((a, b) => b.priority - a.priority || (a.champApi === primaryCarryApi ? -1 : b.champApi === primaryCarryApi ? 1 : 0));
    const bars = (Array.isArray(equippedUnits) ? equippedUnits : [])
      .map((b, idx) => ({ idx, items: (Array.isArray(b?.items) ? b.items : []).map((x) => pvNormItemKey(x, maps) || x).filter(Boolean).slice(0, 3) }))
      .filter((b) => b.items.length > 0)
      .sort((a, b) => b.items.length - a.items.length);
    const matchedBar = new Map();
    const usedBars = new Set();
    const barCounts = new Map();
    for (const b of bars) for (const k of b.items) barCounts.set(k, (barCounts.get(k) || 0) + 1);
    if (bars.length) {
      const pairs = [];
      for (const b of bars) {
        for (const u of targetUnits) {
          if (u.champApi === '__slam__') continue;
          const avail = [...u.wantedItems];
          let ov = 0;
          for (const k of b.items) { const p = avail.indexOf(k); if (p >= 0) { ov += 1; avail.splice(p, 1); } }
          if (ov > 0) pairs.push({ b, u, score: ov * 100 + b.items.length * 10 + u.priority });
        }
      }
      pairs.sort((x, y) => y.score - x.score);
      for (const p of pairs) {
        if (usedBars.has(p.b.idx) || matchedBar.has(p.u.champApi)) continue;
        usedBars.add(p.b.idx); matchedBar.set(p.u.champApi, p.b);
        p.u.assignedBarCount = Math.min(3, p.b.items.length);
        p.u.assignedBarItems = p.b.items;
      }
    }
    const ownedCounts = new Map();
    const addP = (api) => { const k = pvNormItemKey(api, maps); if (k) ownedCounts.set(k, (ownedCounts.get(k) || 0) + 1); };
    if (bars.length > 0) {
      for (const [k, cnt] of barCounts.entries()) ownedCounts.set(k, cnt);
    } else {
      for (const a of owned.completed) addP(a);
      for (const a of owned.radiant) addP(a);
      for (const a of owned.emblems) addP(a);
      for (const a of owned.artifacts) addP(a);
    }
    const benchC = new Map();
    for (const s of Array.isArray(benchSlots) ? benchSlots : []) {
      const api = String(s?.itemApi || '').trim();
      if (!api || /^DA_Component_/i.test(api)) continue;
      const k = pvNormItemKey(api, maps);
      if (k) benchC.set(k, (benchC.get(k) || 0) + 1);
    }
    for (const [k, cnt] of benchC.entries()) {
      if (bars.length > 0) ownedCounts.set(k, (ownedCounts.get(k) || 0) + cnt);
      else if (cnt > (ownedCounts.get(k) || 0)) ownedCounts.set(k, cnt);
    }
    const unequipped = new Map();
    for (const [k, cnt] of ownedCounts.entries()) {
      const rem = Math.max(0, cnt - (barCounts.get(k) || 0));
      if (rem > 0) unequipped.set(k, rem);
    }
    const unitProgress = [], activeNeeds = [], activeItemApis = new Set(), fullItemApis = new Set();
    for (const u of targetUnits) {
      const hasBar = matchedBar.has(u.champApi);
      const remW = [...u.wantedItems];
      if (hasBar) for (const k of u.assignedBarItems) { const p = remW.indexOf(k); if (p >= 0) remW.splice(p, 1); }
      let eqCnt = u.assignedBarCount;
      let isFull = hasBar && eqCnt >= 3;
      if (!isFull) {
        const miss = [];
        for (const k of remW) {
          if (eqCnt >= 3) break;
          const pa = unequipped.get(k) || 0;
          if (pa > 0) { unequipped.set(k, pa - 1); eqCnt += 1; }
          else miss.push(k);
        }
        if (eqCnt >= 3 || (u.wantedItems.length > 0 && miss.length === 0)) isFull = true;
        else {
          for (const k of miss.slice(0, Math.max(0, 3 - eqCnt))) {
            activeItemApis.add(k);
            const it = maps.completedMap.get(k);
            if (it && Array.isArray(it.composition) && it.composition.length >= 2) {
              activeNeeds.push({ itemApi: k, itemName: it.name || k, composition: it.composition.slice(0, 2), carryApi: u.champApi === '__slam__' ? '' : u.champApi, carryName: u.champApi === '__slam__' ? '' : u.name, priority: u.priority, holderCount: eqCnt, holderMax: 3, isEmblem: false });
            } else if (maps.emblemMap.has(k) || maps.artifactMap.has(k)) {
              activeNeeds.push({ itemApi: k, itemName: maps.allItemsMap.get(k)?.name || k, composition: (maps.allItemsMap.get(k)?.composition || []).slice(0, 2), carryApi: u.champApi === '__slam__' ? '' : u.champApi, carryName: u.champApi === '__slam__' ? '' : u.name, priority: u.priority, holderCount: eqCnt, holderMax: 3, isEmblem: maps.emblemMap.has(k) });
            }
          }
        }
      }
      if (isFull) for (const k of u.wantedItems) fullItemApis.add(k);
      if (u.champApi !== '__slam__') unitProgress.push({ champApi: u.champApi, name: u.name, iconPath: u.iconPath, isCarry: u.isCarry, priority: u.priority, targetCount: Math.min(3, u.wantedItems.length), equippedCount: Math.min(3, eqCnt), isFull, missingCount: isFull ? 0 : Math.max(0, Math.min(3, u.wantedItems.length) - eqCnt) });
    }
    for (const k of activeItemApis) fullItemApis.delete(k);
    activeNeeds.sort((a, b) => b.priority - a.priority || a.holderCount - b.holderCount);
    return { unitProgress, fullUnits: unitProgress.filter((u) => u.isFull), activeNeeds, activeItemApis, fullItemApis, allUnitsFull: unitProgress.length > 0 && activeNeeds.length === 0 };
  }

  function pvRankEmblemsByTraits(embList, pinnedComp, activeTraits, maps) {
    const trRank = { prismatic: 4, gold: 3, silver: 2, bronze: 1, inactive: 0 };
    const tMap = new Map();
    for (const tr of Array.isArray(activeTraits) ? activeTraits : []) {
      const api = String(tr?.traitApi || '').trim();
      if (api) tMap.set(api, { active: Boolean(tr?.active), rank: trRank[String(tr?.tier || 'inactive').toLowerCase()] || 0 });
    }
    const nameN = pvNormVi(pinnedComp?.name || '');
    return [...embList].sort((a, b) => {
      const aA = String(a.apiName || a.itemApi || '').replace(/_Emblem$/i, '');
      const bA = String(b.apiName || b.itemApi || '').replace(/_Emblem$/i, '');
      const aT = tMap.get(aA) || { active: false, rank: 0 }, bT = tMap.get(bA) || { active: false, rank: 0 };
      if (aT.rank !== bT.rank) return bT.rank - aT.rank;
      if (aT.active !== bT.active) return Number(bT.active) - Number(aT.active);
      const aN = pvNormVi(maps.traitMap.get(aA)?.name || String(a.name || '').replace(/^Ấn\s+/i, ''));
      const bN = pvNormVi(maps.traitMap.get(bA)?.name || String(b.name || '').replace(/^Ấn\s+/i, ''));
      return ((bN && nameN.includes(bN)) ? 1 : 0) - ((aN && nameN.includes(aN)) ? 1 : 0);
    });
  }

  function pvBuildCarouselPriority(pinnedComp, ownedItems, maps, itemStats, equippedUnits, benchSlots, activeTraits) {
    const owned = pvNormalizeOwnedItems(ownedItems);
    const ownedCompCounts = new Map();
    for (const cApi of owned.components) ownedCompCounts.set(cApi, (ownedCompCounts.get(cApi) || 0) + 1);
    const itemStatsMap = new Map();
    const statsList = Array.isArray(itemStats?.items) ? itemStats.items : Array.isArray(itemStats) ? itemStats : [];
    for (const s of statsList) if (s?.apiName) itemStatsMap.set(s.apiName, s);

    const allComponents = Array.from(maps.compMap.values());
    if (!pinnedComp) {
      return allComponents
        .map((c) => ({
          componentApi: c.apiName,
          name: c.name,
          iconPath: c.iconPath || '',
          tier: /Spatula|FryingPan/i.test(c.apiName) ? 'A' : 'B',
          score: /BFSword|RecurveBow|NeedlesslyLargeRod|ChainVest|GiantsBelt/i.test(c.apiName) ? 2 : 1,
          canCraftNow: false,
          craftTargetApi: '',
          craftTarget: '',
          carryApi: '',
          carryName: '',
          missingCount: 0,
          reason: 'Chưa ghim đội hình — ưu tiên mảnh đa dụng',
        }))
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'vi'));
    }

    const needs = pvInferCompNeeds(pinnedComp, maps);
    const alloc = pvBuildItemAllocation(pinnedComp, ownedItems, maps, equippedUnits, benchSlots);
    const compStats = new Map();
    for (const c of allComponents) {
      compStats.set(c.apiName, { componentApi: c.apiName, name: c.name, iconPath: c.iconPath || '', score: 0, missingCount: 0, canCraftNow: false, bestCraft: null, emblemHint: '' });
    }
    const missingEmblems = pvRankEmblemsByTraits(
      Array.from(needs.emblems)
        .filter((id) => !owned.emblems.includes(id) && !alloc.fullItemApis.has(id))
        .map((id) => maps.emblemMap.get(id))
        .filter(Boolean),
      pinnedComp,
      activeTraits,
      maps
    );
    for (const emb of missingEmblems) {
      for (const cApi of emb.composition || []) {
        const slot = compStats.get(cApi);
        if (!slot) continue;
        slot.score += 5;
        slot.missingCount += 1;
        slot.emblemHint = emb.name;
        if (!slot.bestCraft) {
          slot.bestCraft = { priority: 5, itemApi: emb.apiName, itemName: emb.name, carryApi: pinnedComp.carries?.[0] || '', carryName: maps.champMap.get(pinnedComp.carries?.[0])?.name || '', canCraftNow: false };
        }
      }
    }
    if (missingEmblems.length > 0 && missingEmblems.every((e) => !Array.isArray(e.composition) || e.composition.length === 0)) {
      const firstEmb = missingEmblems[0];
      for (const slot of compStats.values()) {
        if (/Spatula|FryingPan/i.test(slot.componentApi)) {
          slot.score += 5;
          slot.missingCount += 1;
          slot.emblemHint = `Cơ hội ghép ${firstEmb.name}`;
        }
      }
    }
    const craftTargets = alloc.activeNeeds.filter((n) => Array.isArray(n.composition) && n.composition.length >= 2 && !n.isEmblem);
    for (const need of craftTargets) {
      const [a, b] = need.composition;
      const hasA = (ownedCompCounts.get(a) || 0) > 0;
      const hasB = (ownedCompCounts.get(b) || 0) > 0;
      const pairBonus = need.priority >= 3 ? 2 : 1;
      const handleSide = (pickApi, otherApi, hasOther) => {
        const slot = compStats.get(pickApi);
        if (!slot) return;
        const canFinishNow = pickApi === otherApi ? (ownedCompCounts.get(pickApi) || 0) >= 1 : hasOther;
        const stat = itemStatsMap.get(need.itemApi);
        const statBoost = stat && stat.avp != null && stat.avp <= 4.15 ? 0.6 : 0;
        slot.score += need.priority + (canFinishNow ? 4 : 0) + pairBonus + statBoost;
        slot.missingCount += 1;
        if (canFinishNow) slot.canCraftNow = true;
        const curBest = slot.bestCraft;
        const candRank = (canFinishNow ? 10 : 0) + need.priority;
        const curRank = curBest ? (curBest.canCraftNow ? 10 : 0) + curBest.priority : -1;
        if (candRank > curRank) {
          slot.bestCraft = { priority: need.priority, itemApi: need.itemApi, itemName: need.itemName, carryApi: need.carryApi, carryName: need.carryName, holderCount: need.holderCount, canCraftNow: canFinishNow };
        }
      };
      handleSide(a, b, hasB);
      if (b !== a) handleSide(b, a, hasA);
    }
    if (alloc.allUnitsFull) {
      for (const c of allComponents) {
        const slot = compStats.get(c.apiName);
        if (slot && slot.score === 0) slot.score = /Spatula|FryingPan/i.test(c.apiName) ? 2.5 : /BFSword|RecurveBow|NeedlesslyLargeRod|ChainVest|GiantsBelt/i.test(c.apiName) ? 1.5 : 1;
      }
    } else {
      for (const need of craftTargets) {
        for (const cApi of need.composition) {
          const slot = compStats.get(cApi);
          if (slot && slot.score === 0) { slot.score = 1.5; slot.missingCount = 1; }
        }
      }
    }
    const ranked = Array.from(compStats.values()).sort(
      (a, b) => b.score - a.score || (b.canCraftNow ? 1 : 0) - (a.canCraftNow ? 1 : 0) || a.name.localeCompare(b.name, 'vi')
    );
    return ranked.map((r, idx) => {
      let tier = 'C';
      const hasExactRecipe = Boolean(r.emblemHint && !r.emblemHint.startsWith('Cơ hội ghép '));
      if (alloc.allUnitsFull) tier = r.score >= 2 ? 'B' : 'C';
      else if (r.score > 0) {
        if (r.canCraftNow || hasExactRecipe || (idx < 2 && r.score >= 7)) tier = 'S';
        else if (r.emblemHint || r.score >= 5 || idx < 4) tier = 'A';
        else tier = 'B';
      }
      const slotNote = r.bestCraft && r.bestCraft.holderCount > 0 ? ` (${r.bestCraft.holderCount}/3)` : '';
      const carryText = r.bestCraft?.carryName ? ` cho ${r.bestCraft.carryName}${slotNote}` : '';
      let reason = alloc.allUnitsFull ? 'Đã đủ đồ chủ lực — lấy mảnh linh hoạt' : 'Ít dùng trong bài đã ghim';
      if (r.emblemHint) reason = hasExactRecipe ? `Ghép ${r.emblemHint}` : r.emblemHint;
      else if (r.canCraftNow && r.bestCraft) reason = `Ghép ngay ${r.bestCraft.itemName}${carryText}`;
      else if (r.bestCraft) reason = `Hướng tới ${r.bestCraft.itemName}${carryText}`;
      else if (r.score > 0 && !alloc.allUnitsFull) reason = 'Mảnh phụ của bài đang ghim';
      return {
        componentApi: r.componentApi,
        name: r.name,
        iconPath: r.iconPath,
        tier,
        score: Math.round(r.score * 10) / 10,
        canCraftNow: r.canCraftNow,
        craftTargetApi: r.bestCraft?.itemApi || '',
        craftTarget: r.bestCraft?.itemName || '',
        carryApi: r.bestCraft?.carryApi || '',
        carryName: r.bestCraft?.carryName || '',
        missingCount: r.missingCount,
        reason,
      };
    });
  }

  function pvBuildComponentCounts(ownedItems, benchSlots) {
    const counts = {};
    if (Array.isArray(benchSlots)) {
      for (const s of benchSlots) {
        const api = String(s?.itemApi || '').trim();
        if (!api || !/^DA_Component_/i.test(api)) continue;
        counts[api] = (counts[api] || 0) + 1;
      }
    }
    for (const api of ownedItems?.components || []) {
      if (api && !counts[api]) counts[api] = 1;
    }
    return counts;
  }

  function pvBuildCraftableNow(ownedItems, benchSlots, pinnedComp, maps, itemStats, equippedUnits) {
    const counts = pvBuildComponentCounts(ownedItems, benchSlots);
    if (!Object.keys(counts).length) return [];
    const alloc = pinnedComp ? pvBuildItemAllocation(pinnedComp, ownedItems, maps, equippedUnits, benchSlots) : null;
    const activeMap = new Map();
    if (alloc) {
      for (const n of alloc.activeNeeds) {
        if (!activeMap.has(n.itemApi) || n.priority > activeMap.get(n.itemApi).priority) activeMap.set(n.itemApi, n);
      }
    }
    const out = [];
    for (const [, it] of maps.completedMap.entries()) {
      const rec = Array.isArray(it.composition) ? it.composition : [];
      if (rec.length !== 2) continue;
      const [a, b] = rec;
      if (a === b ? (counts[a] || 0) < 2 : (counts[a] || 0) < 1 || (counts[b] || 0) < 1) continue;
      const hitActive = activeMap.get(it.apiName) || null;
      const alreadyFullOnly = Boolean(alloc?.fullItemApis.has(it.apiName));
      let tag = 'flex', tier = 'B', priority = 10, reason = 'Có thể ghép giữ máu ngay';
      if (hitActive) {
        const slotNote = hitActive.holderCount > 0 ? ` (${hitActive.holderCount}/3)` : '';
        const who = hitActive.carryName ? `cho ${hitActive.carryName}${slotNote}` : 'của bài đang ghim';
        if (hitActive.priority >= 3) { tag = 'bis'; tier = 'S'; priority = 100 + hitActive.priority * 5; reason = `Đồ chuẩn ghép ngay ${who}`; }
        else { tag = 'slam'; tier = 'A'; priority = 65 + hitActive.priority * 5; reason = hitActive.carryName ? `Ghép tiếp ${who}` : 'Đồ giữ máu / phụ trợ của bài đang ghim'; }
      } else if (alreadyFullOnly) {
        priority = 3;
        reason = 'Tướng cầm món này đã đủ 3 đồ — ưu tiên ghép đồ khác';
      }
      const objA = maps.compMap.get(a);
      const objB = maps.compMap.get(b);
      out.push({
        itemApi: it.apiName,
        name: it.name || it.apiName,
        iconPath: it.iconPath || '',
        tag,
        tier,
        priority,
        reason,
        pair: [
          { apiName: a, name: objA?.name || a, iconPath: objA?.iconPath || '' },
          { apiName: b, name: objB?.name || b, iconPath: objB?.iconPath || '' },
        ],
      });
    }
    out.sort((x, y) => y.priority - x.priority || x.name.localeCompare(y.name, 'vi'));
    return out.slice(0, 8);
  }

  const PV_ARTIFACT_ROLE_MAP = {
    ad: ['DA_Artifact_NavoriFlickerblade','DA_Artifact_GoldCollector','DA_Artifact_SnipersFocus','DA_Artifact_RapidFireCannon','DA_Artifact_GamblersBlade','DA_Artifact_Fishbones','DA_Artifact_WitsEnd','DA_Artifact_CappaJuice','DA_Artifact_InfinityForce','DA_Artifact_StatikkShiv'],
    ap: ['DA_Artifact_Manazane','DA_Artifact_Dawncore','DA_Artifact_LichBane','DA_Artifact_LudensTempest','DA_Artifact_BlightingJewel','DA_Artifact_HorizonFocus','DA_Artifact_ZhonyasParadox','DA_Artifact_StatikkShiv','DA_Artifact_EternalPact','DA_Artifact_CappaJuice','DA_Artifact_NavoriFlickerblade','DA_Artifact_InfinityForce'],
    fighter: ['DA_Artifact_DeathsDefiance','DA_Artifact_TitanicHydra','DA_Artifact_HellfireHatchet','DA_Artifact_SilvermereDawn','DA_Artifact_Hullcrusher','DA_Artifact_SeekersArmguard','DA_Artifact_Mittens','DA_Artifact_InfinityForce','DA_Artifact_ZhonyasParadox','DA_Item_Artifact_TalismanOfAscension'],
    tank: ['DA_Artifact_TheIndomitable','DA_Artifact_MogulsMail','DA_Artifact_LightshieldCrest','DA_Artifact_ForbiddenIdol','DA_Artifact_AegisOfDusk','DA_Artifact_AegisOfDawn','DA_Artifact_VoidGauntlet','DA_Artifact_Hullcrusher','DA_Item_Artifact_TalismanOfAscension'],
  };

  function pvGetChampRoleBuckets(champ) {
    const role = String(champ?.role || '');
    if (/Tank/i.test(role)) return ['tank'];
    if (/Fighter|Assassin/i.test(role)) return ['fighter'];
    if (/MagicMarksman/i.test(role)) return ['ad', 'ap'];
    if (/Marksman|AttackCaster|AttackSpecialist/i.test(role)) return ['ad'];
    if (/MagicCaster|MagicSpecialist|Hybrid/i.test(role)) return ['ap'];
    return ['ad', 'ap'];
  }

  function pvBuildSpecialSuggestions(pinnedComp, ownedItems, maps, allocInput, itemStats, equippedUnits, benchSlots, activeTraits) {
    if (!pinnedComp) return { emblems: [], artifacts: [], radiant: [] };
    const owned = pvNormalizeOwnedItems(ownedItems);
    const needs = pvInferCompNeeds(pinnedComp, maps);
    const alloc = allocInput || pvBuildItemAllocation(pinnedComp, ownedItems, maps, equippedUnits, benchSlots);
    const itemStatsMap = new Map();
    const statsList = Array.isArray(itemStats?.items) ? itemStats.items : Array.isArray(itemStats) ? itemStats : [];
    for (const s of statsList) if (s?.apiName) itemStatsMap.set(s.apiName, s);

    const emblems = pvRankEmblemsByTraits(
      Array.from(needs.emblems).map((api) => {
        const it = maps.emblemMap.get(api);
        if (!it) return null;
        const isOwned = owned.emblems.includes(api);
        return { apiName: api, itemApi: api, name: it.name || api, iconPath: it.iconPath || '', tier: isOwned ? 'B' : 'S', owned: isOwned, targetCarry: '', reason: isOwned ? 'Đã có Ấn này' : 'Ấn chuẩn nên ưu tiên nhất của bài' };
      }).filter(Boolean),
      pinnedComp,
      activeTraits,
      maps
    ).sort((a, b) => Number(a.owned) - Number(b.owned)).map(({ apiName, ...rest }) => rest);

    const openUnits = alloc.unitProgress.filter((u) => !u.isFull);
    const candUnits = openUnits.length ? openUnits : alloc.unitProgress;
    const artifacts = [], usedArt = new Set();
    for (const u of candUnits) {
      if (artifacts.length >= 4) break;
      const list = [];
      for (const b of pvGetChampRoleBuckets(maps.champMap.get(u.champApi))) for (const a of PV_ARTIFACT_ROLE_MAP[b] || []) if (!list.includes(a)) list.push(a);
      const ranked = list.filter((api) => maps.artifactMap.has(api) && !owned.artifacts.includes(api) && !usedArt.has(api)).map((api, idx) => {
        const st = itemStatsMap.get(api);
        const boost = st && Number(st.count || 0) >= 15 && st.avp != null ? Math.max(0, 4.5 - Number(st.avp)) * 4 : 0;
        return { api, score: 100 - idx * 3 + boost };
      }).sort((a, b) => b.score - a.score);
      let added = 0;
      for (const p of ranked) {
        if (added >= (u.isCarry ? 2 : 1) || artifacts.length >= 4) break;
        const it = maps.artifactMap.get(p.api);
        usedArt.add(p.api);
        const sn = !u.isFull && u.equippedCount > 0 ? ` (${u.equippedCount}/3)` : '';
        artifacts.push({ itemApi: p.api, name: it.name || p.api, iconPath: it.iconPath || '', tier: u.isFull ? 'B' : u.isCarry ? 'S' : 'A', owned: false, targetCarry: u.name, reason: u.isFull ? `Hợp ${u.name} (đã đủ 3/3 đồ)` : `Hợp ${u.name}${sn}` });
        added += 1;
      }
    }

    const radiant = [], usedRad = new Set();
    for (const n of alloc.activeNeeds) {
      if (radiant.length >= 4) break;
      const radApi = maps.baseToRadiant.get(n.itemApi);
      if (!radApi || usedRad.has(radApi) || owned.radiant.includes(radApi)) continue;
      const it = maps.radiantMap.get(radApi);
      if (!it) continue;
      usedRad.add(radApi);
      const sn = n.holderCount > 0 ? ` (${n.holderCount}/3)` : '';
      radiant.push({ itemApi: radApi, name: it.name || radApi, iconPath: it.iconPath || '', tier: n.priority >= 3 ? 'S' : 'A', owned: false, targetCarry: n.carryName || '', reason: n.carryName ? `Ánh Sáng chuẩn cho ${n.carryName}${sn}` : 'Ánh Sáng chuẩn cho bài' });
    }
    if (radiant.length < 3) {
      for (const fb of alloc.fullItemApis) {
        if (radiant.length >= 3) break;
        const radApi = maps.baseToRadiant.get(fb);
        if (!radApi || usedRad.has(radApi) || owned.radiant.includes(radApi)) continue;
        const it = maps.radiantMap.get(radApi);
        if (!it) continue;
        usedRad.add(radApi);
        radiant.push({ itemApi: radApi, name: it.name || radApi, iconPath: it.iconPath || '', tier: 'A', owned: false, targetCarry: '', reason: 'Nâng cấp thay đồ thường (cần Nam Châm)' });
      }
    }
    return { emblems, artifacts, radiant };
  }

  function pvIsFastLevelComp(pinnedComp) {
    if (!pinnedComp) return false;
    const txt = `${pinnedComp?.metaStats?.levelling || ''} ${pinnedComp?.name || ''}`.toLowerCase();
    if (/reroll|cham|slow\s*roll/.test(txt)) return false;
    return /fast\s*[89]|cap\s*[89]/.test(txt);
  }

  function pvGetChampTargetStar(champApi, pinnedComp, needs) {
    if (!needs || !champApi || !needs.champions.has(champApi)) return 0;
    if (needs.rerollTargets.has(champApi)) return 3;
    if (needs.carries.has(champApi)) return pvIsFastLevelComp(pinnedComp) ? 2 : 3;
    return 2;
  }

  function pvEvaluateLiveState(rawState, comps, gameData, itemStats) {
    const maps = pvBuildLookupMaps(gameData);
    const compList = Array.isArray(comps) ? comps : [];
    const ownedItems = pvNormalizeOwnedItems(rawState?.ownedItems);
    const ownedChamps = pvUniqueArr(rawState?.ownedChamps);
    const champStars = rawState?.champStars && typeof rawState.champStars === 'object' ? rawState.champStars : {};
    const pinnedComp = rawState?.pinnedCompId ? compList.find((c) => c && c.id === rawState.pinnedCompId) || null : null;
    const cvIn = rawState?.cvEvents || {};
    const benchSlots = Array.isArray(cvIn.itemBench?.slots) ? cvIn.itemBench.slots : [];
    const equippedUnits = Array.isArray(cvIn.equipped?.units) ? cvIn.equipped.units : [];
    const activeTraits = Array.isArray(cvIn.activeTraits?.traits) ? cvIn.activeTraits.traits : [];
    const ranked = pvRankComps(compList, ownedItems, ownedChamps, maps).map(({ comp, metaInfo, ...rest }) => rest);
    const allocation = pvBuildItemAllocation(pinnedComp, ownedItems, maps, equippedUnits, benchSlots);
    const carouselPriority = pvBuildCarouselPriority(pinnedComp, ownedItems, maps, itemStats, equippedUnits, benchSlots, activeTraits);
    const pinnedSummary = pinnedComp
      ? (() => {
          const mi = pvGetCompMetaInfo(pinnedComp);
          return {
            id: pinnedComp.id,
            name: pinnedComp.name,
            source: mi.source,
            tier: mi.tier,
            avp: mi.avp,
            top4: mi.top4,
            count: mi.count,
            hasRealStats: mi.hasRealStats,
            levelling: mi.levelling,
            carries: pvUniqueArr(pinnedComp.carries).map((id) => {
              const ch = maps.champMap.get(id);
              return ch ? { apiName: ch.apiName, name: ch.name, cost: ch.cost, iconPath: ch.iconPath } : { apiName: id, name: id, cost: 1, iconPath: '' };
            }),
            board: (pinnedComp.board || []).map((u) => {
              const ch = maps.champMap.get(u.championApiName);
              const needsP = pvInferCompNeeds(pinnedComp, maps);
              const targetStar = pvGetChampTargetStar(u.championApiName, pinnedComp, needsP);
              const starLevel = Number(champStars[u.championApiName] || 0);
              return {
                championApiName: u.championApiName,
                name: ch?.name || u.championApiName,
                cost: ch?.cost || 1,
                iconPath: ch?.iconPath || '',
                isCarry: Boolean(u.isCarry),
                isThreeStar: Boolean(u.isThreeStar),
                targetStar,
                starLevel,
                stopHighlight: Boolean(targetStar > 0 && starLevel >= targetStar),
                items: (u.items || []).map((itId) => {
                  const it = maps.allItemsMap.get(itId);
                  return it ? { apiName: it.apiName, name: it.name, iconPath: it.iconPath } : { apiName: itId, name: itId, iconPath: '' };
                }),
              };
            }),
            bisItems: pvUniqueArr(pinnedComp.bisItems).map((id) => {
              const it = maps.allItemsMap.get(id);
              return it ? { apiName: it.apiName, name: it.name, iconPath: it.iconPath } : { apiName: id, name: id, iconPath: '' };
            }),
          };
        })()
      : null;

    const componentCounts = pvBuildComponentCounts(ownedItems, benchSlots);
    const craftableNow = pvBuildCraftableNow(ownedItems, benchSlots, pinnedComp, maps, itemStats, equippedUnits);
    const specialSuggestions = pvBuildSpecialSuggestions(pinnedComp, ownedItems, maps, allocation, itemStats, equippedUnits, benchSlots, activeTraits);
    return {
      cvEvents: {
        shop: { visible: Boolean(cvIn.shop?.visible), updatedAt: cvIn.shop?.updatedAt || null, slots: Array.isArray(cvIn.shop?.slots) ? cvIn.shop.slots : [] },
        armory: { visible: Boolean(cvIn.armory?.visible), updatedAt: cvIn.armory?.updatedAt || null, items: Array.isArray(cvIn.armory?.items) ? cvIn.armory.items : [] },
        augments: { visible: Boolean(cvIn.augments?.visible), updatedAt: cvIn.augments?.updatedAt || null, cards: Array.isArray(cvIn.augments?.cards) ? cvIn.augments.cards : [] },
        itemBench: { visible: Boolean(cvIn.itemBench?.visible), updatedAt: cvIn.itemBench?.updatedAt || null, occupiedCol0: Number(cvIn.itemBench?.occupiedCol0 || 0), slots: benchSlots, items: Array.isArray(cvIn.itemBench?.items) ? cvIn.itemBench.items : [] },
        activeTraits: { visible: Boolean(cvIn.activeTraits?.visible), updatedAt: cvIn.activeTraits?.updatedAt || null, traits: Array.isArray(cvIn.activeTraits?.traits) ? cvIn.activeTraits.traits : [] },
        equipped: { visible: Boolean(cvIn.equipped?.visible), updatedAt: cvIn.equipped?.updatedAt || null, bars: Number(cvIn.equipped?.bars || 0), units: equippedUnits, items: Array.isArray(cvIn.equipped?.items) ? cvIn.equipped.items : [] },
      },
      derived: { topComps: ranked.slice(0, 5), rankedCount: ranked.length, carouselPriority, componentCounts, craftableNow, unitProgress: allocation.unitProgress, allUnitsFull: allocation.allUnitsFull, specialSuggestions, isFastComp: pvIsFastLevelComp(pinnedComp), suggestedLootTableId: null, pinnedCompSummary: pinnedSummary },
    };
  }

  function readHudStateLocal() {
    const raw = readStore(KEYS.hudState, {}) || {};
    const opacity = Math.min(100, Math.max(55, Number(raw.opacity) || 96));
    const pinned = raw.pinned !== false;
    const osRaw = raw.overlaySettings && typeof raw.overlaySettings === 'object' ? raw.overlaySettings : {};
    const overlaySettings = { ...DEFAULT_OVERLAY_SETTINGS, ...osRaw };
    if (/^f9$/i.test(String(overlaySettings.lockHotkey || ''))) overlaySettings.lockHotkey = 'Alt+L';
    const wlRaw = raw.widgetLayout && typeof raw.widgetLayout === 'object' ? raw.widgetLayout : {};
    const widgetLayout = {};
    for (const k of Object.keys(DEFAULT_WIDGET_LAYOUT)) {
      const def = DEFAULT_WIDGET_LAYOUT[k];
      const p = wlRaw[k] && typeof wlRaw[k] === 'object' ? wlRaw[k] : {};
      widgetLayout[k] = {
        x: Number.isFinite(Number(p.x)) ? Math.round(Number(p.x)) : def.x,
        y: Number.isFinite(Number(p.y)) ? Math.round(Number(p.y)) : def.y,
        opacity: p.opacity !== undefined ? Math.min(100, Math.max(55, Math.round(Number(p.opacity) || 95))) : def.opacity,
        enabled: p.enabled !== undefined ? Boolean(p.enabled) : def.enabled,
      };
    }
    return { opacity, pinned, overlaySettings, widgetLayout };
  }

  function writeHudStateLocal(patch = {}) {
    const cur = readHudStateLocal();
    const next = {
      opacity: patch.opacity !== undefined ? Math.min(100, Math.max(55, Math.round(Number(patch.opacity) || 96))) : cur.opacity,
      pinned: patch.pinned !== undefined ? Boolean(patch.pinned) : cur.pinned,
      overlaySettings: { ...cur.overlaySettings, ...(patch.overlaySettings || {}) },
      widgetLayout: patch.resetLayout ? JSON.parse(JSON.stringify(DEFAULT_WIDGET_LAYOUT)) : { ...cur.widgetLayout, ...(patch.widgetLayout || {}) },
    };
    if (/^f9$/i.test(String(next.overlaySettings.lockHotkey || ''))) next.overlaySettings.lockHotkey = 'Alt+L';
    if (patch.overlaySettings) {
      if (patch.overlaySettings.pinnedBoard !== undefined) next.widgetLayout['pinned-comp'].enabled = Boolean(patch.overlaySettings.pinnedBoard);
      if (patch.overlaySettings.carouselGuide !== undefined) next.widgetLayout['carousel-items'].enabled = Boolean(patch.overlaySettings.carouselGuide);
      if (patch.overlaySettings.lootTable !== undefined) next.widgetLayout['loot-table'].enabled = Boolean(patch.overlaySettings.lootTable);
    }
    writeStore(KEYS.hudState, next);
    return next;
  }

  function getLiveStateLocal() {
    const raw = readStore(KEYS.liveState, null);
    if (raw && typeof raw === 'object') {
      return {
        version: Number(raw.version || 1),
        pinnedCompId: raw.pinnedCompId || null,
        ownedItems: pvNormalizeOwnedItems(raw.ownedItems),
        ownedChamps: pvUniqueArr(raw.ownedChamps),
        champStars: raw.champStars && typeof raw.champStars === 'object' ? raw.champStars : {},
        cvEvents: raw.cvEvents || { shop: { visible: false, slots: [] }, armory: { visible: false, items: [] }, augments: { visible: false, cards: [] } },
        updatedAt: raw.updatedAt || new Date().toISOString(),
      };
    }
    return {
      version: 1,
      pinnedCompId: null,
      ownedItems: pvNormalizeOwnedItems({}),
      ownedChamps: [],
      champStars: {},
      cvEvents: { shop: { visible: false, slots: [] }, armory: { visible: false, items: [] }, augments: { visible: false, cards: [] } },
      updatedAt: new Date().toISOString(),
    };
  }

  function saveLiveStateLocal(next) {
    writeStore(KEYS.liveState, next);
  }

  function applyLiveItemsLocal(cur, payload) {
    const next = {
      ...cur,
      ownedItems: pvNormalizeOwnedItems(cur.ownedItems),
      ownedChamps: pvUniqueArr(cur.ownedChamps),
      champStars: { ...(cur.champStars || {}) },
    };
    if (payload.mode === 'toggle' && payload.category && payload.apiName) {
      const cat = String(payload.category);
      const id = String(payload.apiName);
      if (cat === 'champions') {
        const s = new Set(next.ownedChamps);
        if (s.has(id)) s.delete(id); else s.add(id);
        next.ownedChamps = Array.from(s);
      } else if (Object.prototype.hasOwnProperty.call(next.ownedItems, cat)) {
        const s = new Set(next.ownedItems[cat]);
        if (s.has(id)) s.delete(id); else s.add(id);
        next.ownedItems[cat] = Array.from(s);
      }
    } else if (payload.clearAll) {
      next.ownedItems = pvNormalizeOwnedItems({});
      next.ownedChamps = [];
      next.champStars = {};
    } else {
      if (payload.toggleChampStar) {
        const api = String(payload.toggleChampStar || '').trim();
        const maxStar = Number(payload.maxStar) >= 3 ? 3 : 2;
        if (api) {
          const curLv = Number(next.champStars[api] || 0);
          const nextLv = maxStar === 2 ? (curLv >= 2 ? 0 : 2) : (curLv < 2 ? 2 : curLv === 2 ? 3 : 0);
          if (nextLv > 0) next.champStars[api] = nextLv; else delete next.champStars[api];
        }
      }
      if (payload.champStars && typeof payload.champStars === 'object') {
        const cleaned = {};
        for (const [k, v] of Object.entries(payload.champStars)) {
          const n = Number(v);
          if (k && (n === 2 || n === 3)) cleaned[k] = n;
        }
        next.champStars = cleaned;
      }
      if (payload.ownedItems !== undefined) next.ownedItems = pvNormalizeOwnedItems(payload.ownedItems);
      if (payload.ownedChamps !== undefined) next.ownedChamps = pvUniqueArr(payload.ownedChamps);
      if (payload.addComponent && !next.ownedItems.components.includes(payload.addComponent)) next.ownedItems.components.push(payload.addComponent);
      if (payload.removeComponent) next.ownedItems.components = next.ownedItems.components.filter((x) => x !== payload.removeComponent);
    }
    next.version = Number(cur.version || 0) + 1;
    next.updatedAt = new Date().toISOString();
    return next;
  }

  function applyCvEventLocal(cur, payload) {
    const next = { ...cur, cvEvents: { ...(cur.cvEvents || {}) } };
    const type = String(payload.type || '').toLowerCase();
    if (type === 'clear') {
      next.cvEvents = {
        shop: { visible: false, slots: [] },
        armory: { visible: false, items: [] },
        augments: { visible: false, cards: [] },
        itemBench: { visible: false, occupiedCol0: 0, slots: [], items: [] },
        activeTraits: { visible: false, traits: [] },
        equipped: { visible: false, bars: 0, items: [], units: [] },
      };
    } else if (type === 'shop' || type === 'armory' || type === 'augments' || type === 'equipped') {
      next.cvEvents[type] = { ...payload, updatedAt: new Date().toISOString() };
    } else if (type === 'bench' || type === 'itembench') {
      next.cvEvents.itemBench = { ...payload, updatedAt: new Date().toISOString() };
    } else if (type === 'traits' || type === 'activetraits') {
      next.cvEvents.activeTraits = { ...payload, updatedAt: new Date().toISOString() };
    } else {
      if (payload.shop) next.cvEvents.shop = { ...payload.shop, updatedAt: new Date().toISOString() };
      if (payload.armory) next.cvEvents.armory = { ...payload.armory, updatedAt: new Date().toISOString() };
      if (payload.augments) next.cvEvents.augments = { ...payload.augments, updatedAt: new Date().toISOString() };
      if (payload.itemBench) next.cvEvents.itemBench = { ...payload.itemBench, updatedAt: new Date().toISOString() };
      if (payload.activeTraits) next.cvEvents.activeTraits = { ...payload.activeTraits, updatedAt: new Date().toISOString() };
    }
    next.version = Number(cur.version || 0) + 1;
    next.updatedAt = new Date().toISOString();
    return next;
  }

  const PIVOT_CALC = {
    SCORE_WEIGHTS: PIVOT_SCORE_WEIGHTS,
    DEFAULT_OVERLAY_SETTINGS,
    DEFAULT_WIDGET_LAYOUT,
    normalizeOwnedItems: pvNormalizeOwnedItems,
    buildLookupMaps: pvBuildLookupMaps,
    scoreComp: pvScoreComp,
    rankComps: pvRankComps,
    buildCarouselPriority: pvBuildCarouselPriority,
    buildCraftableNow: pvBuildCraftableNow,
    buildItemAllocation: pvBuildItemAllocation,
    buildSpecialSuggestions: pvBuildSpecialSuggestions,
    evaluateLiveState: pvEvaluateLiveState,
  };

  window.TFT_PIVOT_CALC = PIVOT_CALC;

  const adapter = {
    isWebMode: IS_WEB_MODE,
    hasServerGeminiKey: false,
    apiOrigin: IS_VERCEL_HOST ? window.location.origin : VERCEL_API_ORIGIN,
    handleApiJson,
    exportBackup,
    importBackup,
  };

  if (IS_WEB_MODE && typeof fetch === 'function') {
    fetch(resolveRemoteApiUrl('/api/health'))
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (info && info.serverHasGeminiKey) {
          adapter.hasServerGeminiKey = true;
          if (window.TFT_HUB?.chat?.syncUi) window.TFT_HUB.chat.syncUi();
        }
      })
      .catch(() => {});
  }

  window.TFT_WEB_ADAPTER = adapter;
})();
