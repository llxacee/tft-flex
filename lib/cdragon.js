const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const storage = require('./storage');

const CDRAGON_JSON_URL = 'https://raw.communitydragon.org/latest/cdragon/tft/vi_vn.json';
const CDRAGON_META_URL = 'https://raw.communitydragon.org/latest/content-metadata.json';
const CDRAGON_ASSET_BASE = 'https://raw.communitydragon.org/latest/game/';
const CDRAGON_ASSET_FALLBACK = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/';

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
  return trimmed
    .replace(/^\/+/, '')
    .toLowerCase()
    .replace(/\.(tex|dds)$/i, '.png');
}

function mapStyleToTier(style) {
  const s = Number(style);
  if (s === 1) return 'bronze';
  if (s === 2 || s === 3) return 'silver';
  if (s === 4) return 'unique';
  if (s === 5) return 'gold';
  if (s === 6) return 'prismatic';
  return 'bronze';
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

  // Champions
  const champMap = new Map();
  for (const c of activeSet.champions || []) {
    if (!c || !isValidText(c.name)) continue;
    const cost = Number(c.cost);
    const traits = Array.isArray(c.traits) ? c.traits.filter(isValidText) : [];
    if (!traits.length || cost < 1 || cost > 6) continue;
    // Skip duplicate / special summoned clones with same Vietnamese name unless primary
    const iconPath = normalizeIconPath(c.tileIcon) || normalizeIconPath(c.squareIcon) || normalizeIconPath(c.icon);
    const existing = champMap.get(c.name);
    if (!existing || (!existing.iconPath && iconPath) || (c.apiName && !existing.apiName)) {
      champMap.set(c.name, {
        apiName: c.apiName || c.characterName || c.name,
        name: c.name.trim(),
        cost,
        traits,
        iconPath,
      });
    }
  }
  const champions = Array.from(champMap.values()).sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'vi'));

  // Traits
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
          tier: mapStyleToTier(e.style),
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
        iconPath: normalizeIconPath(t.icon),
        effects,
        isUnique,
      });
    }
  }
  const traits = Array.from(traitMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  // Mark champions that occupy 2 board slots based on trait description
  const twoSlotTraits = new Set(
    traits.filter((t) => /chiếm 2 vị trí/i.test(t.desc || '')).map((t) => t.name)
  );
  for (const c of champions) {
    c.slots = c.traits.some((tr) => twoSlotTraits.has(tr)) ? 2 : 1;
  }

  // Resolve active set items & augments
  const setItemObjs = (activeSet.items || []).map((id) => itemByApi.get(id)).filter(Boolean);
  const setAugObjs = (activeSet.augments || []).map((id) => itemByApi.get(id)).filter(Boolean);

  // Completed Items (2-component craftable, excluding Emblems)
  const completedMap = new Map();
  for (const it of setItemObjs) {
    if (!isValidText(it.name)) continue;
    if (!Array.isArray(it.composition) || it.composition.length !== 2) continue;
    if (/Emblem/i.test(it.apiName) || /^Ấn\s/i.test(it.name)) continue;
    if (/Debug|Test|Placeholder/i.test(it.apiName)) continue;
    const iconPath = normalizeIconPath(it.icon);
    if (!iconPath) continue;
    const existing = completedMap.get(it.name);
    // Prefer DA_ or TFT_Item_ clean naming
    if (!existing || (/^DA_/i.test(it.apiName) && !/^DA_/i.test(existing.apiName))) {
      completedMap.set(it.name, {
        apiName: it.apiName,
        name: it.name.trim(),
        desc: cleanDesc(it.desc, it.effects),
        composition: it.composition,
        iconPath,
      });
    }
  }
  const completedItems = Array.from(completedMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  // Determine which component IDs are actually used in completedItems' composition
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
    // Pick the one referenced in completedItems if available, else first
    const preferred =
      candidates.find((c) => usedComponentIds.has(c.apiName)) ||
      candidates.find((c) => /^DA_Component_/i.test(c.apiName)) ||
      candidates[0];
    if (preferred && !componentMap.has(preferred.name)) {
      componentMap.set(preferred.name, {
        apiName: preferred.apiName,
        name: preferred.name.trim(),
        desc: cleanDesc(preferred.desc, preferred.effects),
        iconPath: normalizeIconPath(preferred.icon),
      });
    }
  }
  const components = Array.from(componentMap.values());

  // Emblems
  const emblemMap = new Map();
  for (const it of setItemObjs) {
    if (!isValidText(it.name)) continue;
    if (!(/Emblem/i.test(it.apiName) || /^Ấn\s/i.test(it.name))) continue;
    if (/Debug|Test|Placeholder|ArmoryKey/i.test(it.apiName)) continue;
    const iconPath = normalizeIconPath(it.icon);
    if (!iconPath) continue;
    if (!emblemMap.has(it.name)) {
      emblemMap.set(it.name, {
        apiName: it.apiName,
        name: it.name.trim(),
        desc: cleanDesc(it.desc, it.effects),
        associatedTraits: Array.isArray(it.associatedTraits) ? it.associatedTraits : [],
        iconPath,
      });
    }
  }
  const emblems = Array.from(emblemMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  // Artifacts
  const artifactMap = new Map();
  for (const it of setItemObjs) {
    if (!isValidText(it.name)) continue;
    if (!/Artifact/i.test(it.apiName)) continue;
    if (/Debug|Test|Placeholder|Armory/i.test(it.apiName)) continue;
    const iconPath = normalizeIconPath(it.icon);
    if (!iconPath) continue;
    if (!artifactMap.has(it.name)) {
      artifactMap.set(it.name, {
        apiName: it.apiName,
        name: it.name.trim(),
        desc: cleanDesc(it.desc, it.effects),
        iconPath,
      });
    }
  }
  const artifacts = Array.from(artifactMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  // Augments
  const augmentMap = new Map();
  for (const aug of setAugObjs) {
    if (!isValidText(aug.name)) continue;
    if (/Debug|Test|Placeholder/i.test(aug.apiName)) continue;
    const iconPath = normalizeIconPath(aug.icon);
    if (!augmentMap.has(aug.name)) {
      augmentMap.set(aug.name, {
        apiName: aug.apiName,
        name: aug.name.trim(),
        desc: cleanDesc(aug.desc, aug.effects),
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
    augments,
  };
}

async function syncGameData() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const [metaRes, dataRes] = await Promise.all([
      fetch(CDRAGON_META_URL, { signal: controller.signal }).catch(() => null),
      fetch(CDRAGON_JSON_URL, { signal: controller.signal }),
    ]);

    if (!dataRes.ok) {
      throw new Error(`Không thể tải dữ liệu từ CommunityDragon (HTTP ${dataRes.status}).`);
    }

    const meta = metaRes && metaRes.ok ? await metaRes.json().catch(() => ({})) : {};
    const rawJson = await dataRes.json();
    const parsed = parseCdragonPayload(rawJson, meta);
    storage.saveGameData(parsed);
    return parsed;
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

  const urls = [`${CDRAGON_ASSET_BASE}${normalized}`, `${CDRAGON_ASSET_FALLBACK}${normalized}`];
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
  getIconBuffer,
  normalizeIconPath,
};
