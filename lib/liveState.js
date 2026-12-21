'use strict';

const fs = require('fs');
const path = require('path');
const storage = require('./storage');
const pivotEngine = require('./pivotEngine');

const HUD_STATE_PATH = path.join(storage.DATA_DIR, 'hud_state.json');

const DEFAULT_OVERLAY_SETTINGS = {
  pinnedBoard: true,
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

const EMPTY_CV_EVENTS = () => ({
  shop: { visible: false, updatedAt: null, slots: [] },
  armory: { visible: false, updatedAt: null, items: [] },
  augments: { visible: false, updatedAt: null, cards: [] },
});

const liveState = {
  version: 1,
  pinnedCompId: null,
  ownedItems: pivotEngine.normalizeOwnedItems({}),
  ownedChamps: [],
  cvEvents: EMPTY_CV_EVENTS(),
  updatedAt: new Date().toISOString(),
};

const sseClients = new Set();
let heartbeatTimer = null;

function sanitizeOverlaySettings(input, base = DEFAULT_OVERLAY_SETTINGS) {
  const src = input && typeof input === 'object' ? input : {};
  const next = { ...base };
  const boolKeys = [
    'pinnedBoard',
    'matchItems',
    'augmentTier',
    'armoryTier',
    'carouselGuide',
    'shopHighlight',
    'starCue',
    'lootTable',
    'lockedClickThrough',
    'exclusiveFullscreenDetected',
  ];
  for (const k of boolKeys) {
    if (src[k] !== undefined) next[k] = Boolean(src[k]);
  }
  if (typeof src.lockHotkey === 'string' && src.lockHotkey.trim()) {
    const clean = src.lockHotkey.trim().slice(0, 24);
    if (!/^f9$/i.test(clean)) {
      next.lockHotkey = clean;
    }
  }
  return next;
}

function sanitizeWidgetLayout(input, base = DEFAULT_WIDGET_LAYOUT) {
  const src = input && typeof input === 'object' ? input : {};
  const next = {};
  for (const key of Object.keys(DEFAULT_WIDGET_LAYOUT)) {
    const cur = base[key] || DEFAULT_WIDGET_LAYOUT[key];
    const patch = src[key] && typeof src[key] === 'object' ? src[key] : {};
    const x = Number.isFinite(Number(patch.x)) ? Math.round(Number(patch.x)) : cur.x;
    const y = Number.isFinite(Number(patch.y)) ? Math.round(Number(patch.y)) : cur.y;
    const opacity = patch.opacity !== undefined ? Math.min(100, Math.max(55, Math.round(Number(patch.opacity) || 95))) : cur.opacity;
    const enabled = patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled;
    next[key] = { x, y, opacity, enabled };
  }
  return next;
}

function readHudState() {
  try {
    if (fs.existsSync(HUD_STATE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(HUD_STATE_PATH, 'utf8'));
      const opacity = Math.min(100, Math.max(55, Number(parsed.opacity) || 96));
      const pinned = parsed.pinned !== false;
      const overlaySettings = sanitizeOverlaySettings(parsed.overlaySettings, DEFAULT_OVERLAY_SETTINGS);
      const widgetLayout = sanitizeWidgetLayout(parsed.widgetLayout, DEFAULT_WIDGET_LAYOUT);
      return { opacity, pinned, overlaySettings, widgetLayout };
    }
  } catch {}
  return {
    opacity: 96,
    pinned: true,
    overlaySettings: { ...DEFAULT_OVERLAY_SETTINGS },
    widgetLayout: sanitizeWidgetLayout({}, DEFAULT_WIDGET_LAYOUT),
  };
}

function writeHudState(patch = {}) {
  const cur = readHudState();
  const resetLayout = Boolean(patch && patch.resetLayout);
  const next = {
    opacity:
      patch.opacity !== undefined
        ? Math.min(100, Math.max(55, Math.round(Number(patch.opacity) || 96)))
        : cur.opacity,
    pinned: patch.pinned !== undefined ? Boolean(patch.pinned) : cur.pinned,
    overlaySettings: sanitizeOverlaySettings(patch.overlaySettings, cur.overlaySettings),
    widgetLayout: resetLayout
      ? sanitizeWidgetLayout({}, DEFAULT_WIDGET_LAYOUT)
      : sanitizeWidgetLayout(patch.widgetLayout, cur.widgetLayout),
  };
  if (patch.exclusiveFullscreenDetected !== undefined) {
    next.overlaySettings.exclusiveFullscreenDetected = Boolean(patch.exclusiveFullscreenDetected);
  }
  // Đồng bộ bật/tắt 3 widget với overlaySettings nếu caller chỉ gửi 1 phía
  if (patch.overlaySettings && typeof patch.overlaySettings === 'object') {
    if (patch.overlaySettings.pinnedBoard !== undefined) {
      next.widgetLayout['pinned-comp'].enabled = Boolean(patch.overlaySettings.pinnedBoard);
    }
    if (patch.overlaySettings.carouselGuide !== undefined) {
      next.widgetLayout['carousel-items'].enabled = Boolean(patch.overlaySettings.carouselGuide);
    }
    if (patch.overlaySettings.lootTable !== undefined) {
      next.widgetLayout['loot-table'].enabled = Boolean(patch.overlaySettings.lootTable);
    }
  }

  storage.ensureDirs();
  fs.writeFileSync(HUD_STATE_PATH, JSON.stringify(next, null, 2), 'utf8');
  liveState.version += 1;
  liveState.updatedAt = new Date().toISOString();
  return next;
}

function setPinnedComp(compId) {
  const clean = compId ? String(compId).trim() : null;
  liveState.pinnedCompId = clean || null;
  liveState.version += 1;
  liveState.updatedAt = new Date().toISOString();
  return liveState;
}

function setOwnedState(payload = {}) {
  const mode = payload.mode === 'toggle' ? 'toggle' : 'replace';

  if (mode === 'toggle') {
    if (payload.category && payload.apiName) {
      const cat = String(payload.category).trim();
      const apiName = String(payload.apiName).trim();
      if (cat === 'champions') {
        const set = new Set(liveState.ownedChamps);
        if (set.has(apiName)) set.delete(apiName);
        else set.add(apiName);
        liveState.ownedChamps = Array.from(set);
      } else if (Object.prototype.hasOwnProperty.call(liveState.ownedItems, cat)) {
        const set = new Set(liveState.ownedItems[cat]);
        if (set.has(apiName)) set.delete(apiName);
        else set.add(apiName);
        liveState.ownedItems[cat] = Array.from(set);
      }
    }
    liveState.version += 1;
    liveState.updatedAt = new Date().toISOString();
    return liveState;
  }

  if (payload.clearAll) {
    liveState.ownedItems = pivotEngine.normalizeOwnedItems({});
    liveState.ownedChamps = [];
  } else {
    if (payload.ownedItems !== undefined) {
      liveState.ownedItems = pivotEngine.normalizeOwnedItems(payload.ownedItems);
    }
    if (payload.ownedChamps !== undefined) {
      const list = Array.isArray(payload.ownedChamps) ? payload.ownedChamps : [];
      liveState.ownedChamps = Array.from(
        new Set(list.map((s) => String(s || '').trim()).filter(Boolean))
      );
    }
    // Hỗ trợ thêm nhanh 1 mảnh đồ vừa nhặt ở vòng đi chợ (Widget Lớp 2)
    if (payload.addComponent) {
      const cApi = String(payload.addComponent).trim();
      if (cApi && !liveState.ownedItems.components.includes(cApi)) {
        liveState.ownedItems.components.push(cApi);
      }
    }
    if (payload.removeComponent) {
      const cApi = String(payload.removeComponent).trim();
      liveState.ownedItems.components = liveState.ownedItems.components.filter((x) => x !== cApi);
    }
  }

  liveState.version += 1;
  liveState.updatedAt = new Date().toISOString();
  return liveState;
}

function applyCvEvent(payload = {}) {
  const now = new Date().toISOString();
  const type = String(payload.type || '').trim().toLowerCase();

  if (type === 'clear') {
    liveState.cvEvents = EMPTY_CV_EVENTS();
    liveState.version += 1;
    liveState.updatedAt = now;
    return liveState;
  }

  const normalizeShop = (src) => {
    const visible = Boolean(src?.visible);
    const rawSlots = visible && Array.isArray(src?.slots) ? src.slots.slice(0, 5) : [];
    return {
      visible,
      updatedAt: now,
      slots: rawSlots.map((s, i) => ({
        idx: Number.isInteger(Number(s?.idx)) ? Number(s.idx) : i,
        champApi: String(s?.champApi || '').trim(),
        cost: Number.isFinite(Number(s?.cost)) ? Number(s.cost) : 1,
        starCue: Boolean(s?.starCue),
      })),
    };
  };

  const normalizeArmory = (src) => {
    const visible = Boolean(src?.visible);
    const rawItems = visible && Array.isArray(src?.items) ? src.items.slice(0, 6) : [];
    return {
      visible,
      updatedAt: now,
      items: rawItems.map((it, i) => ({
        idx: Number.isInteger(Number(it?.idx)) ? Number(it.idx) : i,
        itemApi: String(it?.itemApi || '').trim(),
      })),
    };
  };

  const normalizeAugments = (src) => {
    const visible = Boolean(src?.visible);
    const rawCards = visible && Array.isArray(src?.cards) ? src.cards.slice(0, 4) : [];
    return {
      visible,
      updatedAt: now,
      cards: rawCards.map((c, i) => ({
        idx: Number.isInteger(Number(c?.idx)) ? Number(c.idx) : i,
        augApi: String(c?.augApi || '').trim(),
        rarity: String(c?.rarity || '').trim(),
      })),
    };
  };

  if (type === 'shop') {
    liveState.cvEvents.shop = normalizeShop(payload);
  } else if (type === 'armory') {
    liveState.cvEvents.armory = normalizeArmory(payload);
  } else if (type === 'augments') {
    liveState.cvEvents.augments = normalizeAugments(payload);
  } else {
    if (payload.shop && typeof payload.shop === 'object') {
      liveState.cvEvents.shop = normalizeShop(payload.shop);
    }
    if (payload.armory && typeof payload.armory === 'object') {
      liveState.cvEvents.armory = normalizeArmory(payload.armory);
    }
    if (payload.augments && typeof payload.augments === 'object') {
      liveState.cvEvents.augments = normalizeAugments(payload.augments);
    }
  }

  liveState.version += 1;
  liveState.updatedAt = now;
  return liveState;
}

function buildSnapshot(context = {}) {
  const hud = readHudState();
  const evaluated = pivotEngine.evaluateLiveState(
    liveState,
    context.comps || [],
    context.gameData || {},
    context.itemStats || null
  );
  return {
    version: liveState.version,
    updatedAt: liveState.updatedAt,
    pinnedCompId: liveState.pinnedCompId,
    ownedItems: liveState.ownedItems,
    ownedChamps: liveState.ownedChamps,
    overlaySettings: hud.overlaySettings,
    widgetLayout: hud.widgetLayout,
    hudOpacity: hud.opacity,
    hudPinned: hud.pinned,
    cvEvents: evaluated.cvEvents,
    derived: evaluated.derived,
  };
}

function ensureHeartbeat() {
  if (heartbeatTimer) return;
  heartbeatTimer = setInterval(() => {
    if (sseClients.size === 0) return;
    for (const res of Array.from(sseClients)) {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        sseClients.delete(res);
      }
    }
  }, 15000);
  if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref();
}

function attachSseClient(req, res, initialPayload) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  if (req.socket && typeof req.socket.setNoDelay === 'function') {
    req.socket.setNoDelay(true);
  }

  sseClients.add(res);
  ensureHeartbeat();

  try {
    res.write(`event: live_update\ndata: ${JSON.stringify(initialPayload)}\n\n`);
  } catch {
    sseClients.delete(res);
    return;
  }

  const cleanup = () => {
    sseClients.delete(res);
  };
  req.on('close', cleanup);
  req.on('error', cleanup);
  res.on('error', cleanup);
}

function broadcast(eventName, payload) {
  if (sseClients.size === 0) return 0;
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  let delivered = 0;
  for (const res of Array.from(sseClients)) {
    try {
      res.write(frame);
      delivered += 1;
    } catch {
      sseClients.delete(res);
    }
  }
  return delivered;
}

function getClientCount() {
  return sseClients.size;
}

module.exports = {
  HUD_STATE_PATH,
  DEFAULT_OVERLAY_SETTINGS,
  DEFAULT_WIDGET_LAYOUT,
  readHudState,
  writeHudState,
  setPinnedComp,
  setOwnedState,
  applyCvEvent,
  buildSnapshot,
  attachSseClient,
  broadcast,
  getClientCount,
};
