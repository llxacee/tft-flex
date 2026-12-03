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
    patchAi: PREFIX + 'patch_ai',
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

  function getSecretsRaw() {
    const raw = readStore(KEYS.secrets, {}) || {};
    return {
      geminiApiKey: String(raw.geminiApiKey || ''),
      riotApiKey: String(raw.riotApiKey || ''),
    };
  }

  function saveSecretsRaw(patch) {
    const next = { ...getSecretsRaw(), ...patch };
    writeStore(KEYS.secrets, next);
    return next;
  }

  function buildPublicSettings() {
    const settings = getSettingsRaw();
    const secrets = getSecretsRaw();
    return {
      ...settings,
      hasGeminiKey: Boolean(secrets.geminiApiKey && secrets.geminiApiKey.trim()),
      maskedGeminiKey: maskApiKey(secrets.geminiApiKey),
      hasRiotKey: Boolean(secrets.riotApiKey && secrets.riotApiKey.trim()),
      maskedRiotKey: maskApiKey(secrets.riotApiKey),
    };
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

  async function handleApiJson(url, options = {}, networkFetchJson) {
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
      if (typeof body.geminiApiKey === 'string') secretPatch.geminiApiKey = body.geminiApiKey.trim();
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

    // 9. Gemini AI endpoints (injects visitor's own Gemini key from localStorage)
    if (pathname === '/api/ai/test' && method === 'POST') {
      const secrets = getSecretsRaw();
      const settings = getSettingsRaw();
      const keyToTest =
        typeof body.geminiApiKey === 'string' && body.geminiApiKey.trim()
          ? body.geminiApiKey.trim()
          : secrets.geminiApiKey;
      return networkFetchJson('/api/ai/test', {
        method: 'POST',
        body: JSON.stringify({
          geminiApiKey: keyToTest,
          preferredModel: settings.preferredModel,
          webStateless: true,
        }),
      });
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
      return networkFetchJson('/api/ai/analyze-match', {
        method: 'POST',
        body: JSON.stringify({
          ...body,
          geminiApiKey: secrets.geminiApiKey,
          preferredModel: settings.preferredModel,
          errorTags,
          imagesBase64,
          webStateless: true,
        }),
      });
    }

    if (pathname === '/api/ai/summarize-bot4' && method === 'POST') {
      const secrets = getSecretsRaw();
      const settings = getSettingsRaw();
      const mistakes = getMistakesLocal();
      const bot4Matches = getMatchesLocal().filter((m) => Number(m.rank) >= 6);
      return networkFetchJson('/api/ai/summarize-bot4', {
        method: 'POST',
        body: JSON.stringify({
          geminiApiKey: secrets.geminiApiKey,
          preferredModel: settings.preferredModel,
          matches: bot4Matches,
          allErrorTags: mistakes.errorTags,
          webStateless: true,
        }),
      });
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
          preferredModel: settings.preferredModel,
          webStateless: true,
        }),
      });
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

    if (pathname === '/api/ingame-info' && method === 'GET') {
      return {
        ok: true,
        mode: 'web',
        localUrl: window.location.origin,
        lanUrl: window.location.origin,
        allLanUrls: [window.location.origin],
        qrSvg: '',
      };
    }

    // 12. All remaining stateless endpoints go directly to the server
    return networkFetchJson(url, options);
  }

  function exportBackup() {
    const payload = {
      app: 'TFT FLEX',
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
    return true;
  }

  window.TFT_WEB_ADAPTER = {
    isWebMode: IS_WEB_MODE,
    handleApiJson,
    exportBackup,
    importBackup,
  };
})();
