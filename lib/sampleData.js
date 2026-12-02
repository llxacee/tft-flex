function pickByCost(champions, cost, count, used = new Set()) {
  const pool = champions.filter((c) => c.cost === cost && !used.has(c.apiName));
  const picked = pool.slice(0, count);
  for (const p of picked) used.add(p.apiName);
  return picked;
}

function buildSampleComps(gameData) {
  const champs = gameData?.champions || [];
  const items = gameData?.completedItems || [];
  const components = gameData?.components || [];
  const emblems = gameData?.emblems || [];
  const artifacts = gameData?.artifacts || [];
  const augments = gameData?.augments || [];

  if (!champs.length) return [];

  const findItem = (keyword, fallbackIdx = 0) => {
    const found = items.find((i) => i.name.toLowerCase().includes(keyword.toLowerCase()));
    return found ? found.apiName : items[fallbackIdx]?.apiName || '';
  };

  const findComp = (keyword, fallbackIdx = 0) => {
    const found = components.find((c) => c.name.toLowerCase().includes(keyword.toLowerCase()));
    return found ? found.apiName : components[fallbackIdx]?.apiName || '';
  };

  // Group champions by shared trait for realistic sample comps
  const traitCounts = new Map();
  for (const c of champs) {
    for (const t of c.traits || []) {
      if (!traitCounts.has(t)) traitCounts.set(t, []);
      traitCounts.get(t).push(c);
    }
  }

  const goodTraits = Array.from(traitCounts.entries())
    .filter(([, list]) => list.length >= 4 && list.some((c) => c.cost >= 3))
    .sort((a, b) => b[1].length - a[1].length);

  const specs = [
    {
      tag: 'Hot Meta',
      prefix: '[Mẫu] Chủ Lực Phép',
      condition: 'Mở đầu có Gậy Quá Khổ hoặc Nước Mắt, nhiều nhà đánh bài vật lý nên không bị tranh.',
      powerCondition: {
        type: 'items',
        note: 'Đồ phải chuẩn (Ngọn Giáo Shojin + Găng Bảo Thạch + Quyền Trượng) cho chủ lực phép; thiếu đồ hồi năng lượng sẽ hụt sát thương cuối trận.',
      },
      earlyMidFrame: 'Dùng cặp đấu sĩ + pháp sư 1-2 vàng giữ máu vòng 2-3, lên cấp 8 ở 4-2 xả tiền tìm chủ lực 4 vàng.',
      positioningTips: 'Đặt chủ lực ở góc đối diện sát thủ/khống chế của đối thủ; để chống chịu chính đứng chính diện hút sát thương.',
      itemKeywords: ['Quyền Trượng', 'Găng Bảo Thạch', 'Ngọn Giáo Shojin'],
      slamKeywords: ['Giáp Lửa', 'Nỏ Sét'],
      compKeywords: ['Gậy Quá Khổ', 'Nước Mắt'],
      teamPlannerCode: '0200000000000000000000000000000000TFTSetSample1',
    },
    {
      tag: 'Hot Meta',
      prefix: '[Mẫu] Đấu Sĩ Vật Lý',
      condition: 'Ra sớm Cung Gỗ hoặc Kiếm B.F., lõi đầu cho đồ hoặc kinh tế khỏe lên cấp 8 sớm.',
      powerCondition: {
        type: 'both',
        note: 'Cần cả chủ lực 4 vàng lên 2★ lẫn đủ đồ chuẩn tốc đánh/chí mạng (Cuồng Đao + Vô Cực + Cung Xanh) để gánh giao tranh.',
      },
      earlyMidFrame: 'Lắp Cuồng Đao hoặc Vô Cực sớm cho tướng tay dài 2 vàng cầm hộ, giữ chuỗi thắng lên thẳng cấp 8.',
      positioningTips: 'Xếp chống chịu thành 2 hàng đầu tránh bị dồn sát thương cùng lúc; kẹp thêm tướng hỗ trợ sát cạnh chủ lực.',
      itemKeywords: ['Cuồng Đao', 'Vô Cực Kiếm', 'Cung Xanh'],
      slamKeywords: ['Thú Tượng', 'Áo Choàng Lửa'],
      compKeywords: ['Cung Gỗ', 'Kiếm B.F.'],
      teamPlannerCode: '0200000000000000000000000000000000TFTSetSample2',
    },
    {
      tag: 'Anti-Meta',
      prefix: '[Mẫu] Reroll Ít Tranh',
      condition: 'Ra tự nhiên 3-4 bản sao tướng 2-3 vàng từ vòng 2 và cả lobby đều đánh nhanh lên cấp 8.',
      powerCondition: {
        type: 'units',
        note: 'Mạnh chủ yếu ở việc roll ra sớm bộ tướng 2-3 vàng lên 3★; đồ đấu sĩ/tank ghép linh hoạt vẫn giữ top ổn định.',
      },
      isReroll: true,
      earlyMidFrame: 'Giữ 50 vàng ở cấp 6 hoặc cấp 7 slow-roll tìm 3 sao cho chủ lực và chống chịu tuyến đầu.',
      positioningTips: 'Đẩy chủ lực 3 sao sang cánh yếu của đối thủ để xuyên tuyến nhanh trước khi chủ lực 4 vàng bên kia kịp tích chiêu.',
      itemKeywords: ['Huyết Kiếm', 'Quyền Năng', 'Móng Vuốt Sterak'],
      slamKeywords: ['Dây Chuyền Chuộc Tội', 'Giáp Máu'],
      compKeywords: ['Giáp Lưới', 'Áo Choàng Bạc'],
      teamPlannerCode: '0200000000000000000000000000000000TFTSetSample3',
    },
    {
      tag: 'Anti-Meta',
      prefix: '[Mẫu] Đột Biến Ấn & Tạo Tác',
      condition: 'Có Ấn tộc/hệ phù hợp hoặc Tạo Tác mở khóa sức mạnh đặc biệt ngay từ vòng 2-1.',
      powerCondition: {
        type: 'emblem',
        note: 'Phụ thuộc lớn vào Ấn tộc/hệ hoặc Tạo Tác để kích mốc đột biến; không có Ấn thì tránh ép bài.',
      },
      earlyMidFrame: 'Kích mốc tộc hệ cao sớm nhất có thể để đè nhịp lobby, giữ máu cao vào top 4 an toàn rồi xoay form 5 vàng.',
      positioningTips: 'Luôn soi nhà tranh bài hoặc nhà cầm Phong Kiếm ở 5 giây cuối; đặt tướng cầm Ấn ở vị trí an toàn tránh bị sốc chết đầu giao tranh.',
      itemKeywords: ['Bùa Xanh', 'Mũ Phù Thủy', 'Áo Choàng Bóng Tối'],
      slamKeywords: ['Giáp Vai Nguyệt Thần', 'Bùa Đỏ'],
      compKeywords: ['Đai Khổng Lồ', 'Găng Đấu Tập'],
      teamPlannerCode: '0200000000000000000000000000000000TFTSetSample4',
    },
  ];

  return specs.map((spec, idx) => {
    const traitPair = goodTraits[idx] || goodTraits[0];
    const traitName = traitPair ? traitPair[0] : 'Đội Hình';
    const traitChamps = traitPair ? [...traitPair[1]].sort((a, b) => b.cost - a.cost) : [];
    const used = new Set();
    const core = [];
    for (const c of traitChamps) {
      if (core.length < 5 && !used.has(c.apiName)) {
        core.push(c);
        used.add(c.apiName);
      }
    }
    while (core.length < 7) {
      const extra =
        pickByCost(champs, 4, 1, used)[0] ||
        pickByCost(champs, 5, 1, used)[0] ||
        pickByCost(champs, 3, 1, used)[0] ||
        pickByCost(champs, 2, 1, used)[0] ||
        pickByCost(champs, 1, 1, used)[0];
      if (!extra) break;
      core.push(extra);
    }

    const sortedByCost = [...core].sort((a, b) => b.cost - a.cost);
    const mainCarry = sortedByCost[0];
    const mainTank = sortedByCost[1] || sortedByCost[0];

    const bisItems = spec.itemKeywords.map((kw, i) => findItem(kw, i)).filter(Boolean);
    const slamItems = spec.slamKeywords.map((kw, i) => findItem(kw, i + 4)).filter(Boolean);

    // Place units on 4x7 board: frontline on row 0, flex row 1/2, backline on row 3
    const board = [];
    const frontlineCols = [1, 3, 5, 2, 4];
    const backlineCols = [0, 6, 3];
    let fIdx = 0;
    let bIdx = 0;

    const rerollTargets = spec.isReroll
      ? core
          .filter((c) => Number(c.cost) <= 3)
          .slice(0, 3)
          .map((c) => c.apiName)
      : [];
    const rerollSet = new Set(rerollTargets);

    core.forEach((c, i) => {
      const isCarry = mainCarry && c.apiName === mainCarry.apiName;
      const isTank = mainTank && c.apiName === mainTank.apiName && !isCarry;
      const putBack = isCarry || (i >= 4 && bIdx < backlineCols.length);
      const row = putBack ? 3 : fIdx >= 4 ? 1 : 0;
      const col = putBack ? backlineCols[bIdx++ % backlineCols.length] : frontlineCols[fIdx++ % frontlineCols.length];
      board.push({
        row,
        col,
        championApiName: c.apiName,
        items: isCarry ? bisItems.slice(0, 3) : isTank ? slamItems.slice(0, 2) : [],
        isCarry,
        isThreeStar: rerollSet.has(c.apiName),
      });
    });

    const matchingEmblem = emblems.find((e) => e.name.toLowerCase().includes(traitName.toLowerCase())) || emblems[idx % Math.max(emblems.length, 1)];
    const matchingArtifact = artifacts[idx % Math.max(artifacts.length, 1)];
    const matchingAugment = augments[idx % Math.max(augments.length, 1)];

    return {
      id: `sample_comp_${idx + 1}`,
      name: `${spec.prefix} (${traitName})`,
      tag: spec.tag,
      isSample: true,
      condition: spec.condition,
      powerCondition: spec.powerCondition,
      rerollTargets,
      angleTriggers: {
        emblems: matchingEmblem ? [matchingEmblem.apiName] : [],
        artifacts: matchingArtifact ? [matchingArtifact.apiName] : [],
        augments: matchingAugment ? [matchingAugment.apiName] : [],
        components: spec.compKeywords.map((kw, i) => findComp(kw, i)).filter(Boolean),
      },
      carries: [mainCarry?.apiName, mainTank?.apiName].filter(Boolean),
      earlyMidFrame: spec.earlyMidFrame,
      board,
      bisItems,
      slamItems,
      positioningTips: spec.positioningTips,
      teamPlannerCode: spec.teamPlannerCode,
      updatedAt: new Date().toISOString(),
    };
  });
}

module.exports = {
  buildSampleComps,
};
