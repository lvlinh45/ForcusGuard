# Bổ sung tính năng poster đã ghi mà mã chưa có

Chỉ thêm đúng 2 tính năng thiếu; không đổi phần tải đề, thị giác, chấm điểm, giao diện khác.

## 1. Mỗi số báo danh chỉ 1 phiên làm bài
- Khi một SBD mở bài ở thiết bị/trình duyệt thứ hai, kết nối mới **thay thế** kết nối cũ: máy cũ nhận `session_released` và bị ngắt; máy mới tiếp tục làm bài bình thường.
- Đồng thời ghi nhật ký vi phạm `ĐĂNG NHẬP TRÙNG TÀI KHOẢN` như trước.
- Cài đặt ở `backend/src/socket/socketHandler.js` (bản đồ `studentSockets` theo phòng + SBD).

## 2. Giải phóng phiên (cho đăng nhập lại)
- Nút **Giải phóng** ở bảng thí sinh trang quản trị (`AdminDashboardPage.jsx`).
- API: `POST /api/students/:id/lock` với `{ release: true }` → xóa `StudentSession`, phát `session_released` tới máy thí sinh, cập nhật danh sách cho giám thị.
- Thí sinh nhận thông báo, được đưa về màn hình đăng nhập nhưng **bài làm đã lưu trên máy không bị xóa** (đăng nhập lại còn khôi phục).
- Giám thị có thể giải phóng khi thí sinh mất mạng/đổi máy mà phiên cũ còn treo.

## Ghi chú về các tuyên bố poster khác
- “Đẩy cảnh báo trước khi ghi DB”: mã hiện phát cảnh báo rồi mới `await` ghi MongoDB trong cùng hàm `recordViolationAndNotify` (không chờ DB trước khi phát). Nếu muốn đúng tuyệt đối thứ tự “phát trước, ghi sau hoàn toàn”, cần tách hàng đợi ghi.
- “Ẩn nội dung đề khỏi giao diện quản trị”: hiện `/api/questions` đã **không trả nội dung câu hỏi/đáp án**; nhưng file đề gốc vẫn nằm trên máy chủ để chấm điểm.
- Số liệu 94,1% / 96,0% / 95,0%: không tái lập được từ mã hiện tại; cần giữ nhật ký đo gốc trước khi in poster.

## Kiểm thử
`tests/test_session_single.mjs`: **8/8 PASS** (2 kết nối cùng SBD → chỉ 1 phiên; máy cũ nhận thông báo; giải phóng phiên; đăng nhập lại).
Các bộ cũ vẫn qua: thị giác 15/15, tải đề 11/11, nhiều mã đề 23/23, đề mẫu 6/6.
