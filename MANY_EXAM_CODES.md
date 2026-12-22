# Nhiều mã đề — nạp thủ công từng mã

Mỗi mã đề là **một file đề riêng** (khác số câu, khác nội dung, khác đáp án đều được). Quản trị viên nạp từng mã một; hệ thống gán cố định mã cho từng thí sinh theo số báo danh.

## Dùng
1. Vào **Quản trị → Bộ đề & Import → Nhiều Mã Đề — Nạp Thủ Công**.
2. Nhập mã (vd `101`), tên gợi nhớ (tùy chọn), bấm **Nạp file cho mã 101**.
3. Lặp lại với `102`, `103`... Mỗi lần nạp lại cùng một mã sẽ thay thế mã đó.
4. Bấm **Gán mã cho toàn bộ thí sinh**. Bảng SBD → mã hiện ngay bên dưới.
5. Thí sinh đăng nhập → tự nhận đúng mã đã gán; tải lại trang vẫn giữ nguyên mã và thứ tự câu.

## Quy tắc gán
- Mã được chọn ổn định theo hash của SBD, nhưng nếu trùng với 2 SBD sát nhau thì tự đổi sang mã khác.
- Với **3 mã trở lên**: 2 SBD bất kỳ cách nhau 1 hoặc 2 vị trí luôn khác mã.
- Với **2 mã**: bảo đảm 2 SBD liền kề khác mã (không thể hơn với chỉ 2 mã).
- Khi thêm/xóa mã, hệ thống **tự gán lại toàn bộ**; bấm "Gán mã..." bất kỳ lúc nào cũng cho kết quả y hệt (ổn định).

## Tương thích
- **Chưa nạp mã nào** → dùng hoàn toàn cơ chế cũ (`Số mã đề` + xáo câu/phương án). Cấu hình cũ không bị mất.
- Đã nạp mã → chấm bài, xem lại bài, xuất DOCX bài làm đều đọc **đúng mã của thí sinh đó**, không phải mã của bộ đề chung.
- Danh sách mã chỉ trả số câu và cơ cấu, **không trả nội dung câu hỏi/đáp án**.

## API
| Method | Endpoint | Chức năng |
|---|---|---|
| GET | `/api/questions/variants` | Danh sách mã (siêu dữ liệu) |
| POST | `/api/questions/variants/import` | Nạp 1 mã: `{code, filename, file_base64, title}` |
| DELETE | `/api/questions/variants/:code` | Xóa 1 mã và gán lại |
| POST | `/api/questions/variants/assign` | Gán lại tất cả SBD |
| GET | `/api/questions/variants/assignments` | Bảng SBD → mã |

## Test đã chạy
`test_variants.py`: **23 PASS / 0 FAIL** — nạp 3 mã (4/2/25 câu), từ chối mã sai định dạng, 11 thí sinh được gán đủ 3 mã, 0 cặp SBD sát nhau trùng mã, gán lại ổn định, tải lại cùng mã/cùng thứ tự câu, nộp bài mã 101 được **7.5/10** (3 câu đúng + 1 tự luận chờ chấm), xem lại đúng đáp án của mã 101, xóa mã 102 → còn 101/103. Sau khi xóa sạch mã, đường cũ vẫn trả mã 101 và 25 câu như trước.
