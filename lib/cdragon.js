const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const storage = require('./storage');

const CDRAGON_JSON_URL = 'https://raw.communitydragon.org/latest/cdragon/tft/vi_vn.json';
const CDRAGON_META_URL = 'https://raw.communitydragon.org/latest/content-metadata.json';
const CDRAGON_ASSET_BASE = 'https://raw.communitydragon.org/latest/game/';
const CDRAGON_ASSET_FALLBACK = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/';
const DDRAGON_VERSIONS_URL = 'https://ddragon.leagueoflegends.com/api/versions.json';

const BASE_COMPONENT_KEYS = [
  'BFSword',
  'RecurveBow',
  'NeedlesslyLargeRod',
  'TearOfTheGoddess',
  'ChainVest',
  'NegatronCloak',
  'GiantsBelt',
  'SparringGloves',
  'Spatula',
  'FryingPan',
];

const ROLE_VI = {
  DA_Role_MagicCaster: 'Pháp Sư',
  DA_Role_AttackCarry: 'Chủ Lực Vật Lý',
  DA_Role_MagicTank: 'Đỡ Đòn Phép',
  DA_Role_AttackTank: 'Đỡ Đòn Vật Lý',
  DA_Role_AttackFighter: 'Đấu Sĩ Vật Lý',
  DA_Role_MagicFighter: 'Đấu Sĩ Phép',
  DA_Role_AttackAssassin: 'Sát Thủ Vật Lý',
  DA_Role_MagicAssassin: 'Sát Thủ Phép',
  DA_Role_AttackSpecialist: 'Chuyên Gia VL',
  DA_Role_MagicSpecialist: 'Chuyên Gia Phép',
  DA_Role_HybridFighter: 'Đấu Sĩ Hỗn Hợp',
  DA_Role_MagicMarksman: 'Xạ Thủ Phép',
  DA_Role_AttackMarksman: 'Xạ Thủ',
};

const STAT_ICON_VI = {
  ad: 'SMCK',
  ap: 'SMPT',
  health: 'Máu',
  hp: 'Máu',
  armor: 'Giáp',
  mr: 'Kháng Phép',
  as: 'TĐĐ',
  attackspeed: 'TĐĐ',
  critchance: 'Chí Mạng',
  critdamage: 'ST Chí Mạng',
  mana: 'Năng Lượng',
  manaregen: 'Hồi NL',
  omnivamp: 'Hút Máu TP',
  damageamp: 'Khuếch Đại ST',
  durability: 'Chống Chịu',
};

const RARITY_VI = {
  Silver: 'Bạc',
  Gold: 'Vàng',
  Prismatic: 'Kim Cương',
};

function isValidText(str) {
  if (!str || typeof str !== 'string') return false;
  const s = str.trim();
  if (!s) return false;
  if (/^\{[0-9a-f]+\}$/i.test(s)) return false;
  if (/^TFT\d*_/i.test(s) && !s.includes(' ')) return false;
  return true;
}

function normalizeIconPath(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || /^\{[0-9a-f]+\}$/i.test(trimmed)) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return trimmed
    .replace(/^\/+/, '')
    .toLowerCase()
    .replace(/\.(tex|dds)$/i, '.png');
}

function mapStyleToTier(style, traitType = '') {
  if (traitType === 'unique') return 'unique';
  const s = Number(style);
  if (s === 1) return 'bronze';
  if (s === 2 || s === 3) return 'silver';
  if (s === 4) return 'gold';
  if (s === 5) return 'prismatic';
  if (s === 6) return 'unique';
  return 'bronze';
}

function mapLegacyStyleToTier(style) {
  const s = Number(style);
  if (s === 1) return 'bronze';
  if (s === 2 || s === 3) return 'silver';
  if (s === 4) return 'unique';
  if (s === 5) return 'gold';
  if (s === 6) return 'prismatic';
  return 'bronze';
}

function formatNum(num, isPercent = false) {
  const n = Number(num);
  if (!Number.isFinite(n)) return '?';
  if (isPercent) {
    return `${Math.round(n * 1000) / 10}%`;
  }
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function resolveCurveText(raw, curveValues = {}, attributeValues = {}) {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw;

  // Replace <TFTCurveTable row="X" column="col" format="percent" .../>
  text = text.replace(/<TFTCurveTable\b([^>]*)\/?>/gi, (_, attrs) => {
    const rowMatch = attrs.match(/row=["']([^"']+)["']/i);
    const colMatch = attrs.match(/column=["']([^"']+)["']/i);
    const fmtMatch = attrs.match(/format=["']([^"']+)["']/i);
    const isPercent = fmtMatch && /percent/i.test(fmtMatch[1]);
    const rowKey = rowMatch ? rowMatch[1] : '';
    const pairs = curveValues?.[rowKey];
    if (!Array.isArray(pairs) || !pairs.length) return '';

    if (colMatch) {
      const colNum = Number(colMatch[1]);
      const exact = pairs.find((p) => Number(p[0]) === colNum) || pairs[colNum - 1] || pairs[0];
      return formatNum(exact?.[1], isPercent);
    }

    // Star-scaled or single value
    const vals = pairs.map((p) => formatNum(p[1], isPercent));
    const uniqueVals = Array.from(new Set(vals));
    if (uniqueVals.length === 1) return uniqueVals[0];
    return vals.slice(0, 3).join('/');
  });

  // Replace <TFTAttribute attributeID="X" .../>
  text = text.replace(/<TFTAttribute\b([^>]*)\/?>/gi, (_, attrs) => {
    const idMatch = attrs.match(/attributeID=["']([^"']+)["']/i);
    const idKey = idMatch ? idMatch[1] : '';
    const arr = attributeValues?.[idKey];
    if (!Array.isArray(arr) || !arr.length) return '?';
    const vals = arr.slice(0, 3).map((v) => formatNum(v, false));
    const uniqueVals = Array.from(new Set(vals));
    return uniqueVals.length === 1 ? uniqueVals[0] : vals.join('/');
  });

  // Replace inline stat icon tags like <img id="Icon.AD"/>
  text = text.replace(/<img\b[^>]*id=["']Icon\.([A-Za-z0-9_]+)["'][^>]*\/?>/gi, (_, key) => {
    const label = STAT_ICON_VI[key.toLowerCase()];
    return label ? `${label} ` : '';
  });

  // Strip remaining markup tags cleanly
  text = text
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(Bright|rules|dim|scale\w+|tftitemrules|magicDamage|physicalDamage|trueDamage|status|keyword\w*|i|b|font)?[^>]*>/gi, '')
    .replace(/<\/>/g, '')
    .replace(/<[^>]+>/g, '');

  return text.replace(/\s+/g, ' ').trim();
}

function parseStatLine(statLine, curveValues = {}) {
  if (!statLine || typeof statLine !== 'string') return [];
  const chips = [];
  const regex = /<TFTCurveTable\b([^>]*)\/?>/gi;
  let match;
  while ((match = regex.exec(statLine)) !== null) {
    const attrs = match[1];
    const rowMatch = attrs.match(/row=["']([^"']+)["']/i);
    const iconMatch = attrs.match(/icon=["']Icon\.([A-Za-z0-9_]+)["']/i);
    const fmtMatch = attrs.match(/format=["']([^"']+)["']/i);
    const isPercent = fmtMatch && /percent/i.test(fmtMatch[1]);
    const rowKey = rowMatch ? rowMatch[1] : '';
    const pairs = curveValues?.[rowKey];
    if (!Array.isArray(pairs) || !pairs.length) continue;
    const valStr = formatNum(pairs[0]?.[1], isPercent);
    const statKey = iconMatch ? iconMatch[1].toLowerCase() : '';
    const statLabel = STAT_ICON_VI[statKey] || rowKey.replace(/Base$/i, '');
    chips.push(`+${valStr} ${statLabel}`);
  }
  return chips;
}

function cleanDesc(raw, effects = {}) {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(rules|scale\w+|tftitemrules|magicDamage|physicalDamage|trueDamage|status|keyword\w*|i|b|font)[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '');

  const hashNumericEntries = Object.entries(effects || {}).filter(
    ([k, v]) => /^\{[0-9a-f]+\}$/i.test(k) && typeof v === 'number'
  );
  const placeholders = text.match(/@([A-Za-z0-9_.*+-]+)@/g) || [];
  let unmatchedCount = 0;
  for (const ph of placeholders) {
    const cleanKey = ph.slice(1, -1).split('*')[0];
    if (!effects || typeof effects[cleanKey] !== 'number') {
      unmatchedCount++;
    }
  }

  text = text.replace(/@([A-Za-z0-9_.*+-]+)@/g, (_, expr) => {
    const cleanKey = expr.split('*')[0];
    if (effects && typeof effects[cleanKey] === 'number') {
      const val = expr.includes('*100') ? Math.round(effects[cleanKey] * 100) : Math.round(effects[cleanKey] * 10) / 10;
      return String(val);
    }
    if (unmatchedCount === 1 && hashNumericEntries.length === 1) {
      const rawVal = hashNumericEntries[0][1];
      const val = expr.includes('*100') ? Math.round(rawVal * 100) : Math.round(rawVal * 10) / 10;
      return String(val);
    }
    return '?';
  });

  return text.replace(/\s+/g, ' ').trim();
}

function parseSet19Payload(rawJson, ddContext) {
  const { ddVer, ddChamps, ddChampTiles, ddItems, ddTraits, ddAugs } = ddContext;
  const setNumMatch = String(rawJson?._metadata?.set || '').match(/(\d+)/);
  const setNumber = setNumMatch ? Number(setNumMatch[1]) : 19;
  const patchMatch = String(rawJson?._metadata?.release || '').match(/rls-(\d+\.\d+)/i);
  const patch = patchMatch ? patchMatch[1] : `${setNumber}.1`;

  // Traits first (needed for 2-slot check and emblem trait mapping)
  const traitByApi = new Map();
  const traitMap = new Map();
  for (const t of rawJson.traits || []) {
    if (!t || !isValidText(t.name)) continue;
    const tName = t.name.trim();
    const isUniqueType = t.type === 'unique';
    const effects = (Array.isArray(t.effects) ? t.effects : [])
      .filter((e) => Number(e?.minUnits) > 0)
      .map((e) => ({
        minUnits: Number(e.minUnits),
        maxUnits: Number(e.maxUnits) || 1000,
        style: Number(e.style) || 1,
        tier: mapStyleToTier(e.style, t.type),
        desc: resolveCurveText(e.desc || '', t.curveValues),
      }))
      .sort((a, b) => a.minUnits - b.minUnits);

    const iconPath = ddTraits.has(t.apiName)
      ? `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/tft-trait/${t.apiName}.png`
      : `https://cdn.metatft.com/file/metatft/traits/${String(t.apiName || '').toLowerCase()}.png`;

    const isUnique =
      isUniqueType ||
      (effects.length === 1 && effects[0].minUnits === 1 && effects[0].tier === 'unique') ||
      (Array.isArray(t.units) && t.units.length <= 1 && effects.length === 1 && effects[0].minUnits === 1);

    const obj = {
      apiName: t.apiName,
      name: tName,
      desc: resolveCurveText(t.desc || '', t.curveValues),
      breakpointLines: effects.map((e) => e.desc).filter(Boolean),
      iconPath,
      effects,
      isUnique,
    };
    traitByApi.set(t.apiName, obj);
    if (!traitMap.has(tName)) {
      traitMap.set(tName, obj);
    }
  }
  const traits = Array.from(traitMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  const twoSlotTraits = new Set(traits.filter((t) => /chiếm 2 vị trí/i.test(t.desc || '')).map((t) => t.name));

  // Champions (filter playable units, drop internal TFT19_* clones missing from DDragon)
  const playableUnits = (rawJson.units || []).filter(
    (u) =>
      u &&
      isValidText(u.name) &&
      Number(u.cost) >= 1 &&
      Number(u.cost) <= 7 &&
      Array.isArray(u.traits) &&
      u.traits.length > 0 &&
      (ddChamps.has(u.apiName) || !/^TFT\d*_/i.test(u.apiName || ''))
  );

  // Detect true duplicate names (e.g. Akali K/DA vs Akali True Damage) and disambiguate cleanly
  const nameCounts = new Map();
  for (const u of playableUnits) {
    const clean = u.name.trim();
    nameCounts.set(clean, (nameCounts.get(clean) || 0) + 1);
  }

  const champions = playableUnits
    .map((u) => {
      const baseName = u.name.trim();
      const displayName =
        (nameCounts.get(baseName) || 0) > 1 && u.traits?.[0] ? `${baseName} (${u.traits[0]})` : baseName;
      const iconPath = ddChamps.has(u.apiName)
        ? `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/tft-champion/${u.apiName}.png`
        : `https://cdn.metatft.com/file/metatft/champions/${String(u.apiName || '').toLowerCase()}.png`;
      const tileFullFile = ddChampTiles?.get?.(u.apiName) || '';
      const shopTileIcon = tileFullFile
        ? `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/tft-champion/${tileFullFile}`
        : ddChamps.has(u.apiName)
        ? `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/tft-champion/${u.apiName}_Splash.png`
        : iconPath;
      const unitTraits = u.traits.filter(isValidText);
      return {
        apiName: u.apiName,
        name: displayName,
        cost: Number(u.cost),
        traits: unitTraits,
        role: u.role || '',
        roleLabel: ROLE_VI[u.role] || '',
        slots: unitTraits.some((tr) => twoSlotTraits.has(tr)) ? 2 : 1,
        stats: {
          hp: u.stats?.hp || null,
          mana: u.stats?.mana || null,
          initialMana: u.stats?.initialMana ?? 0,
          armor: u.stats?.armor || null,
          magicResist: u.stats?.magicResist || null,
          attackSpeed: u.stats?.attackSpeed ? Math.round(u.stats.attackSpeed * 100) / 100 : null,
          range: u.stats?.range || null,
          damage: u.stats?.damage || null,
        },
        ability: {
          name: u.ability?.name || '',
          desc: resolveCurveText(u.ability?.desc || '', u.curveValues, u.ability?.attributeValues),
        },
        plannerCode: String(u.code || '').trim().toLowerCase(),
        iconPath,
        shopTileIcon,
      };
    })
    .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'vi'));

  // Items
  const resolveItemIcon = (it) =>
    ddItems.has(it.apiName)
      ? `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/tft-item/${it.apiName}.png`
      : `https://cdn.metatft.com/file/metatft/items/${String(it.apiName || '').toLowerCase()}.png`;

  const allItems = (rawJson.items || []).filter((it) => it && isValidText(it.name));

  // Completed items (2 components, non-emblem, non-radiant)
  const completedMap = new Map();
  for (const it of allItems) {
    if (!Array.isArray(it.composition) || it.composition.length !== 2) continue;
    if (/Emblem/i.test(it.apiName) || /^Ấn\s/i.test(it.name)) continue;
    if (/Radiant|Debug|Test|CHANGEME/i.test(it.apiName)) continue;
    if (!completedMap.has(it.name.trim())) {
      completedMap.set(it.name.trim(), {
        apiName: it.apiName,
        name: it.name.trim(),
        desc: resolveCurveText(it.desc || '', it.curveValues),
        statsText: parseStatLine(it.statLine, it.curveValues),
        composition: it.composition,
        iconPath: resolveItemIcon(it),
      });
    }
  }
  const completedItems = Array.from(completedMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  // Components
  const componentMap = new Map();
  for (const key of BASE_COMPONENT_KEYS) {
    const found = allItems.find((it) => new RegExp(`^DA_Component_${key}$`, 'i').test(it.apiName || ''));
    if (found && !componentMap.has(found.name.trim())) {
      componentMap.set(found.name.trim(), {
        apiName: found.apiName,
        name: found.name.trim(),
        desc: resolveCurveText(found.desc || '', found.curveValues),
        statsText: parseStatLine(found.statLine, found.curveValues),
        iconPath: resolveItemIcon(found),
      });
    }
  }
  const components = Array.from(componentMap.values());

  // Emblems
  const emblemMap = new Map();
  for (const it of allItems) {
    if (!(/Emblem/i.test(it.apiName) || /^Ấn\s/i.test(it.name))) continue;
    if (/Debug|Test|Armory|CHANGEME/i.test(it.apiName)) continue;
    const tName =
      (it.associatedTraits || []).map((tid) => traitByApi.get(tid)?.name).find(Boolean) ||
      it.name.replace(/^Ấn\s+/i, '').trim();
    if (!emblemMap.has(it.name.trim())) {
      emblemMap.set(it.name.trim(), {
        apiName: it.apiName,
        name: it.name.trim(),
        desc: resolveCurveText(it.desc || '', it.curveValues),
        statsText: parseStatLine(it.statLine, it.curveValues),
        associatedTraits: Array.isArray(it.associatedTraits) ? it.associatedTraits : [],
        traitName: tName,
        iconPath: resolveItemIcon(it),
      });
    }
  }
  const emblems = Array.from(emblemMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  // Artifacts
  const artifactMap = new Map();
  for (const it of allItems) {
    const isArt =
      /Artifact/i.test(it.apiName || '') || (Array.isArray(it.tags) && it.tags.some((tg) => /Artifact/i.test(tg)));
    if (!isArt) continue;
    if (/Debug|Test|Armory|CHANGEME/i.test(it.apiName)) continue;
    if (!artifactMap.has(it.name.trim())) {
      artifactMap.set(it.name.trim(), {
        apiName: it.apiName,
        name: it.name.trim(),
        desc: resolveCurveText(it.desc || '', it.curveValues),
        statsText: parseStatLine(it.statLine, it.curveValues),
        iconPath: resolveItemIcon(it),
      });
    }
  }
  const artifacts = Array.from(artifactMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  // Radiant Items
  const radiantMap = new Map();
  for (const it of allItems) {
    const isRad =
      /Radiant/i.test(it.apiName || '') || (Array.isArray(it.tags) && it.tags.some((tg) => /Radiant/i.test(tg)));
    if (!isRad) continue;
    if (/Debug|Test|Armory|CHANGEME/i.test(it.apiName || '')) continue;
    if (!radiantMap.has(it.name.trim())) {
      radiantMap.set(it.name.trim(), {
        apiName: it.apiName,
        name: it.name.trim(),
        desc: resolveCurveText(it.desc || '', it.curveValues),
        statsText: parseStatLine(it.statLine, it.curveValues),
        iconPath: resolveItemIcon(it),
      });
    }
  }
  const radiantItems = Array.from(radiantMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  // Augments
  const augmentMap = new Map();
  for (const aug of rawJson.augments || []) {
    if (!aug || !isValidText(aug.name)) continue;
    if (/Debug|Test|CHANGEME/i.test(aug.apiName || '')) continue;
    const aName = aug.name.trim();
    if (!augmentMap.has(aName)) {
      const iconPath = ddAugs.has(aug.apiName)
        ? `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/tft-augment/${aug.apiName}.png`
        : `https://cdn.metatft.com/file/metatft/augments/${String(aug.apiName || '').toLowerCase()}.png`;
      augmentMap.set(aName, {
        apiName: aug.apiName,
        name: aName,
        desc: resolveCurveText(aug.desc || '', aug.curveValues),
        rarity: aug.rarity || '',
        rarityVi: RARITY_VI[aug.rarity] || '',
        associatedTraits: Array.isArray(aug.associatedTraits) ? aug.associatedTraits : [],
        iconPath,
      });
    }
  }
  const augments = Array.from(augmentMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  return {
    synced: true,
    syncedAt: new Date().toISOString(),
    patch,
    ddragonVersion: ddVer,
    fullVersion: rawJson?._metadata?.release || ddVer,
    setNumber,
    setName: setNumber === 19 ? 'Mùa 19: Prismatic Tour' : `Mùa ${setNumber}`,
    setMutator: rawJson?._metadata?.set || `TFTSet${setNumber}`,
    champions,
    traits,
    components,
    completedItems,
    emblems,
    artifacts,
    radiantItems,
    augments,
  };
}

function selectActiveSet(setDataList) {
  if (!Array.isArray(setDataList) || !setDataList.length) return null;
  const standardSets = setDataList.filter(
    (s) =>
      typeof s.mutator === 'string' &&
      /^TFTSet\d+$/i.test(s.mutator) &&
      Array.isArray(s.champions) &&
      s.champions.filter((c) => Array.isArray(c.traits) && c.traits.length > 0).length >= 40
  );
  if (standardSets.length) {
    standardSets.sort((a, b) => (Number(b.number) || 0) - (Number(a.number) || 0));
    return standardSets[0];
  }
  const fallback = [...setDataList].sort((a, b) => (Number(b.number) || 0) - (Number(a.number) || 0));
  return fallback[0];
}

function extractPatchVersion(meta) {
  const v = String(meta?.version || '').trim();
  const match = v.match(/^(\d+\.\d+)/);
  return match ? match[1] : 'Mới nhất';
}

function parseCdragonPayload(rawJson, meta) {
  const activeSet = selectActiveSet(rawJson?.setData || []);
  if (!activeSet) {
    throw new Error('Không tìm thấy dữ liệu mùa TFT hợp lệ trong tệp CommunityDragon.');
  }

  const allItems = Array.isArray(rawJson.items) ? rawJson.items : [];
  const itemByApi = new Map();
  for (const item of allItems) {
    if (item && item.apiName) {
      itemByApi.set(item.apiName, item);
    }
  }

  const champMap = new Map();
  for (const c of activeSet.champions || []) {
    if (!c || !isValidText(c.name)) continue;
    const cost = Number(c.cost);
    const traits = Array.isArray(c.traits) ? c.traits.filter(isValidText) : [];
    if (!traits.length || cost < 1 || cost > 7) continue;
    const shopTileIcon = normalizeIconPath(c.tileIcon) || normalizeIconPath(c.icon) || normalizeIconPath(c.squareIcon);
    const iconPath = shopTileIcon || normalizeIconPath(c.squareIcon);
    const existing = champMap.get(c.name);
    if (!existing || (!existing.iconPath && iconPath) || (c.apiName && !existing.apiName)) {
      champMap.set(c.name, {
        apiName: c.apiName || c.characterName || c.name,
        name: c.name.trim(),
        cost,
        traits,
        stats: {
          hp: c.stats?.hp || null,
          mana: c.stats?.mana || null,
          initialMana: c.stats?.initialMana ?? 0,
          armor: c.stats?.armor || null,
          magicResist: c.stats?.magicResist || null,
          attackSpeed: c.stats?.attackSpeed ? Math.round(c.stats.attackSpeed * 100) / 100 : null,
          range: c.stats?.range || null,
          damage: c.stats?.damage || null,
        },
        ability: {
          name: c.ability?.name || '',
          desc: cleanDesc(c.ability?.desc || ''),
        },
        plannerCode: String(c.code || '').trim().toLowerCase(),
        iconPath,
        shopTileIcon,
      });
    }
  }
  const champions = Array.from(champMap.values()).sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'vi'));

  const traitChampCounts = new Map();
  for (const c of champions) {
    for (const tr of c.traits) {
      traitChampCounts.set(tr, (traitChampCounts.get(tr) || 0) + 1);
    }
  }

  const traitMap = new Map();
  for (const t of activeSet.traits || []) {
    if (!t || !isValidText(t.name)) continue;
    const tName = t.name.trim();
    if (!traitMap.has(tName)) {
      const effects = (Array.isArray(t.effects) ? t.effects : [])
        .filter((e) => Number(e?.minUnits) > 0)
        .map((e) => ({
          minUnits: Number(e.minUnits),
          maxUnits: Number(e.maxUnits) || 25000,
          style: Number(e.style) || 1,
          tier: mapLegacyStyleToTier(e.style),
        }))
        .sort((a, b) => a.minUnits - b.minUnits);

      const champCnt = traitChampCounts.get(tName) || 0;
      const isUnique =
        (effects.length === 1 && effects[0].minUnits === 1 && effects[0].style === 4) ||
        (champCnt <= 1 && effects.length === 1 && effects[0].minUnits === 1);

      traitMap.set(tName, {
        apiName: t.apiName || tName,
        name: tName,
        desc: cleanDesc(t.desc),
        breakpointLines: [],
        iconPath: normalizeIconPath(t.icon),
        effects,
        isUnique,
      });
    }
  }
  const traits = Array.from(traitMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  const twoSlotTraits = new Set(traits.filter((t) => /chiếm 2 vị trí/i.test(t.desc || '')).map((t) => t.name));
  for (const c of champions) {
    c.slots = c.traits.some((tr) => twoSlotTraits.has(tr)) ? 2 : 1;
  }

  const setItemObjs = (activeSet.items || []).map((id) => itemByApi.get(id)).filter(Boolean);
  const setAugObjs = (activeSet.augments || []).map((id) => itemByApi.get(id)).filter(Boolean);

  const completedMap = new Map();
  for (const it of setItemObjs) {
    if (!isValidText(it.name)) continue;
    if (!Array.isArray(it.composition) || it.composition.length !== 2) continue;
    if (/Emblem/i.test(it.apiName) || /^Ấn\s/i.test(it.name)) continue;
    if (/Debug|Test|Placeholder|CHANGEME/i.test(it.apiName)) continue;
    const iconPath = normalizeIconPath(it.icon);
    if (!iconPath) continue;
    const existing = completedMap.get(it.name);
    if (!existing || (/^DA_/i.test(it.apiName) && !/^DA_/i.test(existing.apiName))) {
      completedMap.set(it.name, {
        apiName: it.apiName,
        name: it.name.trim(),
        desc: cleanDesc(it.desc, it.effects),
        statsText: [],
        composition: it.composition,
        iconPath,
      });
    }
  }
  const completedItems = Array.from(completedMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  const usedComponentIds = new Set();
  for (const ci of completedItems) {
    for (const compId of ci.composition) {
      usedComponentIds.add(compId);
    }
  }

  const componentMap = new Map();
  for (const key of BASE_COMPONENT_KEYS) {
    const candidates = setItemObjs.filter(
      (it) =>
        it &&
        isValidText(it.name) &&
        new RegExp(`^(DA_Component_|TFT_Item_)${key}$`, 'i').test(it.apiName || '')
    );
    const preferred =
      candidates.find((c) => usedComponentIds.has(c.apiName)) ||
      candidates.find((c) => /^DA_Component_/i.test(c.apiName)) ||
      candidates[0];
    if (preferred && !componentMap.has(preferred.name)) {
      componentMap.set(preferred.name, {
        apiName: preferred.apiName,
        name: preferred.name.trim(),
        desc: cleanDesc(preferred.desc, preferred.effects),
        statsText: [],
        iconPath: normalizeIconPath(preferred.icon),
      });
    }
  }
  const components = Array.from(componentMap.values());

  const emblemMap = new Map();
  for (const it of setItemObjs) {
    if (!isValidText(it.name)) continue;
    if (!(/Emblem/i.test(it.apiName) || /^Ấn\s/i.test(it.name))) continue;
    if (/Debug|Test|Placeholder|ArmoryKey|CHANGEME/i.test(it.apiName)) continue;
    const iconPath = normalizeIconPath(it.icon);
    if (!iconPath) continue;
    if (!emblemMap.has(it.name)) {
      emblemMap.set(it.name, {
        apiName: it.apiName,
        name: it.name.trim(),
        desc: cleanDesc(it.desc, it.effects),
        statsText: [],
        associatedTraits: Array.isArray(it.associatedTraits) ? it.associatedTraits : [],
        traitName: it.name.replace(/^Ấn\s+/i, '').trim(),
        iconPath,
      });
    }
  }
  const emblems = Array.from(emblemMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  const artifactMap = new Map();
  for (const it of setItemObjs) {
    if (!isValidText(it.name)) continue;
    if (!/Artifact/i.test(it.apiName)) continue;
    if (/Debug|Test|Placeholder|Armory|CHANGEME/i.test(it.apiName)) continue;
    const iconPath = normalizeIconPath(it.icon);
    if (!iconPath) continue;
    if (!artifactMap.has(it.name)) {
      artifactMap.set(it.name, {
        apiName: it.apiName,
        name: it.name.trim(),
        desc: cleanDesc(it.desc, it.effects),
        statsText: [],
        iconPath,
      });
    }
  }
  const artifacts = Array.from(artifactMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  // Radiant Items
  const radiantMap = new Map();
  for (const it of setItemObjs) {
    if (!isValidText(it.name)) continue;
    if (!/Radiant/i.test(it.apiName || '')) continue;
    if (/Debug|Test|Placeholder|Armory|CHANGEME/i.test(it.apiName || '')) continue;
    const iconPath = normalizeIconPath(it.icon);
    if (!iconPath) continue;
    if (!radiantMap.has(it.name)) {
      radiantMap.set(it.name, {
        apiName: it.apiName,
        name: it.name.trim(),
        desc: cleanDesc(it.desc, it.effects),
        statsText: [],
        iconPath,
      });
    }
  }
  const radiantItems = Array.from(radiantMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  const augmentMap = new Map();
  for (const aug of setAugObjs) {
    if (!isValidText(aug.name)) continue;
    if (/Debug|Test|Placeholder|CHANGEME/i.test(aug.apiName)) continue;
    const iconPath = normalizeIconPath(aug.icon);
    if (!augmentMap.has(aug.name)) {
      augmentMap.set(aug.name, {
        apiName: aug.apiName,
        name: aug.name.trim(),
        desc: cleanDesc(aug.desc, aug.effects),
        rarity: '',
        rarityVi: '',
        associatedTraits: Array.isArray(aug.associatedTraits) ? aug.associatedTraits : [],
        iconPath,
      });
    }
  }
  const augments = Array.from(augmentMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  return {
    synced: true,
    syncedAt: new Date().toISOString(),
    patch: extractPatchVersion(meta),
    fullVersion: meta?.version || '',
    setNumber: Number(activeSet.number) || 0,
    setName: `Mùa ${activeSet.number || ''}`.trim(),
    setMutator: activeSet.mutator || '',
    champions,
    traits,
    components,
    completedItems,
    emblems,
    artifacts,
    radiantItems,
    augments,
  };
}

async function fetchLatestDdragonVersion() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(DDRAGON_VERSIONS_URL, { signal: controller.signal });
    if (!res.ok) return null;
    const versions = await res.json();
    return Array.isArray(versions) && typeof versions[0] === 'string' && versions[0] ? versions[0] : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDdragonContext(signal) {
  const versions = await fetch(DDRAGON_VERSIONS_URL, { signal }).then((r) => r.json());
  const ddVer = Array.isArray(versions) && versions[0] ? versions[0] : '16.23.1';
  const base = `https://ddragon.leagueoflegends.com/cdn/${ddVer}/data/vi_VN/`;

  const [champsJ, itemsJ, traitsJ, augsJ] = await Promise.all([
    fetch(`${base}tft-champion.json`, { signal }).then((r) => (r.ok ? r.json() : { data: {} })),
    fetch(`${base}tft-item.json`, { signal }).then((r) => (r.ok ? r.json() : { data: {} })),
    fetch(`${base}tft-trait.json`, { signal }).then((r) => (r.ok ? r.json() : { data: {} })),
    fetch(`${base}tft-augments.json`, { signal }).then((r) => (r.ok ? r.json() : { data: {} })),
  ]);

  const ddChamps = new Set(Object.keys(champsJ.data || {}));
  const ddChampTiles = new Map();
  for (const [id, entry] of Object.entries(champsJ.data || {})) {
    const full = String(entry?.image?.full || '').trim();
    if (full) ddChampTiles.set(id, full);
  }
  let maxSet = 0;
  for (const id of ddChamps) {
    const m = id.match(/(?:^DA_|TFT)(\d{2})/i) || id.match(/(\d{2})$/);
    if (m) maxSet = Math.max(maxSet, Number(m[1]));
  }

  return {
    ddVer,
    ddSetNum: maxSet || 19,
    ddChamps,
    ddChampTiles,
    ddItems: new Set(Object.keys(itemsJ.data || {})),
    ddTraits: new Set(Object.keys(traitsJ.data || {})),
    ddAugs: new Set(Object.keys(augsJ.data || {})),
  };
}

async function syncGameData() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const ddCtx = await fetchDdragonContext(controller.signal).catch(() => null);
    const targetSet = ddCtx?.ddSetNum || 19;

    let modernParsed = null;
    const lookupUrl = `https://data.metatft.com/lookups/TFTSet${targetSet}_latest_vi_vn.json`;
    const lookupRes = await fetch(lookupUrl, { signal: controller.signal }).catch(() => null);
    if (lookupRes && lookupRes.ok) {
      const rawLookup = await lookupRes.json().catch(() => null);
      if (rawLookup) {
        modernParsed = parseSet19Payload(
          rawLookup,
          ddCtx || { ddVer: '16.23.1', ddChamps: new Set(), ddItems: new Set(), ddTraits: new Set(), ddAugs: new Set() }
        );
      }
    }

    let cdragonParsed = null;
    if (!modernParsed || !Array.isArray(modernParsed.champions) || modernParsed.champions.length < 30) {
      const [metaRes, cdRes] = await Promise.all([
        fetch(CDRAGON_META_URL, { signal: controller.signal }).catch(() => null),
        fetch(CDRAGON_JSON_URL, { signal: controller.signal }).catch(() => null),
      ]);
      if (cdRes && cdRes.ok) {
        const meta = metaRes && metaRes.ok ? await metaRes.json().catch(() => ({})) : {};
        const rawCd = await cdRes.json();
        cdragonParsed = parseCdragonPayload(rawCd, meta);
      }
    }

    const chosen =
      modernParsed &&
      Array.isArray(modernParsed.champions) &&
      modernParsed.champions.length >= 30 &&
      (!cdragonParsed || modernParsed.setNumber >= cdragonParsed.setNumber)
        ? modernParsed
        : cdragonParsed || modernParsed;

    if (!chosen || !Array.isArray(chosen.champions) || !chosen.champions.length) {
      throw new Error('Không thể tải dữ liệu TFT tiếng Việt từ nguồn trực tuyến.');
    }

    try {
      storage.saveGameData(chosen);
    } catch {}
    return chosen;
  } finally {
    clearTimeout(timer);
  }
}

function buildFallbackSvg(label) {
  const clean = String(label || '?').replace(/[<>&"']/g, '').slice(0, 3).toUpperCase() || '?';
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="10" fill="#1E293B"/>
  <rect x="2" y="2" width="60" height="60" rx="8" fill="none" stroke="#475569" stroke-width="2"/>
  <text x="32" y="38" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="18" font-weight="700" fill="#CBD5E1">${clean}</text>
</svg>`;
}

async function getIconBuffer(rawPath, fallbackLabel = '?') {
  storage.ensureDirs();
  const normalized = normalizeIconPath(rawPath);
  if (!normalized || normalized.includes('..')) {
    return { contentType: 'image/svg+xml', buffer: Buffer.from(buildFallbackSvg(fallbackLabel), 'utf8') };
  }

  const hash = crypto.createHash('md5').update(normalized).digest('hex');
  const cachedPath = path.join(storage.ICONS_DIR, `${hash}.png`);
  if (fs.existsSync(cachedPath)) {
    return { contentType: 'image/png', buffer: fs.readFileSync(cachedPath) };
  }

  const urls = /^https?:\/\//i.test(normalized)
    ? [normalized]
    : [`${CDRAGON_ASSET_BASE}${normalized}`, `${CDRAGON_ASSET_FALLBACK}${normalized}`];

  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const arr = await res.arrayBuffer();
        const buf = Buffer.from(arr);
        if (buf.length > 64) {
          fs.writeFileSync(cachedPath, buf);
          return { contentType: res.headers.get('content-type') || 'image/png', buffer: buf };
        }
      }
    } catch {}
  }

  return { contentType: 'image/svg+xml', buffer: Buffer.from(buildFallbackSvg(fallbackLabel), 'utf8') };
}

module.exports = {
  syncGameData,
  fetchLatestDdragonVersion,
  getIconBuffer,
  normalizeIconPath,
};
