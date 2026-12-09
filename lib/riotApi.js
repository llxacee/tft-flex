const PLATFORMS = {
  VN2: {
    label: 'VN2 — Việt Nam',
    platformHost: 'vn2.api.riotgames.com',
    accountHost: 'asia.api.riotgames.com',
    matchHost: 'sea.api.riotgames.com',
  },
  SG2: {
    label: 'SG2 — Đông Nam Á',
    platformHost: 'sg2.api.riotgames.com',
    accountHost: 'asia.api.riotgames.com',
    matchHost: 'sea.api.riotgames.com',
  },
  TW2: {
    label: 'TW2 — Đài Loan',
    platformHost: 'tw2.api.riotgames.com',
    accountHost: 'asia.api.riotgames.com',
    matchHost: 'sea.api.riotgames.com',
  },
  OC1: {
    label: 'OC1 — Châu Đại Dương',
    platformHost: 'oc1.api.riotgames.com',
    accountHost: 'asia.api.riotgames.com',
    matchHost: 'sea.api.riotgames.com',
  },
  KR: {
    label: 'KR — Hàn Quốc',
    platformHost: 'kr.api.riotgames.com',
    accountHost: 'asia.api.riotgames.com',
    matchHost: 'asia.api.riotgames.com',
  },
  JP1: {
    label: 'JP1 — Nhật Bản',
    platformHost: 'jp1.api.riotgames.com',
    accountHost: 'asia.api.riotgames.com',
    matchHost: 'asia.api.riotgames.com',
  },
  NA1: {
    label: 'NA1 — Bắc Mỹ',
    platformHost: 'na1.api.riotgames.com',
    accountHost: 'americas.api.riotgames.com',
    matchHost: 'americas.api.riotgames.com',
  },
  EUW1: {
    label: 'EUW1 — Tây Âu',
    platformHost: 'euw1.api.riotgames.com',
    accountHost: 'europe.api.riotgames.com',
    matchHost: 'europe.api.riotgames.com',
  },
};

const RANK_TIER_VI = {
  IRON: 'Sắt',
  BRONZE: 'Đồng',
  SILVER: 'Bạc',
  GOLD: 'Vàng',
  PLATINUM: 'Bạch Kim',
  EMERALD: 'Ngọc Lục Bảo',
  DIAMOND: 'Kim Cương',
  MASTER: 'Cao Thủ',
  GRANDMASTER: 'Đại Cao Thủ',
  CHALLENGER: 'Thách Đấu',
};

const LEGACY_ITEM_ALIASES = {
  guardianangel: 'edgeofnight',
  archangelsstaff: 'archangelsstaff',
  rapidfirecannon: 'redbuff',
  statikkshiv: 'statikkshiv',
  redemption: 'spiritvisage',
  frozenheart: 'protectorsvow',
  runaanshurricane: 'krakensfury',
  giant_slayer: 'giantslayer',
};

const PLATFORM_ALIASES = {
  NA: 'NA1',
  VN: 'VN2',
};

function normalizePlatformKey(region) {
  const raw = String(region || 'VN2').trim().toUpperCase();
  const aliased = PLATFORM_ALIASES[raw] || raw;
  return PLATFORMS[aliased] ? aliased : 'VN2';
}

function getPlatformConfig(region) {
  const key = normalizePlatformKey(region);
  return PLATFORMS[key] || PLATFORMS.VN2;
}

function parseRiotId(raw) {
  const s = String(raw || '').trim();
  const hashIdx = s.lastIndexOf('#');
  if (hashIdx <= 0 || hashIdx === s.length - 1) {
    throw new Error('Riot ID cần đúng dạng TênInGame#Tag (ví dụ: Faker#VN2).');
  }
  const gameName = s.slice(0, hashIdx).trim();
  const tagLine = s.slice(hashIdx + 1).trim();
  if (!gameName || !tagLine) {
    throw new Error('Riot ID cần đúng dạng TênInGame#Tag (ví dụ: Faker#VN2).');
  }
  return { gameName, tagLine };
}

function classifyRiotErrorCode(err) {
  if (err?.name === 'AbortError') return 'timeout';
  const st = Number(err?.status);
  if (st === 401 || st === 403) return 'key_expired';
  if (st === 404) return 'not_found';
  if (st === 429) return 'rate_limit';
  if (err?.code === 'missing_key') return 'missing_key';
  return 'network';
}

function mapRiotError(err) {
  if (err?.name === 'AbortError') {
    return 'Hết thời gian chờ phản hồi từ máy chủ Riot. Vui lòng thử lại.';
  }
  const st = err?.status;
  if (st === 401 || st === 403) {
    return 'Mã kết nối Riot không đúng hoặc đã hết hạn 24 giờ. Hãy lấy mã mới từ trang Riot và dán lại.';
  }
  if (st === 404) {
    return 'Không tìm thấy tài khoản Riot ID này. Hãy kiểm tra lại đúng Tên#Tag và máy chủ.';
  }
  if (st === 429) {
    return 'Đang đồng bộ hơi nhanh quá giới hạn của Riot. Hãy đợi khoảng 10 giây rồi bấm lại.';
  }
  return err?.message || 'Không thể kết nối tới máy chủ Riot.';
}

async function riotFetchJson(url, apiKey, timeoutMs = 15000) {
  const key = String(apiKey || '').trim();
  if (!key) {
    const missingErr = new Error('Bạn chưa nhập mã kết nối Riot (RGAPI-...).');
    missingErr.status = 400;
    missingErr.code = 'missing_key';
    throw missingErr;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'X-Riot-Token': key,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      const msg = data?.status?.message || text || `HTTP ${res.status}`;
      const err = new Error(msg);
      err.status = res.status;
      if (res.status === 429) {
        const ra = Number(res.headers.get('retry-after'));
        err.retryAfterSec = Number.isFinite(ra) && ra > 0 ? ra : 10;
      }
      throw err;
    }
    return data;
  } catch (err) {
    const wrapped = new Error(mapRiotError(err));
    wrapped.status = err?.status || 0;
    wrapped.code = classifyRiotErrorCode(err);
    if (err?.retryAfterSec) wrapped.retryAfterSec = err.retryAfterSec;
    throw wrapped;
  } finally {
    clearTimeout(timer);
  }
}

let riotThrottleQueue = Promise.resolve();
let lastRiotRequestAt = 0;

function riotFetchJsonThrottled(url, apiKey, timeoutMs = 15000, minIntervalMs = 1300) {
  const task = riotThrottleQueue.then(async () => {
    const now = Date.now();
    const waitMs = Math.max(0, lastRiotRequestAt + minIntervalMs - now);
    if (waitMs > 0) {
      await sleep(waitMs);
    }
    lastRiotRequestAt = Date.now();
    return riotFetchJson(url, apiKey, timeoutMs);
  });
  riotThrottleQueue = task.catch(() => {});
  return task;
}

function roundNumberToStage(lastRound) {
  const n = Number(lastRound);
  if (!Number.isFinite(n) || n < 1) return '';
  if (n <= 4) return `1-${n}`;
  const stage = Math.floor((n - 5) / 7) + 2;
  const round = ((n - 5) % 7) + 1;
  return `${stage}-${round}`;
}

function translateRankTier(tier) {
  if (!tier) return '';
  return RANK_TIER_VI[String(tier).toUpperCase()] || String(tier);
}

function styleToTierKey(style) {
  const n = Number(style) || 0;
  if (n >= 5) return 'unique';
  if (n === 4) return 'prismatic';
  if (n === 3) return 'gold';
  if (n === 2) return 'silver';
  return 'bronze';
}

function stripIdentifier(raw) {
  return String(raw || '')
    .replace(/^(DA_|TFT\d*_Item_|TFT_Item_|TFT\d*_|TFT_Set\d*_)/i, '')
    .replace(/_Emblem$/i, 'emblem')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
}

function buildLookupMaps(gameData) {
  const champions = gameData?.champions || [];
  const traits = gameData?.traits || [];
  const augments = gameData?.augments || [];
  const allItems = [
    ...(gameData?.completedItems || []),
    ...(gameData?.artifacts || []),
    ...(gameData?.emblems || []),
    ...(gameData?.radiantItems || []),
    ...(gameData?.components || []),
  ];

  const champExact = new Map();
  const champLower = new Map();
  const champStem = new Map();
  for (const c of champions) {
    champExact.set(c.apiName, c);
    champLower.set(String(c.apiName).toLowerCase(), c);
    champStem.set(stripIdentifier(c.apiName), c);
    champStem.set(stripIdentifier(c.name), c);
  }

  const itemExact = new Map();
  const itemLower = new Map();
  const itemStem = new Map();
  for (const it of allItems) {
    itemExact.set(it.apiName, it);
    itemLower.set(String(it.apiName).toLowerCase(), it);
    itemStem.set(stripIdentifier(it.apiName), it);
  }

  const traitExact = new Map();
  const traitLower = new Map();
  const traitStem = new Map();
  for (const tr of traits) {
    traitExact.set(tr.apiName, tr);
    traitLower.set(String(tr.apiName).toLowerCase(), tr);
    traitStem.set(stripIdentifier(tr.apiName), tr);
  }

  const augExact = new Map();
  const augLower = new Map();
  const augStem = new Map();
  for (const aug of augments) {
    augExact.set(aug.apiName, aug);
    augLower.set(String(aug.apiName).toLowerCase(), aug);
    augStem.set(stripIdentifier(aug.apiName), aug);
  }

  const resolveChamp = (id) => {
    if (!id) return null;
    if (champExact.has(id)) return champExact.get(id);
    const low = String(id).toLowerCase();
    if (champLower.has(low)) return champLower.get(low);
    const stem = stripIdentifier(id);
    if (champStem.has(stem)) return champStem.get(stem);
    const noDigits = stem.replace(/\d+$/, '');
    for (const [k, v] of champStem.entries()) {
      if (k.replace(/\d+$/, '') === noDigits) return v;
    }
    return null;
  };

  const resolveItem = (id) => {
    if (!id) return null;
    if (itemExact.has(id)) return itemExact.get(id);
    const low = String(id).toLowerCase();
    if (itemLower.has(low)) return itemLower.get(low);
    let stem = stripIdentifier(id);
    if (LEGACY_ITEM_ALIASES[stem]) stem = LEGACY_ITEM_ALIASES[stem];
    if (itemStem.has(stem)) return itemStem.get(stem);
    return null;
  };

  const resolveTrait = (id) => {
    if (!id) return null;
    if (traitExact.has(id)) return traitExact.get(id);
    const low = String(id).toLowerCase();
    if (traitLower.has(low)) return traitLower.get(low);
    const stem = stripIdentifier(id);
    if (traitStem.has(stem)) return traitStem.get(stem);
    return null;
  };

  const resolveAugment = (id) => {
    if (!id) return null;
    if (augExact.has(id)) return augExact.get(id);
    const low = String(id).toLowerCase();
    if (augLower.has(low)) return augLower.get(low);
    const stem = stripIdentifier(id);
    if (augStem.has(stem)) return augStem.get(stem);
    return null;
  };

  return { itemExact, resolveChamp, resolveItem, resolveTrait, resolveAugment };
}

function classifyItemRole(item) {
  if (!item) return 'flex';
  const text = `${item.apiName || ''} ${item.name || ''} ${(item.statsText || []).join(' ')} ${item.desc || ''}`;
  if (
    /Warmog|Gargoyle|Crownguard|Bramble|DragonsClaw|Sunfire|Evenshroud|ProtectorsVow|Steadfast|SpiritVisage|IonicSpark|Thú Tượng|Giáp Máu|Vuốt Rồng|Áo Choàng Gai|Giáp Lửa|Giáp Tâm Linh|Vương Miện Hoàng Gia/i.test(
      text
    )
  ) {
    return 'tank';
  }
  if (/HandOfJustice|Guardbreaker|StrikersFlail|Quicksilver|Bàn Tay Công Lý|Chùy|Khăn Giải Thuật/i.test(text)) {
    return 'flex';
  }
  if (
    /SMPT|BlueBuff|JeweledGauntlet|Rabadon|Archangel|Nashor|Morello|VoidStaff|AdaptiveHelm|HextechGunblade|SpearOfShojin|Bùa Xanh|Găng Bảo Thạch|Mũ Phù Thủy|Quyền Trượng|Nanh Nashor|Quỷ Thư|Trượng Hư Vô|Shojin/i.test(
      text
    )
  ) {
    return 'ap';
  }
  if (
    /SMCK|TĐĐ|Chí Mạng|InfinityEdge|Guinsoo|Deathblade|LastWhisper|RedBuff|Kraken|GiantSlayer|Bloodthirster|Sterak|Titans|EdgeOfNight|Cuồng Đao|Vô Cực|Cung Xanh|Kiếm Tử Thần|Bùa Đỏ|Diệt Khổng Lồ|Huyết Kiếm|Quyền Năng/i.test(
      text
    )
  ) {
    return 'ad';
  }
  return 'flex';
}

function scoreToGrade(score) {
  if (score >= 90) return 'S';
  if (score >= 78) return 'A';
  if (score >= 62) return 'B';
  if (score >= 45) return 'C';
  return 'D';
}

function detectTempoType(comp, compName) {
  const raw = `${comp?.metaStats?.levelling || ''} ${compName || ''}`;
  if (/Fast 9/i.test(raw)) return 'Fast 9';
  if (/Reroll Cấp [56]|lvl [56]/i.test(raw)) return 'Reroll Cấp 5/6';
  if (/Reroll Cấp 7|lvl 7/i.test(raw)) return 'Reroll Cấp 7';
  return 'Fast 8';
}

function detectComp(units, activeTraits, comps) {
  const unitSet = new Set(units.map((u) => u.apiName).filter(Boolean));
  let bestComp = null;
  let bestScore = 0;

  for (const c of comps || []) {
    const boardIds = new Set((c.board || []).map((b) => b.championApiName).filter(Boolean));
    const carryIds = new Set(c.carries || []);
    if (boardIds.size === 0) continue;

    let overlap = 0;
    for (const id of unitSet) {
      if (boardIds.has(id)) overlap += 1;
    }
    let carryHit = 0;
    for (const id of carryIds) {
      if (unitSet.has(id)) carryHit += 1;
    }

    const ratio = overlap / boardIds.size;
    if (overlap >= 4 || (overlap >= 3 && ratio >= 0.45 && carryHit >= 1)) {
      const score = overlap * 10 + carryHit * 4 + ratio * 5;
      if (score > bestScore) {
        bestScore = score;
        bestComp = c;
      }
    }
  }

  if (bestComp) {
    return { matchedComp: bestComp, compName: bestComp.name };
  }

  const topTrait = activeTraits.find((t) => t.tierKey !== 'unique') || activeTraits[0];
  const topCarry = units.find((u) => u.items.length >= 2) || units[0];
  const parts = [];
  if (topTrait) parts.push(`${topTrait.numUnits} ${topTrait.name}`);
  if (topCarry) parts.push(topCarry.name);
  return {
    matchedComp: null,
    compName: parts.join(' — ') || 'Đội hình tự do',
  };
}

function evaluateItemsFromUnits(units, matchedComp, itemExact) {
  let carryUnit = null;
  let tankUnit = null;

  const equippedUnits = units.filter((u) => u.items.length > 0);

  // Pick main offensive carry unit
  for (const u of equippedUnits) {
    const offCount = u.items.filter((it) => classifyItemRole(itemExact.get(it.apiName) || it) !== 'tank').length;
    if (offCount > 0 && (!carryUnit || u.items.length > carryUnit.items.length)) {
      carryUnit = u;
    }
  }
  if (!carryUnit && equippedUnits.length) {
    carryUnit = equippedUnits[0];
  }

  // Pick main tank unit (different from carryUnit if possible)
  for (const u of equippedUnits) {
    if (carryUnit && u.apiName === carryUnit.apiName && equippedUnits.length > 1) continue;
    const tankCount = u.items.filter((it) => classifyItemRole(itemExact.get(it.apiName) || it) === 'tank').length;
    if (tankCount > 0 && (!tankUnit || tankCount > tankUnit._tankCount || u.items.length > tankUnit.items.length)) {
      tankUnit = { ...u, _tankCount: tankCount };
    }
  }

  const carryItems = (carryUnit?.items || []).slice(0, 3).map((i) => i.apiName);
  const tankItems = (tankUnit?.items || []).slice(0, 3).map((i) => i.apiName);

  const referenceBis = matchedComp?.bisItems || [];
  const referenceTank = matchedComp?.slamItems || [];
  const refCarryRoles = new Set(
    referenceBis.map((id) => classifyItemRole(itemExact.get(id))).filter((r) => r !== 'flex')
  );

  const carryEval = (carryUnit?.items || []).slice(0, 3).map((it) => {
    const full = itemExact.get(it.apiName) || it;
    if (referenceBis.length === 0) {
      const r = classifyItemRole(full);
      return {
        apiName: it.apiName,
        name: it.name,
        iconPath: it.iconPath,
        status: r === 'tank' ? 'off' : 'good',
        label: r === 'tank' ? 'Đồ Tank' : 'Đồ công',
      };
    }
    if (referenceBis.includes(it.apiName)) {
      return { apiName: it.apiName, name: it.name, iconPath: it.iconPath, status: 'bis', label: 'Chuẩn BIS' };
    }
    const role = classifyItemRole(full);
    if (role === 'flex' || refCarryRoles.has(role)) {
      return { apiName: it.apiName, name: it.name, iconPath: it.iconPath, status: 'good', label: 'Thay ổn' };
    }
    return { apiName: it.apiName, name: it.name, iconPath: it.iconPath, status: 'off', label: 'Lệch đồ' };
  });

  const tankEval = (tankUnit?.items || []).slice(0, 3).map((it) => {
    const full = itemExact.get(it.apiName) || it;
    if (referenceTank.includes(it.apiName)) {
      return { apiName: it.apiName, name: it.name, iconPath: it.iconPath, status: 'bis', label: 'Chuẩn Tank' };
    }
    const role = classifyItemRole(full);
    if (role === 'tank' || role === 'flex') {
      return { apiName: it.apiName, name: it.name, iconPath: it.iconPath, status: 'good', label: 'Thủ ổn' };
    }
    return { apiName: it.apiName, name: it.name, iconPath: it.iconPath, status: 'off', label: 'Lệch thủ' };
  });

  let scorePct = null;
  if (carryEval.length || tankEval.length) {
    const carryAvg = carryEval.length
      ? carryEval.reduce((acc, x) => acc + (x.status === 'bis' ? 100 : x.status === 'good' ? 70 : 25), 0) / carryEval.length
      : null;
    const tankAvg = tankEval.length
      ? tankEval.reduce((acc, x) => acc + (x.status === 'bis' ? 100 : x.status === 'good' ? 80 : 25), 0) / tankEval.length
      : null;
    if (carryAvg !== null && tankAvg !== null) scorePct = Math.round(carryAvg * 0.7 + tankAvg * 0.3);
    else scorePct = Math.round(carryAvg !== null ? carryAvg : tankAvg);
  }

  const missingBis = referenceBis.filter((id) => !carryItems.includes(id));
  let comment = 'Không phát hiện trang bị hoàn chỉnh trên bàn cờ trận này.';
  if (scorePct !== null) {
    if (scorePct >= 90) {
      comment = `Trang bị trên ${carryUnit?.name || 'chủ lực'} rất chuẩn BIS, tối đa hóa được sát thương lẫn gánh đội.`;
    } else if (scorePct >= 70) {
      comment = matchedComp
        ? `Đồ trên ${carryUnit?.name || 'chủ lực'} dùng ổn so với ${matchedComp.name}, chỉ lệch nhẹ vài mảnh ghép.`
        : `Trang bị lắp đúng vai trò công/thủ trên ${carryUnit?.name || 'chủ lực'}.`;
    } else {
      comment = `Trang bị trên ${carryUnit?.name || 'chủ lực'} bị lệch vai trò so với bài chơi, dễ hụt sát thương cuối trận.`;
    }
  }

  return {
    carryItems,
    tankItems,
    carryUnitName: carryUnit?.name || '',
    tankUnitName: tankUnit?.name || '',
    itemsReview: {
      scorePct,
      grade: scorePct !== null ? scoreToGrade(scorePct) : null,
      carryEval,
      tankEval,
      referenceBis,
      referenceTank,
      missingBis,
      comment,
    },
  };
}

function buildAutoMatchReview({ rank, level, lastRound, lastRoundLabel, goldLeft, units, matchedComp, compName, itemsReview }) {
  // 1. Đầu trận (ước lượng từ thời điểm dừng chân & thứ hạng)
  let earlyScore = rank <= 4 ? 76 : rank === 5 ? 68 : 54;
  if (lastRound > 0 && lastRound <= 24 && rank >= 6) earlyScore = 44;
  const earlyComment =
    lastRound > 0 && lastRound <= 24 && rank >= 6
      ? `Dừng chân khá sớm (vòng ${lastRoundLabel}), dấu hiệu bị mất nhiều máu từ đầu trận. (Ước lượng từ Riot — có thể bấm "Nạp vào Mổ băng" để bổ sung).`
      : rank <= 4
        ? `Giữ nhịp tốt để trụ sâu tới vòng ${lastRoundLabel || 'cuối'}. (Ước lượng từ Riot — bấm "Nạp vào Mổ băng" nếu muốn ghi thêm vòng 2).`
        : `Trận out top dừng ở vòng ${lastRoundLabel || '?'}, cần rà lại cách giữ máu vòng 2. (Ước lượng từ Riot).`;

  // 2. Giữa trận (ước lượng từ cấp độ & vàng dư)
  let midScore = rank <= 4 ? 78 : rank === 5 ? 66 : 56;
  if (goldLeft >= 20 && rank >= 6) midScore -= 10;
  const midComment =
    goldLeft >= 20 && rank >= 6
      ? `Chết ở vòng ${lastRoundLabel || '?'} khi còn dư tới ${goldLeft} vàng — dấu hiệu xả tiền trễ hoặc giữ kinh tế chưa đúng lúc.`
      : `Đạt cấp ${level} ở vòng ${lastRoundLabel || '?'} — (Ước lượng từ Riot, có thể bấm "Nạp vào Mổ băng" để đánh giá thêm độ tranh bài).`;

  // 3. Cuối trận (đo trực tiếp từ bàn cờ thật: số sao chủ lực, cấp, vàng dư)
  const equippedUnits = units.filter((u) => u.items.length >= 2);
  const oneStarCarries = equippedUnits.filter((u) => u.tier <= 1);
  const threeStarCount = units.filter((u) => u.tier >= 3).length;
  let lateScore = 70;
  if (oneStarCarries.length > 0) lateScore -= 22;
  else if (equippedUnits.length > 0) lateScore += 14;
  if (level >= 9) lateScore += 10;
  else if (level <= 7 && rank >= 6) lateScore -= 8;
  if (threeStarCount > 0) lateScore += 8;
  if (goldLeft >= 20 && rank >= 6) lateScore -= 14;
  lateScore = Math.max(25, Math.min(100, lateScore));

  let lateComment = '';
  if (goldLeft >= 20 && rank >= 6) {
    lateComment = `Chết sớm với ${goldLeft} vàng còn trong túi và ${oneStarCarries.length ? `${oneStarCarries.map((u) => u.name).join(', ')} vẫn 1★` : 'chưa kịp nâng cấp khung'}.`;
  } else if (oneStarCarries.length > 0) {
    lateComment = `Kết trận ở cấp ${level} nhưng chủ lực cầm đồ (${oneStarCarries.map((u) => u.name).join(', ')}) vẫn kẹt 1★ nên thiếu sức gánh.`;
  } else if (rank <= 4) {
    lateComment = `Khung bài cấp ${level} nâng sao ổn định (${threeStarCount ? `${threeStarCount} tướng 3★` : 'đủ 2★ chủ lực'}) để chốt Top ${rank}.`;
  } else {
    lateComment = `Kết trận ở cấp ${level} (vòng ${lastRoundLabel || '?'}) vẫn chưa đủ đột phá để vào Top 4.`;
  }

  // 4. Tempo Roll đánh giá theo nhịp bài
  const effectiveType = detectTempoType(matchedComp, compName);
  const benchmarkStage =
    effectiveType === 'Fast 9' ? '5-1' : effectiveType === 'Reroll Cấp 5/6' ? '4-1' : effectiveType === 'Reroll Cấp 7' ? '4-5' : '4-2';

  let tempoStatus = 'ontime';
  let tempoLabel = '✅ Nhịp ổn định theo bài';
  let tempoScore = 82;
  let tempoComment = `Đạt cấp ${level} ở vòng ${lastRoundLabel || '?'}, phù hợp với khung ${effectiveType}.`;

  if (goldLeft >= 20 && rank >= 6) {
    tempoStatus = 'very_slow';
    tempoLabel = `🚨 Om tiền chết (${goldLeft}v dư)`;
    tempoScore = 40;
    tempoComment = `Dừng ở vòng ${lastRoundLabel || '?'} với ${goldLeft} vàng chưa kịp roll — xả tiền chậm nhịp hơn tốc độ mất máu của lobby.`;
  } else if (oneStarCarries.length > 0 && rank >= 6) {
    tempoStatus = 'slow';
    tempoLabel = '⚠️ Roll thiếu / Chưa kịp 2★';
    tempoScore = 54;
    tempoComment = `Đến vòng ${lastRoundLabel || '?'} (cấp ${level}) vẫn kẹt ${oneStarCarries[0].name} 1★; cần roll sớm hơn hoặc xoay bài thoáng hơn.`;
  } else if (effectiveType === 'Fast 8' && level < 8 && lastRound >= 26) {
    tempoStatus = 'slow';
    tempoLabel = '⚠️ Chậm lên cấp 8';
    tempoScore = 58;
    tempoComment = `Bài ${effectiveType} cần lên cấp 8 quanh vòng 4-2, nhưng kết trận ở vòng ${lastRoundLabel} mới cấp ${level}.`;
  } else if (rank <= 4 && level >= 8) {
    tempoScore = 90;
    tempoComment = `Giữ nhịp lên cấp ${level} tới vòng ${lastRoundLabel || '?'} ổn định, hoàn thiện khung ${effectiveType} để vào Top ${rank}.`;
  }

  const activeScores = [earlyScore, midScore, lateScore, tempoScore];
  if (itemsReview.scorePct !== null) activeScores.push(itemsReview.scorePct);
  const overallScore = Math.round(activeScores.reduce((a, b) => a + b, 0) / activeScores.length);

  return {
    source: 'riot',
    autoEstimated: true,
    matchedCompName: matchedComp?.name || '',
    early: { score: earlyScore, grade: scoreToGrade(earlyScore), comment: earlyComment },
    mid: { score: midScore, grade: scoreToGrade(midScore), comment: midComment },
    late: { score: lateScore, grade: scoreToGrade(lateScore), comment: lateComment },
    tempo: {
      effectiveType,
      benchmarkStage,
      actualStage: lastRoundLabel ? `Vòng ${lastRoundLabel} (Cấp ${level})` : `Cấp ${level}`,
      status: tempoStatus,
      statusLabel: tempoLabel,
      score: tempoScore,
      grade: scoreToGrade(tempoScore),
      comment: tempoComment,
    },
    items: itemsReview,
    overall: { score: overallScore, grade: scoreToGrade(overallScore) },
  };
}

function transformRiotMatch(rawMatch, puuid, gameData, comps) {
  const info = rawMatch?.info || {};
  const matchId = rawMatch?.metadata?.match_id || `m_${Date.now()}`;
  const participants = Array.isArray(info.participants) ? info.participants : [];
  const p = participants.find((x) => x.puuid === puuid);
  if (!p) return null;

  const { itemExact, resolveChamp, resolveItem, resolveTrait } = buildLookupMaps(gameData);

  const units = (p.units || [])
    .map((u) => {
      const ch = resolveChamp(u.character_id);
      const items = (u.itemNames || [])
        .map((id) => {
          const it = resolveItem(id);
          return {
            apiName: it?.apiName || id,
            name: it?.name || id.replace(/^(DA_|TFT\d*_Item_|TFT_Item_)/i, ''),
            iconPath: it?.iconPath || '',
          };
        })
        .slice(0, 3);
      return {
        characterId: u.character_id,
        apiName: ch?.apiName || u.character_id,
        name: ch?.name || String(u.character_id || '').replace(/^(DA_|TFT\d*_)/i, ''),
        cost: ch?.cost || Math.max(1, (Number(u.rarity) || 0) + 1),
        tier: Number(u.tier) || 1,
        iconPath: ch?.iconPath || '',
        items,
      };
    })
    .sort((a, b) => b.items.length - a.items.length || b.cost - a.cost || b.tier - a.tier);

  const activeTraits = (p.traits || [])
    .filter((t) => Number(t.tier_current) > 0)
    .map((t) => {
      const tr = resolveTrait(t.name);
      return {
        apiName: tr?.apiName || t.name,
        name: tr?.name || String(t.name || '').replace(/^(DA_|TFT\d*_)/i, ''),
        numUnits: Number(t.num_units) || 0,
        tierCurrent: Number(t.tier_current) || 1,
        style: Number(t.style) || 1,
        tierKey: styleToTierKey(t.style),
        iconPath: tr?.iconPath || '',
      };
    })
    .sort((a, b) => b.style - a.style || b.numUnits - a.numUnits);

  const { matchedComp, compName } = detectComp(units, activeTraits, comps);
  const itemResult = evaluateItemsFromUnits(units, matchedComp, itemExact);

  const rank = Number(p.placement) || 8;
  const level = Number(p.level) || 7;
  const lastRound = Number(p.last_round) || 0;
  const lastRoundLabel = roundNumberToStage(lastRound);
  const goldLeft = Number(p.gold_left) || 0;
  const queueId = Number(info.queue_id) || 0;
  const mode = queueId === 1100 ? 'Rank' : queueId === 1160 ? 'Cặp Đôi' : 'Thường';

  const matchReview = buildAutoMatchReview({
    rank,
    level,
    lastRound,
    lastRoundLabel,
    goldLeft,
    units,
    matchedComp,
    compName,
    itemsReview: itemResult.itemsReview,
  });

  // Tự động gợi ý thẻ lỗi Bot 4 từ số liệu thật của Riot
  const suggestedErrors = [];
  if (rank >= 6) {
    if (goldLeft >= 20) suggestedErrors.push('e_late_roll');
    if (itemResult.itemsReview.scorePct !== null && itemResult.itemsReview.scorePct < 60) {
      suggestedErrors.push('e_wrong_items');
    }
    if (lastRound > 0 && lastRound <= 25) suggestedErrors.push('e_weak_board');
    if (units.some((u) => u.items.length >= 2 && u.tier <= 1)) {
      suggestedErrors.push('e_greedy_lvl');
    }
  }

  const createdAt = info.game_datetime ? new Date(info.game_datetime).toISOString() : new Date().toISOString();

  return {
    id: `riot_${matchId}`,
    rank,
    compName,
    augments: [],
    mode,
    errorTagIds: suggestedErrors,
    description: '',
    screenshots: [],
    aiAnalysis: null,
    matchReview,
    riotData: {
      matchId,
      level,
      lastRound,
      lastRoundLabel,
      goldLeft,
      playersEliminated: Number(p.players_eliminated) || 0,
      totalDamageToPlayers: Number(p.total_damage_to_players) || 0,
      queueId,
      gameLengthSec: Math.round(Number(info.game_length) || 0),
      carryItems: itemResult.carryItems,
      tankItems: itemResult.tankItems,
      units,
      traits: activeTraits,
    },
    createdAt,
  };
}

async function lookupRiotProfile({ apiKey, riotId, region = 'VN2', throttled = false }) {
  const cfg = getPlatformConfig(region);
  const { gameName, tagLine } = parseRiotId(riotId);
  const fetcher = throttled ? riotFetchJsonThrottled : riotFetchJson;
  const accountUrl = `https://${cfg.accountHost}/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`;
  const account = await fetcher(accountUrl, apiKey, 15000);
  if (!account?.puuid) {
    throw new Error('Không lấy được thông tin tài khoản Riot.');
  }

  let rankText = 'Chưa xếp hạng';
  let lp = 0;
  let wins = 0;
  let losses = 0;

  try {
    const leagueUrl = `https://${cfg.platformHost}/tft/league/v1/by-puuid/${encodeURIComponent(account.puuid)}`;
    const entries = await fetcher(leagueUrl, apiKey, 12000);
    if (Array.isArray(entries)) {
      const ranked = entries.find((e) => e.queueType === 'RANKED_TFT') || entries[0];
      if (ranked && ranked.tier) {
        const tierVi = translateRankTier(ranked.tier);
        const isApex = ['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(String(ranked.tier).toUpperCase());
        rankText = isApex ? `${tierVi} • ${ranked.leaguePoints} LP` : `${tierVi} ${ranked.rank} • ${ranked.leaguePoints} LP`;
        lp = Number(ranked.leaguePoints) || 0;
        wins = Number(ranked.wins) || 0;
        losses = Number(ranked.losses) || 0;
      }
    }
  } catch (err) {
    if (err?.code === 'key_expired' || err?.code === 'rate_limit') {
      throw err;
    }
    // Rank lookup is best-effort; never fail match sync if league endpoint returns empty/unavailable.
  }

  return {
    puuid: account.puuid,
    gameName: account.gameName || gameName,
    tagLine: account.tagLine || tagLine,
    riotId: `${account.gameName || gameName}#${account.tagLine || tagLine}`,
    region: String(region || 'VN2').toUpperCase(),
    rankText,
    lp,
    wins,
    losses,
  };
}

async function checkRiotKeyStatus({ apiKey, region = 'VN2' }) {
  const checkedAt = new Date().toISOString();
  const key = String(apiKey || '').trim();
  if (!key) {
    return {
      ok: false,
      status: 'missing',
      httpStatus: 0,
      retryAfterSec: 0,
      message: 'Chưa nhập mã kết nối Riot (RGAPI-...).',
      checkedAt,
    };
  }
  const cfg = getPlatformConfig(region);
  const url = `https://${cfg.platformHost}/tft/status/v1/platform-data`;
  try {
    await riotFetchJson(url, key, 10000);
    return {
      ok: true,
      status: 'valid',
      httpStatus: 200,
      retryAfterSec: 0,
      message: 'Riot API Key đang hoạt động tốt.',
      checkedAt,
    };
  } catch (err) {
    const status =
      err?.code === 'key_expired'
        ? 'expired'
        : err?.code === 'rate_limit'
          ? 'rate_limited'
          : err?.code === 'missing_key'
            ? 'missing'
            : 'error';
    return {
      ok: false,
      status,
      httpStatus: Number(err?.status) || 0,
      retryAfterSec: Number(err?.retryAfterSec) || 0,
      message: err?.message || 'Không thể kiểm tra Riot API Key.',
      checkedAt,
    };
  }
}

const TIER_PRIORITY = {
  CHALLENGER: 4,
  GRANDMASTER: 3,
  MASTER: 2,
  DIAMOND: 1,
};

async function fetchChallengerLeague({ apiKey, region = 'VN2', limit = 20 }) {
  const normRegion = normalizePlatformKey(region);
  const cfg = getPlatformConfig(normRegion);
  const clampedLimit = Math.min(30, Math.max(1, Number(limit) || 20));

  const seenPuuids = new Set();
  const collected = [];

  const appendTierEntries = (rawList, tierName) => {
    const sorted = (Array.isArray(rawList) ? rawList : [])
      .filter((e) => e && e.puuid && !seenPuuids.has(e.puuid))
      .sort((a, b) => (Number(b.leaguePoints) || 0) - (Number(a.leaguePoints) || 0));
    for (const e of sorted) {
      seenPuuids.add(e.puuid);
      collected.push({
        puuid: e.puuid,
        summonerId: e.summonerId || '',
        tier: tierName,
        lp: Number(e.leaguePoints) || 0,
        wins: Number(e.wins) || 0,
        losses: Number(e.losses) || 0,
      });
    }
  };

  const apexSteps = [
    { tier: 'CHALLENGER', path: '/tft/league/v1/challenger?queue=RANKED_TFT' },
    { tier: 'GRANDMASTER', path: '/tft/league/v1/grandmaster?queue=RANKED_TFT' },
    { tier: 'MASTER', path: '/tft/league/v1/master?queue=RANKED_TFT' },
  ];

  for (const step of apexSteps) {
    if (collected.length >= clampedLimit) break;
    const data = await riotFetchJsonThrottled(`https://${cfg.platformHost}${step.path}`, apiKey, 15000);
    const list = Array.isArray(data) ? data : data?.entries;
    appendTierEntries(list, data?.tier || step.tier);
  }

  if (collected.length === 0) {
    const diamondData = await riotFetchJsonThrottled(
      `https://${cfg.platformHost}/tft/league/v1/entries/RANKED_TFT/DIAMOND/I?page=1`,
      apiKey,
      15000
    );
    const diamondList = Array.isArray(diamondData) ? diamondData : diamondData?.entries;
    appendTierEntries(diamondList, 'DIAMOND');
  }

  collected.sort((a, b) => {
    const pa = TIER_PRIORITY[a.tier] || 0;
    const pb = TIER_PRIORITY[b.tier] || 0;
    if (pb !== pa) return pb - pa;
    return b.lp - a.lp;
  });

  const entries = collected.slice(0, clampedLimit).map((e, idx) => ({
    rankIndex: idx + 1,
    puuid: e.puuid,
    summonerId: e.summonerId,
    tier: e.tier,
    tierVi: translateRankTier(e.tier),
    lp: e.lp,
    wins: e.wins,
    losses: e.losses,
  }));

  return {
    region: normRegion,
    tier: entries[0]?.tier || 'CHALLENGER',
    totalCollected: collected.length,
    entries,
  };
}

async function lookupAccountByPuuid({ apiKey, puuid, region = 'VN2' }) {
  const cfg = getPlatformConfig(region);
  const url = `https://${cfg.accountHost}/riot/account/v1/accounts/by-puuid/${encodeURIComponent(puuid)}`;
  const account = await riotFetchJsonThrottled(url, apiKey, 12000);
  const gameName = account?.gameName || '';
  const tagLine = account?.tagLine || '';
  return {
    puuid: account?.puuid || puuid,
    gameName,
    tagLine,
    riotId: gameName && tagLine ? `${gameName}#${tagLine}` : '',
  };
}

async function fetchMatchIdsByPuuid({ apiKey, puuid, region = 'VN2', count = 10, startTimeSec = 0 }) {
  const cfg = getPlatformConfig(region);
  const clampedCount = Math.min(20, Math.max(1, Number(count) || 10));
  const qs = new URLSearchParams({
    start: '0',
    count: String(clampedCount),
  });
  if (Number(startTimeSec) > 0) {
    qs.set('startTime', String(Math.floor(Number(startTimeSec))));
  }
  const url = `https://${cfg.matchHost}/tft/match/v1/matches/by-puuid/${encodeURIComponent(puuid)}/ids?${qs.toString()}`;
  const ids = await riotFetchJsonThrottled(url, apiKey, 15000);
  return Array.isArray(ids) ? ids : [];
}

async function fetchMatchDetail({ apiKey, matchId, region = 'VN2' }) {
  const cfg = getPlatformConfig(region);
  const url = `https://${cfg.matchHost}/tft/match/v1/matches/${encodeURIComponent(matchId)}`;
  return riotFetchJsonThrottled(url, apiKey, 15000);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function syncRecentMatches({ apiKey, riotId, region = 'VN2', count = 10, gameData, comps = [], existingMatches = [] }) {
  const cfg = getPlatformConfig(region);
  const clampedCount = Math.min(20, Math.max(1, Number(count) || 10));
  const profile = await lookupRiotProfile({ apiKey, riotId, region });

  const idsUrl = `https://${cfg.matchHost}/tft/match/v1/matches/by-puuid/${encodeURIComponent(profile.puuid)}/ids?start=0&count=${clampedCount}`;
  const matchIds = await riotFetchJson(idsUrl, apiKey, 15000);
  if (!Array.isArray(matchIds)) {
    throw new Error('Không lấy được danh sách trận từ máy chủ Riot.');
  }

  const existingIds = new Set(existingMatches.map((m) => m.riotData?.matchId).filter(Boolean));
  const missingIds = matchIds.filter((id) => !existingIds.has(id));
  const skippedCount = matchIds.length - missingIds.length;

  const newMatches = [];
  for (let i = 0; i < missingIds.length; i += 2) {
    const batch = missingIds.slice(i, i + 2);
    const results = await Promise.all(
      batch.map((id) =>
        riotFetchJson(`https://${cfg.matchHost}/tft/match/v1/matches/${encodeURIComponent(id)}`, apiKey, 15000)
      )
    );
    for (const raw of results) {
      const transformed = transformRiotMatch(raw, profile.puuid, gameData, comps);
      if (transformed) newMatches.push(transformed);
    }
    if (i + 2 < missingIds.length) {
      await sleep(160);
    }
  }

  return {
    ok: true,
    profile: {
      ...profile,
      lastSyncedAt: new Date().toISOString(),
    },
    newMatches,
    importedCount: newMatches.length,
    skippedCount,
    totalFetched: matchIds.length,
  };
}

module.exports = {
  PLATFORMS,
  normalizePlatformKey,
  getPlatformConfig,
  parseRiotId,
  roundNumberToStage,
  translateRankTier,
  styleToTierKey,
  buildLookupMaps,
  detectComp,
  riotFetchJson,
  riotFetchJsonThrottled,
  checkRiotKeyStatus,
  lookupRiotProfile,
  lookupAccountByPuuid,
  fetchChallengerLeague,
  fetchMatchIdsByPuuid,
  fetchMatchDetail,
  transformRiotMatch,
  syncRecentMatches,
};
