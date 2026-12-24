'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const storage = require('./storage');
const cdragon = require('./cdragon');
const { readFallbackJson } = require('./fallbackLoader');

const INDEX_PATH = path.join(storage.DATA_DIR, 'icon_index.bin');
const MANIFEST_PATH = path.join(storage.DATA_DIR, 'icon_manifest.json');
const VISION_EXE = path.join(__dirname, 'TftVisionEngine.exe');

function rarityToByte(rarity, rarityVi) {
  const r = String(rarity || rarityVi || '').toLowerCase();
  if (r.includes('prism') || r.includes('kim cương') || r.includes('kim cuong')) return 3;
  if (r.includes('gold') || r.includes('vàng') || r.includes('vang')) return 2;
  return 1; // Silver default
}

function resolveShopTileUrl(champ, ddVer) {
  if (champ?.shopTileIcon) return champ.shopTileIcon;
  const iconPath = String(champ?.iconPath || '');
  // Convert DDragon square URL (DA_Jax19.png) to landscape shop tile (DA_Jax19_Splash.png)
  if (/ddragon\.leagueoflegends\.com\/cdn\/[^/]+\/img\/tft-champion\/[^/]+\.png$/i.test(iconPath) && !/_Splash\.png$/i.test(iconPath)) {
    return iconPath.replace(/\.png$/i, '_Splash.png');
  }
  if (champ?.apiName && ddVer && /^DA_|^TFT/i.test(champ.apiName)) {
    return `https://ddragon.leagueoflegends.com/cdn/${ddVer}/img/tft-champion/${champ.apiName}_Splash.png`;
  }
  return iconPath;
}

async function cacheOneIcon(rawUrl, fallbackUrl, label) {
  storage.ensureDirs();
  const url = cdragon.normalizeIconPath(rawUrl);
  if (url) {
    const hash = crypto.createHash('md5').update(url).digest('hex');
    const cachedPath = path.join(storage.ICONS_DIR, `${hash}.png`);
    if (fs.existsSync(cachedPath)) return cachedPath;
    const { contentType, buffer } = await cdragon.getIconBuffer(url, label);
    if (contentType && !contentType.includes('svg') && buffer && buffer.length > 64) {
      return cachedPath;
    }
  }
  if (fallbackUrl && fallbackUrl !== rawUrl) {
    const fb = cdragon.normalizeIconPath(fallbackUrl);
    if (fb) {
      const hash = crypto.createHash('md5').update(fb).digest('hex');
      const cachedPath = path.join(storage.ICONS_DIR, `${hash}.png`);
      if (fs.existsSync(cachedPath)) return cachedPath;
      const { contentType, buffer } = await cdragon.getIconBuffer(fb, label);
      if (contentType && !contentType.includes('svg') && buffer && buffer.length > 64) {
        return cachedPath;
      }
    }
  }
  return '';
}

async function runPool(items, concurrency, fn) {
  let cursor = 0;
  const results = new Array(items.length);
  const workers = new Array(Math.min(concurrency, Math.max(1, items.length))).fill(0).map(async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

async function buildIconIndex({ gameData = null, maxAugments = 400, skipCompileBuild = false } = {}) {
  storage.ensureDirs();
  const gd = gameData && gameData.synced ? gameData : storage.getGameData() || readFallbackJson('game-data.json', {});
  const ddVer = gd?.ddragonVersion || '16.24.1';

  const jobs = [];

  // Group 1: Shop tiles (landscape _Splash.png art from DDragon / CDragon)
  for (const ch of gd.champions || []) {
    if (!ch?.apiName) continue;
    jobs.push({
      group: 1,
      meta: Math.min(7, Math.max(1, Number(ch.cost) || 1)),
      apiName: ch.apiName,
      url: resolveShopTileUrl(ch, ddVer),
      fallbackUrl: ch.iconPath || '',
      label: ch.name || ch.apiName,
    });
  }

  // Group 2: Items (components, completed, emblems, artifacts, radiant)
  const itemGroups = [
    { cat: 1, list: gd.components || [] },
    { cat: 2, list: gd.completedItems || [] },
    { cat: 3, list: gd.emblems || [] },
    { cat: 4, list: gd.artifacts || [] },
    { cat: 5, list: gd.radiantItems || [] },
  ];
  const seenItems = new Set();
  for (const g of itemGroups) {
    for (const it of g.list) {
      if (!it?.apiName || seenItems.has(it.apiName)) continue;
      seenItems.add(it.apiName);
      jobs.push({
        group: 2,
        meta: g.cat,
        apiName: it.apiName,
        url: it.iconPath || '',
        fallbackUrl: '',
        label: it.name || it.apiName,
      });
    }
  }

  // Group 3: Augments (include rarity meta for Silver/Gold/Prismatic border filtering)
  const augs = (gd.augments || []).slice(0, maxAugments);
  const seenAugs = new Set();
  for (const aug of augs) {
    if (!aug?.apiName || seenAugs.has(aug.apiName)) continue;
    seenAugs.add(aug.apiName);
    const url = String(aug.iconPath || '');
    const fbUrl = url.includes('+.png') ? url.replace(/\+\.png$/i, '.png') : '';
    jobs.push({
      group: 3,
      meta: rarityToByte(aug.rarity, aug.rarityVi),
      apiName: aug.apiName,
      url,
      fallbackUrl: fbUrl,
      label: aug.name || aug.apiName,
    });
  }

  // Group 4: Trait silhouette glyphs (for active cashout trait detection & auto Loot Table popup)
  for (const tr of gd.traits || []) {
    if (!tr?.apiName || !tr?.iconPath) continue;
    jobs.push({
      group: 4,
      meta: 0,
      apiName: tr.apiName,
      url: tr.iconPath,
      fallbackUrl: '',
      label: tr.name || tr.apiName,
    });
  }

  const cached = await runPool(jobs, 12, async (job) => {
    const filePath = await cacheOneIcon(job.url, job.fallbackUrl, job.label).catch(() => '');
    if (!filePath || !fs.existsSync(filePath)) return null;
    return {
      group: job.group,
      meta: job.meta,
      apiName: job.apiName,
      path: filePath,
    };
  });

  const manifest = cached.filter(Boolean);
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest), 'utf8');

  const counts = { shopTiles: 0, items: 0, augments: 0, traits: 0 };
  for (const m of manifest) {
    if (m.group === 1) counts.shopTiles++;
    else if (m.group === 2) counts.items++;
    else if (m.group === 3) counts.augments++;
    else if (m.group === 4) counts.traits++;
  }

  let builtBin = false;
  let binBytes = 0;
  if (!skipCompileBuild && process.platform === 'win32' && fs.existsSync(VISION_EXE)) {
    const run = spawnSync(VISION_EXE, ['--build-index', MANIFEST_PATH, INDEX_PATH], {
      windowsHide: true,
      timeout: 60000,
    });
    if (run.status === 0 && fs.existsSync(INDEX_PATH)) {
      builtBin = true;
      binBytes = fs.statSync(INDEX_PATH).size;
    }
  }

  return {
    ok: true,
    patch: gd.patch || '',
    setNumber: gd.setNumber || null,
    manifestPath: MANIFEST_PATH,
    indexPath: INDEX_PATH,
    builtBin,
    binBytes,
    totalJobs: jobs.length,
    indexedCount: manifest.length,
    counts,
  };
}

module.exports = {
  INDEX_PATH,
  MANIFEST_PATH,
  buildIconIndex,
};
