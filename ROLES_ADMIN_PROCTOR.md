# Đăng nhập & nhãn theo vai trò (nhiều phòng chạy song song)

> Container: `focusguard-da-phong-backend` / `focusguard-da-phong-frontend` (Compose project `forcusguard-da-phong`).
> Một cổng duy nhất phục vụ mọi phòng — không còn mỗi phòng một container.

## Link cố định
| Vai trò | Link |
|---|---|
| Quản trị viên + Giám thị (chung 1 cổng đăng nhập) | `/admin` |
| Thí sinh | `/student` |
| HTTPS (camera) | `https://<IP-LAN>:3443/admin` · `https://<IP-LAN>:3443/student` |

Chỉ điền **tên đăng nhập + mật khẩu**; không chọn phòng, không có nút "Về phòng thi".

## Nhãn
- Quản trị viên: `Quản trị viên`.
- Giám thị: `THPT Hải Lăng · Phòng N` (trường + phòng giám sát, lấy từ tài khoản).
- Thí sinh: `THPT Hải Lăng · Phòng N` (trường + phòng thi, tự vào đúng phòng).

## Quyền (server chặn bằng JWT + `requireAuth`)
| Chức năng | Quản trị viên | Giám thị |
|---|---|---|
| Tạo/xóa phòng thi, đặt trường + số phòng | ✅ | ❌ 403 |
| Tạo tài khoản giám thị (kèm nhãn trường + phòng) | ✅ | ❌ 403 |
| Nhật ký vi phạm | ❌ 403 | ✅ (phòng mình) |
| Thí sinh đang thi, khóa/giải phóng phiên | ❌ 403 | ✅ (phòng mình) |
| Tải đề / nhiều mã đề / import | ❌ 403 | ✅ (phòng mình) |
| Tài khoản thí sinh (tạo/sửa/xóa) | ❌ 403 | ✅ (phòng mình) |
| Đặt lịch phát đề | ❌ 403 | ✅ (phòng mình) |

Token giám thị/thí sinh mang `room_code`; mọi API dùng token làm phòng, tham số `?room=` từ client bị bỏ qua → không đọc được dữ liệu phòng khác.

## Nhiều phòng, xóa là dừng ngay
- 1 tiến trình backend + 1 DB, dữ liệu tách theo `room_code`; các phòng chạy song song, không phòng nào phụ thuộc phòng khác.
- Admin tạo phòng = tạo bản ghi `Room` (`PHONG3`, trường, số phòng) và cấp tài khoản giám thị cho phòng đó.
- Admin xóa phòng = `Room.active=false`: đăng nhập mới bị 403 ngay, token cũ bị 403 ngay, phiên thi của phòng bị đóng; dữ liệu giữ lại để đối soát.
- Seed chỉ tạo phòng mẫu khi DB chưa có phòng nào; phòng đã xóa không tự sống lại.

## Dữ liệu mẫu
- Trường **THPT Hải Lăng**, Phòng 1 và Phòng 2.
- Giám thị: `gv1` → Phòng 1, `gv2` → Phòng 2 (mật khẩu `PROCTOR_PASS`, mặc định `proctor@2026`).
- Thí sinh: mỗi phòng 10 em — Phòng 1 `P1-01…P1-10` (mật khẩu `111`), Phòng 2 `P2-01…P2-10` (mật khẩu `222`).
- Quản trị viên: `admin` (mật khẩu `ADMIN_PASS` trong `.env`).

## Kiểm thử
- `tests/test_roles_api.py` **31/31**: admin bị 403 ở toàn bộ chức năng giám thị và ngược lại; nhãn đúng; token rác/không token bị 401.
- `tests/test_multiroom.py` **30/30** (lặp 3 vòng): nhãn phòng, 10 thí sinh/phòng, cách ly phòng, tạo phòng 3 → giám thị phòng 3 đăng nhập → xóa phòng 3 → bị chặn ngay, phòng 1 vẫn chạy.
- Các bộ cũ: mã đề 23/23, tải đề 11/11, đề mẫu 6/6, phiên đơn 8/8, thị giác 15/15.
- Giao diện kiểm bằng trình duyệt thật: admin chỉ 1 mục "Phòng thi & Giám thị"; giám thị 4 mục nghiệp vụ; thí sinh không còn ô chọn phòng và tự vào đúng phòng.

## Điều hành thử một kì thi (`tests/test_exam_cycle.py` 25/25 × 2 vòng)
2 phòng song song: admin + gv1 + gv2 đăng nhập → giám thị đặt lịch mở đề → 4 thí sinh 2 phòng đăng nhập, nhận đề → giám thị chỉ thấy thí sinh phòng mình → nộp bài, chấm điểm, xem lại → admin tạo phòng 4 giữa kì thi, giám thị phòng 4 đăng nhập → xóa phòng 4 → giám thị phòng 4 bị chặn ngay, phòng 1/2 vẫn chạy bình thường.

## Lỗi đã sửa: đăng xuất sau vài giây
Bộ hẹn giờ 5 giây gọi lại hàm đồng bộ tạo từ closure cũ (khi chưa biết vai trò), nên tài khoản admin vẫn gọi API giám thị, nhận 403 và frontend xóa token → bị đẩy ra trang đăng nhập.
- Gốc: thêm `role` vào dependency của `syncStudentsAndLogs` để hàm được tạo lại đúng vai trò.
- Triệu chứng: 403 không còn xóa phiên; chỉ 401 (token hết hạn/sai) mới đăng xuất.
Kiểm bằng trình duyệt thật: admin và gv2 giữ đăng nhập sau 18 giây (trước đó admin bị đăng xuất sau ~5 giây).

## Đồng bộ thời gian thực giữa thí sinh và giám thị (đa phòng)
Đo bằng socket thật trong trình duyệt, 2 phòng cùng lúc:
- Vi phạm P1-01 → giám thị phòng 1: **52–78 ms**; P2-01 → giám thị phòng 2: **48–82 ms**.
- Không lẫn phòng: sự kiện phòng 1 tuyệt đối không tới giám thị phòng 2.
- Trạng thái camera/AI đổi → giám thị nhận `student_status` trong **< 100 ms** (trước đây chỉ có bảng 5 giây/ lần).
- Mất kết nối / heartbeat → giám thị nhận trạng thái mới ngay khi watchdog phát hiện.
- Giám thị bị xóa phòng → quay về trang đăng nhập ngay (`room_closed`).

Đã sửa trong quá trình kiểm:
1. `isExamOpenNow` dùng biến `user` ngoài phạm vi → lỗi ReferenceError; giờ tính lịch mở đề riêng từng phòng, cache theo phòng.
2. `send_violation` dùng `room` chưa khai báo trên đường báo vi phạm.
3. Watchdog chỉ có 1 cờ chung cho mọi phòng → phòng chưa tới giờ làm phòng khác không được báo.

## Dọn file thừa
Đã xóa bản tĩnh cũ của giao diện (`admin.html`, `student.html`, `student-profile.html`) và 2 CSDL SQLite cũ (`focusguard_PHONG1.db`, `focusguard_PHONG_3001.db`) vì giao diện chính là React (`/admin`, `/student`) và dữ liệu nằm ở MongoDB; làm sạch ảnh/phương tiện đề do test trước để lại trong `backend/uploads/exam-media`.

## Đồng bộ nút "Tải lại" & giữ trạng thái khi F5 (bản này)
- Nút **Tải lại** của giám thị đồng bộ lại danh sách thí sinh đã vào phòng + nhật ký vi phạm và báo thời gian phản hồi (đo thực tế ~187 ms). Socket vừa kết nối lại cũng tự đồng bộ ngay, không phải chờ vòng 5 giây.
- Danh sách thí sinh có cột **Camera / AI** cập nhật tức thì qua sự kiện `student_status`.
- **F5 giữ nguyên trạng thái**: thí sinh đang bị khóa thì sau khi tải lại vẫn bị khóa (đã test thật); đáp án đang làm dở được khôi phục; đăng nhập vẫn giữ nhờ token + phiên đã lưu.
- **Toàn màn hình liên tục** đến khi đăng xuất: bấm vào giao diện thi là tự vào lại; thoát toàn màn hình vẫn bị ghi vi phạm và camera/AI vẫn chạy bình thường. Chỉ khi đăng xuất mới được rời toàn màn hình.
- **Chặn tổ hợp phím gian lận** khi đang thi: Ctrl/Cmd+C/V/X/A/S/P/R/T/U/I/J/N/W/Q/M/O/L/F/K/H, F12, PrintScreen, Esc, Alt+Tab, Alt+F4, chặn sao chép/cắt/dán, menu chuột phải và kéo thả. F5 vẫn được phép (theo yêu cầu giữ trạng thái khi tải lại) nhưng có hộp xác nhận rời trang.

## Phiếu xác nhận bài làm, xem đáp án và reset phiên (bản này)
- **Phiếu xác nhận PDF** theo đúng mẫu: tiêu đề căn giữa, 3 dòng thông tin, dòng phân mục, từng câu kèm dòng `=> Phương án chọn: ... | Đáp án đúng: ...` màu xanh, 3 cột chữ ký. Tải được ở cả giám thị (bảng thí sinh) và **thí sinh ngay sau khi nộp**; thí sinh chỉ tải được phiếu của chính mình.
- Câu Đúng/Sai in bằng chữ cái như mẫu (A, B, ...), không còn dạng `a: Đúng`.
- Phiếu dùng đúng mã đề đã phát và đúng thứ tự câu thí sinh nhận được.
- **Sau khi nộp bài**, đăng nhập lại (hoặc F5) thấy ngay bảng kết quả và phần **Xem Lại Bài Làm**: đáp án đã chọn + đáp án đúng của mọi câu (kể cả câu đúng).
- **Reset dữ liệu phòng**: thí sinh đang thực sự trong phòng thi (còn heartbeat) được giữ lại, chỉ xóa vi phạm và đặt lại đếm lỗi; chỉ những phiên đã ngắt kết nối mới bị xóa. Nếu phiên bị xóa nhầm khi thí sinh vẫn đang thi, heartbeat tự tạo lại phiên nên không biến mất khỏi danh sách giám thị.

## Đồng hồ đếm ngược theo giờ máy chủ (Việt Nam)
- Thí sinh chỉ dùng giờ máy chủ (`server_now` từ API) để đếm ngược và chờ phát đề; máy thí sinh sai đồng hồ vài giờ vẫn đếm đúng.
- Đồng bộ lại mỗi 15 giây trong lúc thi; giám thị thấy đồng hồ giờ Việt Nam thật trên thẻ Lịch thi.
- Đã kiểm thật trên trình duyệt với đồng hồ máy bị lệch +3 giờ và −5 giờ: đếm ngược đúng, hết giờ tự nộp bài.

## Cập nhật bản này
- **Thí sinh không được tải phiếu xác nhận bài làm**: nút đã gỡ khỏi giao diện thí sinh; API `/api/exam/export-confirmation-pdf/:student_id` chỉ cho `admin` và `proctor` (thí sinh nhận 403). Giám thị vẫn tải được.
- **Tạo phòng**: số phòng được trùng giữa các địa điểm khác nhau; cùng địa điểm + cùng số phòng bị chặn (409). Mã phòng do máy chủ tự sinh duy nhất (VD `PHONG21-THPTDIADIE`).
- **Tự nộp khi hết giờ**: máy chủ quét mỗi 5 giây; khi quá hạn, mọi thí sinh còn phiên trong phòng được nộp ngay bằng bài làm tạm (autosave), kể cả trình duyệt đã đóng. Thí sinh nhận `exam_forced_submit`, giao diện khóa thao tác và hiện lại nút Đăng xuất.
- **Nút Đăng xuất** ẩn ngay khi vào phòng thi, chỉ hiện lại sau khi đã nộp bài (nộp tay hoặc tự nộp).
- **Autosave bài làm** mỗi lần sửa đáp án (sau 1 giây) lên `/api/exam/draft`.
- Kiểm thử mới: `test_tu_nop_het_gio.py` (tự nộp toàn phòng), `test_phong_trung.py` (trùng số phòng/địa điểm), `test_dap_an_thpt.py` (đáp án từng PHẦN + quyền tải phiếu), `test_dang_de_moi.py` (PDF THPT/Tin/HSG).
- **Thị giác giữ nguyên phiên bản trước**: miễn trừ cúi xuống giấy có ngước lên mỗi 4s, báo CÚI XUỐNG/CÚI LÂU, che mặt, liếc ngang, ngủ gật...; không thêm ngưỡng mới (theo yêu cầu).

## Giám sát sau khi nộp bài sớm
- Thí sinh nộp bài trước giờ kết thúc vẫn tiếp tục bị giám sát (camera, AI, phím cấm, toàn màn hình, nhiều tab) cho đến khi hết giờ hoặc đăng xuất.
- Vi phạm sau khi nộp vẫn được ghi nhật ký và gửi cảnh báo cho giám thị; phiên giữ trạng thái `submitted`.
- Chỉ khi đã hết giờ mới dừng giám sát. Nút Đăng xuất vẫn hiện sau khi nộp.
- Kiểm thử: `tests/test_post_submit_monitoring.mjs` (5 mục).
