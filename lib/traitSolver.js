const TIER_RANK = {
  prismatic: 5,
  gold: 4,
  silver: 3,
  bronze: 2,
  unique: 1,
};

const RESTRICTED_CHAMPION_KEYS = new Set([
  'ziggs',
  'kobuko',
  'lulu',
  'tristana',
  'seraphine',
]);

function isRestrictedChampion(champ) {
  if (!champ) return false;
  const nameNorm = String(champ.name || '').trim().toLowerCase();
  const apiTail = String(champ.apiName || '')
    .replace(/^TFT\d+_/i, '')
    .trim()
    .toLowerCase();
  if (RESTRICTED_CHAMPION_KEYS.has(nameNorm) || RESTRICTED_CHAMPION_KEYS.has(apiTail)) {
    return true;
  }
  for (const key of RESTRICTED_CHAMPION_KEYS) {
    const wordRe = new RegExp(`(^|[^a-z0-9])${key}($|[^a-z0-9])`, 'i');
    if (wordRe.test(nameNorm) || apiTail.startsWith(key)) {
      return true;
    }
  }
  return false;
}

function getReachedEffect(trait, count) {
  let reached = null;
  for (const eff of trait.effects || []) {
    if (count >= eff.minUnits) {
      reached = eff;
    } else {
      break;
    }
  }
  return reached;
}

function solve(gameData, params = {}) {
  const startTime = Date.now();
  const traits = Array.isArray(gameData?.traits) ? gameData.traits : [];
  const allChampions = Array.isArray(gameData?.champions) ? gameData.champions : [];

  const level = Math.min(10, Math.max(5, Number(params.level) || 8));
  const lockedIds = Array.isArray(params.lockedChampionIds) ? params.lockedChampionIds : [];
  const bonusTraits = params.bonusTraits && typeof params.bonusTraits === 'object' ? params.bonusTraits : {};
  const excludeFiveCost = Boolean(params.excludeFiveCost);
  const excludeUniqueTraits = params.excludeUniqueTraits !== false;
  const mode = ['trait_ladder', 'max_bronze', 'target_count'].includes(params.mode) ? params.mode : 'trait_ladder';
  const targetCount = Math.min(10, Math.max(6, Number(params.targetCount) || 8));

  const traitIdxByName = new Map();
  traits.forEach((t, idx) => traitIdxByName.set(t.name, idx));
  const T = traits.length;

  const champByApi = new Map(allChampions.map((c) => [c.apiName, c]));
  const lockedSet = new Set();
  const lockedChampions = [];
  let lockedSlots = 0;

  for (const id of lockedIds) {
    const c = champByApi.get(id);
    if (c && !lockedSet.has(c.apiName)) {
      const s = Number(c.slots) || 1;
      if (lockedSlots + s <= level) {
        lockedSet.add(c.apiName);
        lockedChampions.push(c);
        lockedSlots += s;
      }
    }
  }

  // Precompute integer trait indices for candidates
  const rawCandidates = allChampions.filter((c) => {
    if (lockedSet.has(c.apiName)) return false;
    if (isRestrictedChampion(c)) return false;
    if (excludeFiveCost && Number(c.cost) >= 5) return false;
    const s = Number(c.slots) || 1;
    if (lockedSlots + s > level) return false;
    return true;
  });

  const candidates = rawCandidates.map((c, idx) => ({
    idx,
    champ: c,
    cost: Number(c.cost) || 1,
    slots: Number(c.slots) || 1,
    traitIndices: (c.traits || []).map((name) => traitIdxByName.get(name)).filter((i) => i !== undefined),
  }));

  // Base trait counts from locked champions + bonusTraits
  const baseCounts = new Int16Array(T);
  for (const [tName, amt] of Object.entries(bonusTraits)) {
    const idx = traitIdxByName.get(tName);
    const val = Number(amt) || 0;
    if (idx !== undefined && val > 0) baseCounts[idx] += val;
  }
  for (const lc of lockedChampions) {
    for (const tName of lc.traits || []) {
      const idx = traitIdxByName.get(tName);
      if (idx !== undefined) baseCounts[idx] += 1;
    }
  }

  function evaluateCounts(counts, addedCount, addedGoldCost) {
    let activeCount = 0;
    let bronzeCount = 0;
    let silverCount = 0;
    let goldCount = 0;
    let prismaticCount = 0;
    let uniqueCount = 0;
    let nearScore = 0;

    for (let i = 0; i < T; i++) {
      const cnt = counts[i];
      const trait = traits[i];
      if (excludeUniqueTraits && trait.isUnique) continue;

      const effects = trait.effects || [];
      if (!effects.length) continue;

      let reached = null;
      let nextMin = 0;
      for (let e = 0; e < effects.length; e++) {
        if (cnt >= effects[e].minUnits) {
          reached = effects[e];
        } else {
          nextMin = effects[e].minUnits;
          break;
        }
      }

      if (reached) {
        activeCount++;
        if (reached.tier === 'bronze') bronzeCount++;
        else if (reached.tier === 'silver') silverCount++;
        else if (reached.tier === 'gold') goldCount++;
        else if (reached.tier === 'prismatic') prismaticCount++;
        else if (reached.tier === 'unique') uniqueCount++;
      }

      if (cnt > 0 && nextMin > 0) {
        const diff = nextMin - cnt;
        if (diff === 1) nearScore += 28;
        else if (diff === 2) nearScore += 6;
      }
    }

    let primaryScore = 0;
    let hitTarget = 0;
    if (mode === 'trait_ladder') {
      primaryScore = activeCount * 100 + prismaticCount * 45 + goldCount * 22 + silverCount * 10 + bronzeCount * 2;
    } else if (mode === 'max_bronze') {
      primaryScore = bronzeCount * 100 + activeCount * 5;
    } else {
      hitTarget = activeCount >= targetCount ? 1 : 0;
      primaryScore = hitTarget ? 100000 : activeCount * 100;
    }

    // Beam heuristic blends primary score with near-breakpoint progress and low gold cost
    const beamScore =
      mode === 'target_count' && hitTarget
        ? primaryScore - addedCount * 500 - addedGoldCost * 5 + activeCount * 10
        : primaryScore + nearScore - addedGoldCost * 0.6;

    return {
      activeCount,
      bronzeCount,
      silverCount,
      goldCount,
      prismaticCount,
      uniqueCount,
      addedCount,
      addedGoldCost,
      primaryScore,
      hitTarget,
      beamScore,
    };
  }

  function compareSolutions(a, b) {
    if (mode === 'target_count') {
      if (a.eval.hitTarget !== b.eval.hitTarget) return b.eval.hitTarget - a.eval.hitTarget;
      if (!a.eval.hitTarget && a.eval.activeCount !== b.eval.activeCount) {
        return b.eval.activeCount - a.eval.activeCount;
      }
      if (a.eval.addedCount !== b.eval.addedCount) return a.eval.addedCount - b.eval.addedCount;
      if (a.eval.addedGoldCost !== b.eval.addedGoldCost) return a.eval.addedGoldCost - b.eval.addedGoldCost;
      return (
        b.eval.activeCount * 10 +
        b.eval.prismaticCount * 4 +
        b.eval.goldCount * 2 -
        (a.eval.activeCount * 10 + a.eval.prismaticCount * 4 + a.eval.goldCount * 2)
      );
    }

    // trait_ladder & max_bronze:
    // 1. Highest core requirement score
    if (a.eval.primaryScore !== b.eval.primaryScore) return b.eval.primaryScore - a.eval.primaryScore;
    // 2. Fewest added/changed champions
    if (a.eval.addedCount !== b.eval.addedCount) return a.eval.addedCount - b.eval.addedCount;
    // 3. Cheapest total gold cost
    if (a.eval.addedGoldCost !== b.eval.addedGoldCost) return a.eval.addedGoldCost - b.eval.addedGoldCost;
    // Tie-break: higher active / tier diversity
    return b.eval.activeCount - a.eval.activeCount;
  }

  const slotsAvailable = level - lockedSlots;
  const BEAM_WIDTH = 140;

  const initialState = {
    addedIndices: [],
    addedSet: new Set(),
    slotsUsed: lockedSlots,
    addedGoldCost: 0,
    counts: baseCounts,
    eval: evaluateCounts(baseCounts, 0, 0),
  };

  let beam = [initialState];
  const collected = [initialState];
  const seenKeys = new Set(['']);

  for (let step = 0; step < slotsAvailable; step++) {
    const nextPool = [];

    for (const state of beam) {
      if (state.slotsUsed >= level) {
        nextPool.push(state);
        continue;
      }

      // Score candidates marginally for this board to keep branching tight and fast
      const scoredCands = [];
      for (let ci = 0; ci < candidates.length; ci++) {
        const cand = candidates[ci];
        if (state.addedSet.has(ci)) continue;
        if (state.slotsUsed + cand.slots > level) continue;

        let marginal = 0;
        for (const tIdx of cand.traitIndices) {
          const trait = traits[tIdx];
          if (excludeUniqueTraits && trait.isUnique) continue;
          const prev = state.counts[tIdx];
          const next = prev + 1;
          const prevEff = getReachedEffect(trait, prev);
          const nextEff = getReachedEffect(trait, next);

          if (!prevEff && nextEff) {
            if (mode === 'max_bronze' && nextEff.tier === 'bronze') marginal += 120;
            else if (mode === 'trait_ladder') marginal += 105;
            else marginal += 100;
          } else if (prevEff && nextEff && nextEff.minUnits > prevEff.minUnits) {
            if (mode === 'trait_ladder') {
              marginal += nextEff.tier === 'prismatic' ? 50 : nextEff.tier === 'gold' ? 28 : 14;
            } else if (mode === 'max_bronze' && prevEff.tier === 'bronze') {
              marginal -= 90; // avoid breaking bronze tier in max_bronze mode
            } else {
              marginal += 8;
            }
          } else {
            // Check proximity to next breakpoint
            for (const eff of trait.effects || []) {
              if (eff.minUnits > next) {
                const dist = eff.minUnits - next;
                if (dist === 1) marginal += 24;
                else if (dist === 2) marginal += 5;
                break;
              }
            }
          }
        }
        marginal -= cand.cost * 0.4;
        scoredCands.push({ ci, marginal });
      }

      scoredCands.sort((a, b) => b.marginal - a.marginal);
      const branchLimit = Math.min(24, scoredCands.length);

      for (let b = 0; b < branchLimit; b++) {
        const cand = candidates[scoredCands[b].ci];
        const nextAdded = [...state.addedIndices, cand.idx].sort((x, y) => x - y);
        const key = nextAdded.join(',');
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        const nextCounts = new Int16Array(state.counts);
        for (const tIdx of cand.traitIndices) nextCounts[tIdx]++;
        const nextGold = state.addedGoldCost + cand.cost;
        const nextSet = new Set(state.addedSet);
        nextSet.add(cand.idx);

        const nextState = {
          addedIndices: nextAdded,
          addedSet: nextSet,
          slotsUsed: state.slotsUsed + cand.slots,
          addedGoldCost: nextGold,
          counts: nextCounts,
          eval: evaluateCounts(nextCounts, nextAdded.length, nextGold),
        };
        nextPool.push(nextState);
        collected.push(nextState);
      }
    }

    if (!nextPool.length) break;
    nextPool.sort((a, b) => b.eval.beamScore - a.eval.beamScore || a.addedGoldCost - b.addedGoldCost);
    beam = nextPool.slice(0, BEAM_WIDTH);
  }

  // 1-swap local polish on top 25 collected states
  collected.sort(compareSolutions);
  const polishSeeds = collected.slice(0, 25);
  for (const state of polishSeeds) {
    if (state.addedIndices.length === 0) continue;
    for (let pos = 0; pos < state.addedIndices.length; pos++) {
      const removed = candidates[state.addedIndices[pos]];
      const baseAfterRemove = new Int16Array(state.counts);
      for (const tIdx of removed.traitIndices) baseAfterRemove[tIdx]--;
      const slotsAfterRemove = state.slotsUsed - removed.slots;
      const goldAfterRemove = state.addedGoldCost - removed.cost;

      for (let ci = 0; ci < candidates.length; ci++) {
        if (state.addedSet.has(ci)) continue;
        const cand = candidates[ci];
        if (slotsAfterRemove + cand.slots > level) continue;
        // Quick skip if no shared or needed traits
        let hasHelpful = false;
        for (const tIdx of cand.traitIndices) {
          if (!traits[tIdx].isUnique || !excludeUniqueTraits) {
            hasHelpful = true;
            break;
          }
        }
        if (!hasHelpful) continue;

        const swappedIndices = state.addedIndices.map((v, i) => (i === pos ? cand.idx : v)).sort((x, y) => x - y);
        const key = swappedIndices.join(',');
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        const nextCounts = new Int16Array(baseAfterRemove);
        for (const tIdx of cand.traitIndices) nextCounts[tIdx]++;
        const nextGold = goldAfterRemove + cand.cost;
        const nextEval = evaluateCounts(nextCounts, swappedIndices.length, nextGold);
        if (
          nextEval.primaryScore >= state.eval.primaryScore ||
          (mode === 'target_count' && nextEval.hitTarget)
        ) {
          collected.push({
            addedIndices: swappedIndices,
            addedSet: new Set(swappedIndices),
            slotsUsed: slotsAfterRemove + cand.slots,
            addedGoldCost: nextGold,
            counts: nextCounts,
            eval: nextEval,
          });
        }
      }
    }
  }

  collected.sort(compareSolutions);

  // Pick top 3 diverse solutions (prefer >=2 different added champions)
  const picked = [];
  for (const state of collected) {
    if (picked.length === 0) {
      picked.push(state);
      continue;
    }
    const distinctEnough = picked.every((p) => {
      let diffs = 0;
      for (const idx of state.addedIndices) if (!p.addedSet.has(idx)) diffs++;
      for (const idx of p.addedIndices) if (!state.addedSet.has(idx)) diffs++;
      return diffs >= 2;
    });
    if (distinctEnough) {
      picked.push(state);
      if (picked.length === 3) break;
    }
  }
  if (picked.length < 3) {
    for (const state of collected) {
      if (picked.includes(state)) continue;
      picked.push(state);
      if (picked.length === 3) break;
    }
  }

  const results = picked.map((state) => {
    const activeTraits = [];
    for (let i = 0; i < T; i++) {
      const trait = traits[i];
      const cnt = state.counts[i];
      if (cnt <= 0) continue;
      if (excludeUniqueTraits && trait.isUnique) continue;
      const reached = getReachedEffect(trait, cnt);
      if (reached) {
        activeTraits.push({
          apiName: trait.apiName,
          name: trait.name,
          iconPath: trait.iconPath,
          count: cnt,
          minUnits: reached.minUnits,
          tier: reached.tier,
          isUnique: Boolean(trait.isUnique),
        });
      }
    }
    activeTraits.sort(
      (a, b) => (TIER_RANK[b.tier] || 0) - (TIER_RANK[a.tier] || 0) || b.count - a.count || a.name.localeCompare(b.name, 'vi')
    );

    const addedChampions = state.addedIndices
      .map((idx) => candidates[idx].champ)
      .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'vi'));

    return {
      activeTraits,
      summary: {
        activeCount: state.eval.activeCount,
        bronzeCount: state.eval.bronzeCount,
        silverCount: state.eval.silverCount,
        goldCount: state.eval.goldCount,
        prismaticCount: state.eval.prismaticCount,
        uniqueCount: state.eval.uniqueCount,
        addedCount: state.eval.addedCount,
        addedGoldCost: state.eval.addedGoldCost,
        totalSlotsUsed: state.slotsUsed,
      },
      lockedChampions: [...lockedChampions].sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'vi')),
      addedChampions,
    };
  });

  return {
    elapsedMs: Date.now() - startTime,
    level,
    mode,
    results,
  };
}

module.exports = {
  solve,
};
