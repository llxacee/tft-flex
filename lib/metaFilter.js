const EMERALD_PLUS_RANKS = 'EMERALD,DIAMOND,MASTER,GRANDMASTER,CHALLENGER';
const RANK_STABILIZED_MINOR_PATCH = 2;

function getPatchMinor(patch) {
  const m = String(patch || '').trim().match(/^\d+\.(\d+)/);
  return m ? Number(m[1]) : null;
}

/**
 * Từ bản vá .2 trở đi của mỗi mùa (19.2, 19.2b, 20.2, ...), rank đã ổn định
 * nên giới hạn dữ liệu MetaTFT từ Lục Bảo (Emerald) trở lên.
 */
function shouldLimitToEmeraldPlus(gameDataOrPatch) {
  const patch = typeof gameDataOrPatch === 'string'
    ? gameDataOrPatch
    : gameDataOrPatch?.patch || '';
  const minor = getPatchMinor(patch);
  if (minor === null) return false;
  return minor >= RANK_STABILIZED_MINOR_PATCH;
}

function getMetaTftRankQuery(gameDataOrPatch) {
  return shouldLimitToEmeraldPlus(gameDataOrPatch)
    ? `&rank=${EMERALD_PLUS_RANKS}`
    : '';
}

function getMetaTftRankInfo(gameDataOrPatch) {
  const active = shouldLimitToEmeraldPlus(gameDataOrPatch);
  return {
    active,
    minRank: active ? 'EMERALD' : 'ALL',
    ranks: active ? EMERALD_PLUS_RANKS : '',
    label: active ? 'Lục Bảo+' : 'Mọi bậc rank',
    query: active ? `&rank=${EMERALD_PLUS_RANKS}` : '',
  };
}

module.exports = {
  EMERALD_PLUS_RANKS,
  RANK_STABILIZED_MINOR_PATCH,
  getPatchMinor,
  shouldLimitToEmeraldPlus,
  getMetaTftRankQuery,
  getMetaTftRankInfo,
};
