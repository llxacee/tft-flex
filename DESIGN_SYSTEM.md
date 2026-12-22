# DESIGN SYSTEM — TFT RACE

Tài liệu quy chuẩn giao diện cho ứng dụng **TFT RACE** (Desktop Windows + Overlay 2 lớp & Web Vercel/Cloudflare).

## 1. Nhận diện & Thanh tiêu đề
- **Tên hiển thị thống nhất**: `TFT RACE` (trên thanh tiêu đề, Overlay, Widget và tài liệu).
- **Bảo toàn dữ liệu & tương thích**: Giữ nguyên đường dẫn `%APPDATA%\TFT-FLEX\data`, tên tệp khởi chạy `TFT FLEX.exe` và repository `llxacee/tft-flex` để không mất dữ liệu hay đứt auto-update của người dùng cũ.
- Phong cách: Bảng tỷ số giải đấu Esport, gọn gàng, chỉ hiển thị tên dự án, không thêm tên nhóm hay chữ thừa.

## 2. Bảng màu: Đại dương xanh & Lửa phượng hoàng
Phân bổ tỷ lệ thị giác **70 / 20 / 10**:
- **70% Nền (Đại dương sâu)**:
  - Nền chính: `#050C16`
  - Nền thẻ / bảng phụ: `#0B172A`
  - Họa tiết nền: Lưới tactical mờ với `opacity: 0.04`
- **20% Điểm nhấn phụ (Ánh biển)**:
  - Màu chính: `#22D3EE`
  - Kết hợp viền mảnh `1px` tạo cảm giác HUD chiến thuật sắc nét.
- **10% Điểm nhấn chính (Lửa phượng hoàng)**:
  - Gradient: `#FF512F -> #F97316 -> #FBBF24`
  - Áp dụng cho: Nút hành động chính (CTA) và badge hạng **S**.
- **Màu cảnh báo nguy hiểm**:
  - Đỏ `#EF4444` dành riêng cho **Cảnh báo Tilt** và **Top 3 Tử Huyệt**.

## 3. Kiểu chữ (Typography tiếng Việt)
- **Tiêu đề & Tab điều hướng**: `Chakra Petch`
- **Nội dung & Văn bản đọc**: `Be Vietnam Pro`
- **Mọi con số (tỷ lệ, máu, vàng, cấp, chỉ số, đồng hồ, `% Độ khớp`)**: `JetBrains Mono` kết hợp `font-variant-numeric: tabular-nums` để căn thẳng hàng khi thay đổi số liệu.

## 4. Hình khối Esport & Overlay 2 Lớp (v2.0)
- **Bo góc sắc**: `4px` – `6px` cho khung, thẻ và các thành phần giao diện.
- **Cắt vát góc (Chamfered corners)**: Áp dụng cho nút hành động chính và khung **Cảnh báo Tilt**.
- **Lớp 1 (`TftOverlayCanvas`)**: GDI+ xuyên chuột 100% (`WS_EX_TRANSPARENT`), viền sáng 5 ô Shop (Vàng cho Carry, Tím cho Reroll, Xanh biển cho Khung), badge `S/A/B/C` góc trên trái Kho Vũ Khí và chính giữa bên dưới 3 Lõi.
- **Lớp 2 (3 Widget WebView2 rời)**: Nền kính mờ (`rgba(8, 17, 32, 0.88)` + `backdrop-filter: blur(10px)`), dùng chung 1 `CoreWebView2Environment`, phím tắt **`F8`** (Cửa sổ to Mini HUD), **`Alt+H`** (3 Widget nhỏ & lớp viền), **`Alt+L`** (Khóa xuyên chuột — không dùng `F9`), **`Alt+C`** (Hiệu chỉnh 10 giây).

## 5. Cấu trúc điều hướng (Gộp tab thành 4 nhóm)
1. **Trong Trận**
   - Chốt Bài Pro 3 Cột
   - Dự Đoán Lõi
   - Tính Bể Tướng & Roll
   - Giải Tộc Hệ
2. **Giáo Án & Meta**
   - Meta & Giáo Án
   - Bảng Tier
   - Thách Đấu
   - Bản Vá
3. **Tra Cứu**
   - Tướng & Đồ
   - Chỉ số Đồ & Ấn
4. **Mổ Băng**
   - Phân Tích Sau Trận & AI Coach
