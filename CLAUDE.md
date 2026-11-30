# EMS BIC v3

App theo dõi WIP theo lot/công đoạn cho nhà máy. UI tiếng Việt.

## Nguyên tắc
- Vanilla HTML/CSS/JS. Không framework, không bắt buộc build step. ES modules được phép.
- Giữ phong cách hiện tại. Sửa nhỏ, từng bước. Không viết lại cả file.
- Mọi chuỗi hiển thị bằng tiếng Việt.
- Không gán dữ liệu động vào innerHTML nếu chưa qua esc().
- Không commit dữ liệu thật: backup.sql, .wrangler/, .dev.vars.
- Mỗi bước trong ROADMAP.md làm xong, kiểm tra, rồi mới commit.

## Cấu trúc
- index.html, style.css, script.js: front-end (sẽ tách dần sang js/*.js)
- worker/worker.js: Cloudflare Worker (API) + D1. Phải là MỘT file, không import,
  vì người dùng copy/paste thẳng vào Cloudflare Dashboard (không dùng wrangler).
- worker/migrations/: các câu SQL đã/sẽ chạy trong D1 Console
- mock.js: backend giả, bật bằng ?mock
- archive/: bản cũ, chỉ tham khảo, không sửa

## Vai trò
- ADMIN (line_id=ALL): mã hàng, công đoạn, PO/LOT, NG, ma trận, lịch sử
- LEADER: chỉ line của mình, chuyển lot, lịch sử

## Dữ liệu cốt lõi
- Inventory là sổ cái tồn (product, lot, stage, quantity).
- NG giữ tại line: stage <STAGE>_NG (đỏ). NG đã chuyển Kho NG Kensa: <STAGE>_NGK (tím, giữ công đoạn gốc).
  Chỉ Leader line Kiểm tra (getKensaLine) được SCRAP/REWORK; Admin chỉ xem.
- Công đoạn cuối chuyển vào THANH_PHAM; giao khách (Leader ASSY) chuyển THANH_PHAM -> DA_GIAO
  và ghi bảng Shipments + Customers (tên khách không phân biệt hoa/thường).
- Gia công ngoài đi theo lộ trình, không nhảy cóc. XUAT_GCN đứng một mình = đang ở nhà gia công (kiểu 1 bước,
  người dùng dùng chính). NHAN_GCN là tùy chọn (kiểu 2 bước), nếu có phải đứng ngay sau XUAT_GCN. Front-end: gcnState().
- Mọi thay đổi tồn phải ghi Transactions_Log (type: PASS, NG, NG_TRANSFER, REWORK, SCRAP, SHIP, ADJUST...).
- Chỉ có MỘT file worker: worker/worker.js (bản chuẩn để dán lên Cloudflare). Không tạo bản worker khác.
- THƯ MỤC CHUẨN DUY NHẤT: D:\HTML-CSS\ems-bic-v3 (có git). Bản D:\App EMS-bic\ems-bic-v3-main (zip 24/11)
  đã được gộp vào ngày 30/11 (logo-nav.png, tooltip lịch sử chuyển), không chỉnh ở đó nữa.
- Tooltip ô bảng tiến độ dùng `moves` của /api/dashboard/matrix: ô OK = "Đã nhận" + "Đã chuyển đi" (mỗi lần 1 dòng),
  ô NG = ghi nhận NG / chuyển Kho NG / Kensa xử lý. Cột công đoạn xếp theo lộ trình (orderColumnsByRouting).

## Chạy và kiểm tra
- Mở index.html?mock để chạy không cần backend.
- Deploy worker: copy worker/worker.js dán vào Dashboard → Workers & Pages → Edit code → Deploy.
- Secret/binding đặt trong dashboard, không ghi vào code.
- Test logic thuần: `node --test` (sau khi có test).

## Lộ trình
Xem ROADMAP.md: dọn repo → bảo mật → toàn vẹn dữ liệu → (bỏ qua tách module) → UI/UX → tính năng mới → ERP.

## ERP (máy móc, kho NVL, BOM, kế hoạch)
Thiết kế, schema, API và checklist nằm ở `docs/ERP_PLAN.md`.
Phiên mới làm ERP: đọc docs/ERP_PLAN.md trước, làm giai đoạn đầu tiên chưa xong (mục 7),
cập nhật checklist và nhật ký (mục 9) trong file đó khi xong. Không đọc lại cả script.js/worker.js, chỉ grep phần cần.
