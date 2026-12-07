# GEMINI.md — Quy tắc vận hành dự án TFT FLEX

## 1. Tổng quan kiến trúc
- **Ứng dụng:** TFT FLEX (Desktop App chạy qua `server.js` tại `127.0.0.1:3847` + Web deploy từ thư mục `public/`).
- **Backend & Đồng bộ:**
  - `server.js` / `api/index.mjs`: API server cục bộ và serverless endpoint.
  - `lib/metaSync.js`: Cào, chuẩn hóa và hợp nhất dữ liệu từ **MetaTFT** và **TFT Academy**.
  - `lib/storage.js`: Lưu trữ dữ liệu cục bộ tại `%APPDATA%\TFT-FLEX\data`.
  - `lib/gemini.js`, `lib/patchAnalysis.js`, `lib/unitStats.js`, `lib/itemStats.js`, `lib/riotApi.js`: Phân tích meta và AI Coach.
- **Frontend (`public/`):**
  - `public/index.html`: Khung giao diện chính (kèm query `?v=` chống cache).
  - `public/js/tab-meta.js`: Hiển thị Kho Giáo Án, Tier, chỉ số AVP và chi tiết đội hình.
  - `public/js/tab-chotbai.js`: Chấm điểm chốt bài theo mảnh đồ, Ấn, Lõi.
  - `public/js/chat-widget.js`, `public/js/web-storage.js`, `public/js/tab-tuong.js`, `public/js/tab-thongke.js`, `public/js/tab-phienban.js`.

## 2. Quy tắc tiết kiệm Quota & Token (BẮT BUỘC)
- **TUYỆT ĐỐI KHÔNG đọc trực tiếp toàn bộ nội dung** các tệp dữ liệu lớn:
  - `public/fallback-data/*.json` (đặc biệt `meta-comps.json`, `game-data.json`)
  - `data/**`, `graphify-out/**`, `.agents/**`, `node_modules/**`, `release/**`
  - Các tệp thực thi/nén: `*.exe`, `*.zip`
- **Khi cần kiểm tra hoặc sửa dữ liệu JSON lớn:** Viết script Node.js ngắn chạy qua terminal để lọc, đếm hoặc biến đổi dữ liệu thay vì in cả tệp JSON ra ngữ cảnh.
- **Đọc có chọn lọc:** Chỉ mở đúng tệp và đúng đoạn dòng cần sửa; không quét toàn bộ repo nếu đã biết rõ tệp đích.

## 3. Quy ước dữ liệu MetaTFT & TFT Academy
- **MetaTFT (`source: "MetaTFT"`):** Có chỉ số trận đấu thực (`avp`, `top4`, `winrate`, `count > 0`) và tự tính `tier` (`S` / `A` / `B` / `C` / `X`).
- **TFT Academy (`source: "TFTAcademy"`):** Bài hướng dẫn tĩnh — **không có thống kê trận đấu** (`metaStats.avp = null`, `top4 = null`, `count = 0`). Hiển thị nhãn `Tier <X> • TFT Academy (<Lối chơi>)`, tuyệt đối không bịa số AVP/Top4 và tránh so sánh `null <= 4.0` trong JS.
- **Chuẩn hóa tiếng Việt (`applyVietnameseGuides` trong `lib/metaSync.js`):**
  - Mọi bài từ cả 2 nguồn phải có đầy đủ 4 trường tiếng Việt: `condition` (Điều kiện chốt bài), `powerCondition.note` (Điều kiện sức mạnh), `earlyMidFrame` (Khung giữ máu đầu/giữa game), và `positioningTips` (Tips xếp bài khắc chế).
  - Không đổ `tips` tiếng Anh của TFT Academy vào `positioningTips`.
  - Lọc bỏ mọi mã trang bị chưa hoàn thiện chứa `CHANGEME`.

## 4. Quy trình kiểm tra & Git
- **Kiểm tra trước khi xong việc:** Chạy `node --check <file_da_sua>` cho mọi tệp JS bị chỉnh sửa; kiểm tra JSON hợp lệ nếu có đụng vào file `.json`.
- **Tắt server nền cũ khi sửa backend (`lib/`, `server.js`):** Gọi `POST http://127.0.0.1:3847/api/internal/shutdown` trước khi khởi động lại app.
- **Đẩy code lên GitHub:** Kiểm tra nhánh hiện tại (`git status -sb`). Nếu local đang ở `master` mà remote dùng `main`, đẩy bằng `git push origin master:main` (không push `secrets.json`, `.env*`, `data/`, `graphify-out/`, `*.zip`).
