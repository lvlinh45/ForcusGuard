# Nâng cấp thị giác — Edge AI chống gian lận

Chỉ sửa luồng thị giác (`frontend/src/lib/visionAnalytics.js` mới, `ProctoringMonitor.jsx`, `format.js`). Không đụng đề thi, phân quyền, chấm điểm, lịch thi.

## Chỗ còn thiếu của bản cũ
| Thiếu sót | Hậu quả |
|---|---|
| Chỉ đo quay đầu bằng mũi/má, **không đọc hướng mống mắt** | Liếc mắt sang trái/phải mà đầu vẫn thẳng → không bị bắt |
| `head_y` là vị trí mũi trong khung, **không phải độ cúi tương đối** | Ngồi gần/xa camera dễ báo nhầm; cúi xuống giấy lâu không phân biệt được |
| Không có miễn trừ khi viết bài | Nhìn xuống giấy làm Toán dễ bị tính vi phạm |
| Không nhận diện che mặt / áp camera | Thí sinh che mặt vẫn có thể qua được nếu FaceMesh còn bám |
| Không phân biệt chớp mắt và nhắm kéo dài rõ ràng | Dễ báo oan hoặc bỏ sót ngủ gật |
| EAR trong module phân tích mới dùng nhầm cặp landmark (đã sửa) | Sai số sinh trắc |
| Bảng vi phạm chưa có màu cho loại mới | Khó đọc trên trang giám thị |

## Đã bổ sung
1. **Hướng nhìn mắt (iris 468/473)** — `gx, gy` chuẩn hoá theo chiều dài mắt. Liếc ngang `|gx| ≥ 0.42` giữ **650 ms** hoặc **2 lần trong 1,5 s** → `LIẾC NGANG` / `LIẾC NGANG LẶP LẠI`. Chỉ báo khi đầu vẫn thẳng (`|yaw| < 0.38`) để không trùng với "quay đầu".
2. **Độ cúi tương đối** — hiệu chuẩn 5 s đầu (`pitch` baseline), ngưỡng `0.055`. Cúi liên tục >1,8 s mà không ngước → `CÚI XUỐNG`; >6 s → `CÚI LÂU`.
3. **Miễn trừ nhìn xuống giấy khi viết** — nếu ngước lại ít nhất mỗi **4 s** thì không báo; phân biệt rõ với cúi lâu xem điện thoại/tài liệu.
4. **Che mặt / che camera** — diện tích mặt <55% giá trị hiệu chuẩn, giữ 800 ms → `CHE MẶT / CHE CAMERA`.
5. **Ngủ gật** — EAR <0,15 giữ 600 ms → `NGỦ GẬT`; khẩu hình MAR >0,68 → `CẢNH BÁO SINH TRẮC (EAR/MAR)`; chớp mắt <250 ms không báo.
6. **Lọc bóng kính & khóa mặt trung tâm** — giữ nguyên, không tính bóng phản chiếu là người thứ 2.
7. **Màu nhãn vi phạm mới** trên bảng giám thị (đỏ: nhiều người/tab/cúi lâu/che mặt/liếc lặp; cam: liếc ngang/cúi xuống/ngủ gật/sinh trắc).
8. Mọi vi phạm vẫn gửi ảnh chụp **tức thời** qua Socket.IO, chạy Edge AI trên trình duyệt — **không gửi/lưu video thô lên máy chủ**.

## Test (`node test_vision.mjs`, 15 kịch bản)
- Không báo oan: ngồi yên 7 s, chớp mắt 160 ms, cúi xuống giấy có ngước mỗi 3 s, bóng kính phản chiếu.
- Báo đúng: nói chuyện, ngủ gật, liếc ngang dài, liếc ngang ngắt quãng, quay đầu, cúi >4 s không ngước, cúi >6 s, che mặt, có người thứ 2, rời khung hình.
- Kết quả: **15 PASS / 0 FAIL**, lặp **3 vòng** liên tiếp.
- `npm run build` ✓ built in 7.92 s; bundle sau rebuild chứa chuỗi `LIẾC NGANG`; admin/student HTTP & HTTPS trả 200.

## Giữ nguyên
Các luồng cũ (tab switch, thoát fullscreen, mở nhiều tab, heartbeat 2 s, object detector điện thoại/tài liệu, khóa sau 5 vi phạm + mở khóa qua giám thị) **không đổi**.
