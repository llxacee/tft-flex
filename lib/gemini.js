const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

async function fetchJson(url, options = {}, timeoutMs = 45000) {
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
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function mapGeminiError(err) {
  const msg = String(err?.message || '');
  if (err?.name === 'AbortError') {
    return 'Hết thời gian chờ phản hồi từ Gemini. Vui lòng thử lại.';
  }
  if (err?.status === 400 || /API key not valid/i.test(msg)) {
    return 'Gemini API Key không hợp lệ. Vui lòng kiểm tra lại khóa trong Cài đặt.';
  }
  if (err?.status === 403) {
    return 'Khóa API chưa được cấp quyền hoặc bị chặn truy cập Gemini.';
  }
  if (err?.status === 429 || /quota|rate limit/i.test(msg)) {
    return 'Khóa API đang hết hạn mức hoặc bị giới hạn tốc độ. Hãy chờ một chút rồi thử lại.';
  }
  return `Không thể kết nối Gemini: ${msg}`;
}

const PREFERRED_MODEL_ORDER = [
  'gemini-2.5-flash',
  'gemini-3-flash-preview',
  'gemini-2.5-pro',
  'gemini-flash-latest',
  'gemini-3.1-flash-lite',
];

async function discoverCandidateModels(apiKey, preferredModel = '') {
  const url = `${GEMINI_BASE}/models?key=${encodeURIComponent(apiKey)}`;
  const data = await fetchJson(url, {}, 20000);
  const models = Array.isArray(data.models) ? data.models : [];
  const supported = models
    .filter(
      (m) =>
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes('generateContent') &&
        /gemini/i.test(m.name || '') &&
        !/tts|image|audio|embedding|aqa|robotics|computer-use|deep-research/i.test(m.name || '')
    )
    .map((m) => (m.name || '').replace(/^models\//, ''));

  if (!supported.length) {
    return ['gemini-2.5-flash', 'gemini-3-flash-preview'];
  }

  const ordered = [];
  const addIfSupported = (name) => {
    if (name && supported.includes(name) && !ordered.includes(name)) {
      ordered.push(name);
    }
  };

  if (preferredModel) addIfSupported(preferredModel);
  for (const name of PREFERRED_MODEL_ORDER) addIfSupported(name);
  for (const name of supported) {
    if (/flash/i.test(name) && !/lite|exp/i.test(name)) addIfSupported(name);
  }
  for (const name of supported) addIfSupported(name);

  return ordered.slice(0, 4);
}

function parseJsonResponse(text) {
  const cleaned = String(text || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

async function callGenerateContent(apiKey, model, payload) {
  const url = `${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const data = await fetchJson(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    60000
  );
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.text || '').join('\n').trim();
  if (!text) {
    throw new Error('Gemini không trả về nội dung phân tích.');
  }
  return text;
}

async function callGenerateContentWithFallback(apiKey, candidates, payload) {
  let lastErr = null;
  for (const model of candidates) {
    try {
      const text = await callGenerateContent(apiKey, model, payload);
      return { model, text };
    } catch (err) {
      lastErr = err;
      const retryable = err?.status === 429 || err?.status === 404 || err?.status === 500 || err?.status === 503;
      if (!retryable) throw err;
    }
  }
  throw lastErr || new Error('Không thể nhận phản hồi từ Gemini.');
}

async function testConnection(apiKey, preferredModel = '') {
  if (!apiKey || !apiKey.trim()) {
    return { ok: false, message: 'Bạn chưa nhập Gemini API Key.' };
  }
  try {
    const candidates = await discoverCandidateModels(apiKey.trim(), preferredModel);
    const { model } = await callGenerateContentWithFallback(apiKey.trim(), candidates, {
      contents: [{ role: 'user', parts: [{ text: 'Trả lời đúng 1 chữ: OK' }] }],
      generationConfig: { maxOutputTokens: 16, temperature: 0 },
    });
    return {
      ok: true,
      model,
      message: 'Kết nối Gemini thành công! Sẵn sàng phân tích.',
    };
  } catch (err) {
    return {
      ok: false,
      message: mapGeminiError(err),
    };
  }
}

async function analyzeBot4Match({ apiKey, preferredModel, match, description, imagesBase64, errorTags, gameContext }) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Bạn chưa nhập Gemini API Key trong mục Cài đặt (⚙️).');
  }
  try {
    const candidates = await discoverCandidateModels(apiKey.trim(), preferredModel);
    const tagList = (errorTags || []).map((t) => `- [${t.phase}] ${t.label}`).join('\n') || '- Chưa chọn thẻ lỗi cụ thể';
    const augText = (match.augments || []).filter(Boolean).join(', ') || 'Chưa ghi nhận';
    const mr = match.matchReview;
    const reviewSummary = mr
      ? [
          `- Đánh giá 3 giai đoạn: Đầu trận (${mr.early?.grade || '?'}: ${mr.early?.comment || ''}) | Giữa trận (${mr.mid?.grade || '?'}: ${mr.mid?.comment || ''}) | Cuối trận (${mr.late?.grade || '?'}: ${mr.late?.comment || ''})`,
          `- Tempo Roll: ${mr.tempo?.statusLabel || '?'} (Nhịp ${mr.tempo?.effectiveType || '?'}, chuẩn ${mr.tempo?.benchmarkStage || '?'}, thực tế roll ở ${mr.tempo?.actualStage || '?'})`,
          `- Tối ưu trang bị: ${mr.items?.scorePct !== null && mr.items?.scorePct !== undefined ? `${mr.items.scorePct}%` : 'Chưa chấm'} (${mr.items?.comment || ''})`,
        ].join('\n')
      : '';

    const rd = match.riotData;
    const riotBoardSummary = rd
      ? [
          `- Dữ liệu thật từ Riot: Cấp cuối ${rd.level} | Dừng ở vòng ${rd.lastRoundLabel || '?'} | Vàng dư lúc chết: ${rd.goldLeft}v | Loại ${rd.playersEliminated || 0} nhà`,
          `- Tộc/hệ kích hoạt: ${(rd.traits || []).map((t) => `${t.numUnits} ${t.name}`).join(', ') || 'Không rõ'}`,
          `- Đội hình cuối trận: ${(rd.units || [])
            .map((u) => `${u.name} ${u.tier}★ (${(u.items || []).map((i) => i.name).join(', ') || 'không đồ'})`)
            .join(' | ')}`,
        ].join('\n')
      : '';

    const promptText = [
      `Bối cảnh phiên bản game hiện tại: ${gameContext?.setName || 'TFT hiện tại'} (Bản vá ${gameContext?.patch || 'mới nhất'}).`,
      `Thông tin trận đấu vừa out top:`,
      `- Thứ hạng: Top ${match.rank}`,
      `- Chế độ: ${match.mode || 'Rank'}`,
      `- Đội hình đã chơi: ${match.compName || 'Không rõ'}`,
      `- 3 Lõi nâng cấp: ${augText}`,
      ...(riotBoardSummary ? [riotBoardSummary] : []),
      ...(reviewSummary ? [reviewSummary] : []),
      `- Các lỗi người chơi tự nhận diện:\n${tagList}`,
      `- Mô tả chi tiết tình huống từ người chơi: ${description || 'Không có mô tả thêm (hãy phân tích dựa trên ảnh chụp và các lỗi đã chọn).'}`,
      ``,
      `YÊU CẦU: Trả về đúng 1 object JSON hợp lệ (không thêm chữ bên ngoài) với đúng 3 trường bằng tiếng Việt súc tích, đúng ngôn ngữ cộng đồng TFT Việt Nam (slam đồ, roll, eco, tempo, scout, giữ máu, out top):`,
      `{`,
      `  "turningPoint": "Mô tả chính xác bước ngoặt sai lầm chí mạng trong trận này (2-3 câu ngắn, đi thẳng vào vấn đề).",`,
      `  "mitigation": "Phương án giảm thiểu rủi ro tối ưu nếu gặp lại tình huống này (2-3 ý hành động rõ ràng).",`,
      `  "rule": "Đúng 1 câu Luật Chống Ngu cực kỳ súc tích dưới 18 chữ để người chơi ghim lên đầu màn hình."`,
      `}`,
    ].join('\n');

    const parts = [{ text: promptText }];
    for (const img of imagesBase64 || []) {
      if (img?.data && img?.mimeType) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.data,
          },
        });
      }
    }

    const { model, text: rawText } = await callGenerateContentWithFallback(apiKey.trim(), candidates, {
      systemInstruction: {
        parts: [
          {
            text: 'Bạn là huấn luyện viên Đấu Trường Chân Lý (TFT) trình độ Thách Đấu chuyên phân tích mổ băng cho người chơi bán chuyên. Nói thẳng, ngắn gọn, thực chiến, không lan man.',
          },
        ],
      },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: 'application/json',
      },
    });

    const parsed = parseJsonResponse(rawText);
    return {
      model,
      turningPoint: String(parsed.turningPoint || '').trim(),
      mitigation: String(parsed.mitigation || '').trim(),
      rule: String(parsed.rule || '').trim(),
    };
  } catch (err) {
    throw new Error(mapGeminiError(err));
  }
}

async function summarizeLast10Bot4({ apiKey, preferredModel, matches, allErrorTags, gameContext }) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Bạn chưa nhập Gemini API Key trong mục Cài đặt (⚙️).');
  }
  if (!matches || matches.length === 0) {
    throw new Error('Chưa có trận Bot 4 nào trong lịch sử để tổng hợp.');
  }
  try {
    const candidates = await discoverCandidateModels(apiKey.trim(), preferredModel);
    const tagById = new Map((allErrorTags || []).map((t) => [t.id, `[${t.phase}] ${t.label}`]));

    const lines = matches.slice(0, 10).map((m, idx) => {
      const tags = (m.errorTagIds || []).map((id) => tagById.get(id) || id).join(', ') || 'Không gắn thẻ';
      const augs = (m.augments || []).filter(Boolean).join(', ') || 'Không rõ';
      return `Trận ${idx + 1}: Top ${m.rank} | ${m.mode || 'Rank'} | Bài: ${m.compName || 'Không rõ'} | Lõi: ${augs} | Lỗi: ${tags} | Ghi chú: ${m.description || '-'} | Phân tích trước đó: ${m.aiAnalysis?.turningPoint || '-'}`;
    });

    const promptText = [
      `Bối cảnh: ${gameContext?.setName || 'TFT'} (Bản vá ${gameContext?.patch || 'mới nhất'}).`,
      `Dưới đây là ${Math.min(matches.length, 10)} trận Bot 4 (Top 6-8) gần nhất của người chơi:`,
      lines.join('\n'),
      ``,
      `Hãy tổng hợp và trả về đúng 1 object JSON hợp lệ bằng tiếng Việt tự nhiên theo cộng đồng TFT:`,
      `{`,
      `  "topBadHabit": "Chỉ rõ 1 thói quen xấu lặp lại nhiều nhất gây mất điểm kèm dẫn chứng ngắn gọn (2-3 câu).",`,
      `  "principles": [`,
      `    "Nguyên tắc vàng 1 cần sửa ngay trong buổi chơi tới (ngắn gọn dưới 20 chữ)",`,
      `    "Nguyên tắc vàng 2 cần sửa ngay trong buổi chơi tới (ngắn gọn dưới 20 chữ)",`,
      `    "Nguyên tắc vàng 3 cần sửa ngay trong buổi chơi tới (ngắn gọn dưới 20 chữ)"`,
      `  ]`,
      `}`,
    ].join('\n');

    const { model, text: rawText } = await callGenerateContentWithFallback(apiKey.trim(), candidates, {
      systemInstruction: {
        parts: [
          {
            text: 'Bạn là huấn luyện viên TFT chuyên nghiệp đang tổng hợp chuỗi trận out top của học viên bán chuyên để sửa dứt điểm thói quen xấu.',
          },
        ],
      },
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: 'application/json',
      },
    });

    const parsed = parseJsonResponse(rawText);
    return {
      model,
      topBadHabit: String(parsed.topBadHabit || '').trim(),
      principles: Array.isArray(parsed.principles) ? parsed.principles.slice(0, 3).map((p) => String(p).trim()) : [],
    };
  } catch (err) {
    throw new Error(mapGeminiError(err));
  }
}

async function analyzePatchNotes({ apiKey, preferredModel, patchNotesText, patchTitle, liveReport, gameContext }) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Bạn chưa nhập Gemini API Key trong mục Cài đặt (⚙️).');
  }
  try {
    const candidates = await discoverCandidateModels(apiKey.trim(), preferredModel);
    const styles = liveReport?.metaPace?.styles || {};
    const champs = liveReport?.topChampions || {};
    const rising = liveReport?.risingComps || [];

    const statsSummary = [
      `- Số liệu thực tế (${Number(liveReport?.totalGames || 0).toLocaleString('vi-VN')} trận):`,
      `  + Reroll: ${styles.reroll?.sharePct ?? '?'}% lượt chơi, AVP ${styles.reroll?.avgAvp ?? '?'}, Top4 ${styles.reroll?.top4Rate ?? '?'}%`,
      `  + Fast 8: ${styles.fast8?.sharePct ?? '?'}% lượt chơi, AVP ${styles.fast8?.avgAvp ?? '?'}, Top4 ${styles.fast8?.top4Rate ?? '?'}%`,
      `  + Fast 9: ${styles.fast9?.sharePct ?? '?'}% lượt chơi, AVP ${styles.fast9?.avgAvp ?? '?'}, Top4 ${styles.fast9?.top4Rate ?? '?'}%`,
      `- Tướng 1-3 vàng nổi bật: ${(champs.rerollStars || []).map((c) => `${c.name} (${c.avp})`).join(', ') || 'Không rõ'}`,
      `- Tướng 4 vàng nổi bật: ${(champs.fourCostStars || []).map((c) => `${c.name} (${c.avp})`).join(', ') || 'Không rõ'}`,
      `- Tướng 5-7 vàng nổi bật: ${(champs.fiveCostStars || []).map((c) => `${c.name} (${c.avp})`).join(', ') || 'Không rõ'}`,
      `- Các bài đang nổi lên: ${rising.map((r) => `${r.name} (AVP ${r.avp}, xu hướng ${r.diffPlace >= 0 ? '+' : ''}${r.diffPlace})`).join(' | ') || 'Không rõ'}`,
    ].join('\n');

    const notesClip = String(patchNotesText || '').trim().slice(0, 12000);
    const promptText = [
      `Bối cảnh: ${gameContext?.setName || 'TFT'} (Bản vá ${liveReport?.patch || gameContext?.patch || 'mới nhất'}).`,
      `Tiêu đề ghi chú bản cập nhật: ${patchTitle || 'Ghi chú bản cập nhật ĐTCL'}`,
      ``,
      `DỮ LIỆU THỐNG KÊ THỰC TẾ:`,
      statsSummary,
      ``,
      notesClip
        ? `NỘI DUNG GHI CHÚ BẢN CẬP NHẬT:\n${notesClip}`
        : `Không có văn bản ghi chú đính kèm thêm — hãy tổng hợp dựa trên số liệu thống kê thực tế ở trên.`,
      ``,
      `YÊU CẦU: Phân tích bản cập nhật và trả về đúng 1 object JSON hợp lệ bằng tiếng Việt tự nhiên theo cộng đồng TFT Việt Nam (dễ hiểu, thực chiến, ngắn gọn, dùng thuật ngữ quen thuộc như Reroll, Fast 8, Fast 9, slam đồ, giữ máu, chốt bài):`,
      `{`,
      `  "metaStyle": "Chọn 1 nhãn ngắn: Fast 8/9 chủ đạo | Reroll chủ đạo | Cân bằng Reroll & Fast 8/9",`,
      `  "metaSummary": "Giải thích ngắn gọn 2-3 câu vì sao bản này chơi Reroll hay Fast 8/9 hiệu quả hơn.",`,
      `  "buffedHighlights": ["3 đến 5 gạch đầu dòng về tướng/tộc hệ mạnh nhất hoặc được tăng sức mạnh rõ rệt trong bản này"],`,
      `  "nerfedWarnings": ["2 đến 4 gạch đầu dòng về tướng/bài yếu đi hoặc cần cẩn trọng khi đánh"],`,
      `  "risingCompsTakeaways": ["3 đến 4 gạch đầu dòng về các bài đang nổi lên sau update và điều kiện chốt"],`,
      `  "climbTips": ["Đúng 3 mẹo leo rank cực gọn (mỗi câu dưới 18 chữ để người chơi ghim lên đầu màn hình)"]`,
      `}`,
    ].join('\n');

    const { model, text: rawText } = await callGenerateContentWithFallback(apiKey.trim(), candidates, {
      systemInstruction: {
        parts: [
          {
            text: 'Bạn là huấn luyện viên Đấu Trường Chân Lý trình độ Thách Đấu chuyên đọc bản vá và tổng hợp xu hướng meta cho người chơi leo rank.',
          },
        ],
      },
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      generationConfig: {
        temperature: 0.35,
        responseMimeType: 'application/json',
      },
    });

    const parsed = parseJsonResponse(rawText);
    const cleanArr = (arr, limit) =>
      Array.isArray(arr) ? arr.slice(0, limit).map((x) => String(x || '').trim()).filter(Boolean) : [];

    return {
      model,
      metaStyle: String(parsed.metaStyle || 'Cân bằng Reroll & Fast 8/9').trim(),
      metaSummary: String(parsed.metaSummary || '').trim(),
      buffedHighlights: cleanArr(parsed.buffedHighlights, 5),
      nerfedWarnings: cleanArr(parsed.nerfedWarnings, 4),
      risingCompsTakeaways: cleanArr(parsed.risingCompsTakeaways, 4),
      climbTips: cleanArr(parsed.climbTips, 3),
    };
  } catch (err) {
    throw new Error(mapGeminiError(err));
  }
}

module.exports = {
  testConnection,
  analyzeBot4Match,
  summarizeLast10Bot4,
  analyzePatchNotes,
};
