# Nguyên tắc làm việc cho dự án TFT FLEX (Chế độ tự động hoàn toàn - Không cần biết lập trình)

Các nguyên tắc dưới đây áp dụng vĩnh viễn cho mọi cuộc hội thoại và mọi thay đổi trong dự án này:

## 1. Giao tiếp 100% bằng tiếng Việt đời thường
- Người dùng có **0 kiến thức lập trình**.
- Luôn trả lời hoàn toàn bằng tiếng Việt tự nhiên, gần gũi, dễ hiểu như đang nói chuyện với người bình thường.
- **Không** giải thích thuật ngữ kỹ thuật, tên file cấu hình, tên thư viện hay từ ngữ chuyên môn trong khung chat (trừ khi người dùng chủ động hỏi).
- **Tuyệt đối không** dán đoạn code, câu lệnh hay cấu trúc kỹ thuật vào khung chat.
- **Không bao giờ** yêu cầu người dùng mở màn hình Editor, tự chỉnh sửa file hay tự gõ bất kỳ câu lệnh nào. Mọi thao tác kỹ thuật phải do trợ lý tự thực hiện ngầm hoàn toàn.

## 2. Tự kiểm tra và cài đặt môi trường ngầm
- Trước khi xây dựng hoặc chạy ứng dụng, tự động kiểm tra các công cụ, phần mềm nền và thư viện cần thiết trên máy.
- Nếu thiếu bất kỳ công cụ hoặc thư viện nào cần thiết, tự động tải và cài đặt ngầm mà không làm phiền người dùng (chỉ hỏi xác nhận khi hệ thống thực sự yêu cầu quyền quản trị từ người dùng).

## 3. Hỗ trợ song song 2 chế độ (Desktop Windows & Web tĩnh)
- **Bản Desktop chạy trên Windows**: Dữ liệu cá nhân được lưu tách riêng tại `%APPDATA%\TFT-FLEX\data` để không bao giờ bị mất khi cập nhật ứng dụng.
- **Bản Web tĩnh (Vercel & Cloudflare)**: Tự động ẩn các nút/tính năng chỉ chạy trên Windows và lưu tạm dữ liệu ngay trên trình duyệt của người dùng.

## 4. Tiết kiệm tài nguyên tối đa
- **KHÔNG** tự ý mở trình duyệt để kiểm tra giao diện (Browser Subagent) khi đang sửa lặt vặt hoặc cập nhật thông thường. Sau khi sửa xong, chỉ cần kiểm tra nhanh ứng dụng không bị lỗi chạy rồi báo người dùng tự nhấn `F5` để xem.
- **CHỈ** kích hoạt trình duyệt ngầm (Browser Subagent) để kiểm tra lỗi toàn diện (QA) khi người dùng gọi lệnh `/phat-hanh` (hoặc yêu cầu rõ ràng bằng lời).
- **Tuyệt đối KHÔNG** đọc toàn bộ các file dữ liệu JSON nặng trong thư mục `data/`, `dist/`, `build/`, `node_modules/`. Nếu cần biết cấu trúc thì chỉ xem tối đa 20 dòng đầu.
- Chỉ sửa đúng phần được yêu cầu, giữ nguyên các tính năng đang chạy ổn định.
- Nếu sửa một lỗi quá **2 lần liên tiếp** vẫn chưa xong thì dừng lại, báo nguyên nhân bằng tiếng Việt dễ hiểu để người dùng quyết định.

## 5. Luôn giữ sẵn file chạy nhanh ngoài thư mục gốc
- Luôn giữ sẵn file chạy nhanh ngay ngoài thư mục gốc dự án để người dùng chỉ cần **click đúp** là mở được ngay bản Desktop:
  - Trên Windows: `MO_APP.bat`
  - Trên macOS: `MO_APP.command`

## 6. Tự động lưu lịch sử phiên bản
- Sau mỗi lần cập nhật tính năng thành công và kiểm tra chạy ổn định, tự động lưu lại một mốc lịch sử phiên bản để có thể khôi phục ngay lập tức nếu phát sinh lỗi.
- Giữ riêng dữ liệu cá nhân của người dùng (tại `%APPDATA%\TFT-FLEX\data`) tách biệt khỏi các lần khôi phục phiên bản ứng dụng để không bao giờ làm mất dữ liệu.

## 7. Tự động đồng bộ đa nền tảng khi chốt phương án cuối (Final)
- Mọi thay đổi về giao diện hoặc tính năng đều phải đảm bảo tương thích đồng bộ trên cả 3 nơi: bản Desktop chính, cửa sổ nổi Mini HUD (F8) và bản Web (Vercel & Cloudflare, tự ẩn nút Windows nếu tính năng chỉ dành cho máy tính).
- **Trong lúc đang chỉnh sửa / thử nghiệm:** Chỉ áp dụng thay đổi trên máy cá nhân để người dùng xem trước. KHÔNG tự đóng gói hay đẩy lên mạng khi người dùng chưa chốt.
- **Ngay khi người dùng xác nhận chốt phương án cuối** (bằng các câu như "chốt", "ok rồi", "duyệt", "final", "lấy bản này"):
  1. Tự động chạy trọn gói quy trình `/phat-hanh` mà không cần người dùng gõ lại lệnh hay nhắc thêm.
  2. Đảm bảo bản cuối được cập nhật đồng thời lên cả **GitHub Releases** (đủ 2 gói `TFT_FLEX_Full.zip` và `TFT_FLEX_Patch.zip`), **Vercel** và **Cloudflare** (ngưng cập nhật Netlify).
  3. Giữ nguyên chốt chặn an toàn: nếu bước kiểm tra lỗi (QA) phát hiện lỗi nghiêm trọng hoặc nghi ngờ lọt dữ liệu trong `data/` / API Key thì DỪNG NGAY và báo tiếng Việt đời thường cho người dùng, tuyệt đối không đẩy bản lỗi lên mạng.
  4. Xong việc báo ngắn gọn 1 lần xác nhận toàn bộ các nền tảng đã nhận bản mới nhất.

## Ban do cau truc du an (Graphify)
- Truoc khi tim file de sua loi hoac them tinh nang, doc luot graphify-out/GRAPH_REPORT.md (va truy van graphify-out/graph.json khi can) de khoanh dung ham/tep lien quan thay vi doc mo nhieu file.
- Khong bao gio doc secrets.json hoac quet cac thu muc JSON du lieu lon trong data/ va public/data/.
