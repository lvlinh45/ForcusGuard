# Nâng cấp nhập đề — nhiều định dạng, giữ nguyên câu và hình

Chỉ thay đổi luồng **nhập đề** (`backend/src/services/examDocService.js`, `universalFormats.js`, `QuestionBankManager.jsx`). Không đụng phân quyền, lịch thi, chấm điểm hay giao diện khác.

## Định dạng hỗ trợ

| Nhóm | Định dạng | Cách đọc |
|---|---|---|
| Văn bản | `.docx`, `.pdf`, `.txt`, `.md`, `.html` | mammoth / pdf-parse / text, giữ thứ tự câu |
| Bảng tính | `.xlsx` (luồng cũ), `.xls`, `.csv` | ExcelJS / SheetJS, nhận header tiếng Việt lẫn tiếng Anh |
| Dữ liệu | `.json` | mảng hoặc `{questions:[...]}` — `stem`, `options`, `correct_answer`, `statements` |
| Trình chiếu / văn bản mở | `.pptx`, `.odt` | đọc XML nén, tách từng slide/đoạn văn |
| Ảnh đề | `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp` | **OCR cục bộ Tesseract** (`vie+eng`), không gửi ảnh ra dịch vụ bên ngoài |

## Các dạng câu nhận diện
- Trắc nghiệm 1 đáp án `A. B. C. D.` (kể cả các phương án nằm cùng dòng, kể cả PDF ghi "A." ở dòng này và công thức ở dòng sau).
- Đúng/Sai nhiều ý `a) b) c) d)`, tự động đọc bảng đáp án cuối đề.
- Trả lời ngắn, tự luận.
- Nhận diện `PHẦN I–IV` để gán đúng loại câu ngay cả với PDF.
- Ảnh trong DOCX được tách thành file thật, nhúng lại đúng câu/phương án, không nén lại.
- Ký tự toán học (φ, ω, Δ, π, ¹, ₂, ⇒, √...) tự đổi sang LaTeX `$...$` để KaTeX hiển thị, tránh lỗi font/mất ký hiệu.

## Đối soát "không sót câu"
Sau khi parse, hệ thống đếm số `Câu N` trong đề gốc (bỏ các cụm "trả lời từ câu 1 đến câu 16") và so với số câu đọc được. Nếu thiếu, trả cảnh báo kèm số liệu trong màn hình xem trước. Câu không nhận diện được phương án/đáp án **vẫn được giữ lại** dạng tự luận để giám thị bổ sung — không bị bỏ thầm.

## Kiểm thử đã chạy (thực tế)

- Đề Vật lí 11 THPT Hải Lăng (`.docx` đính kèm): **25/25 câu**, đúng `16 trắc nghiệm + 2 đúng/sai + 4 trả lời ngắn + 3 tự luận`, **4 ảnh** giữ lại, **0 cảnh báo**.
- Bộ fixture tự tạo: JSON (4 câu), CSV (2), XLS (2), HTML (2), ODT (2), PPTX (2), PNG OCR (1).
- 3 đề PDF thật tải từ mạng (Toán THPT 2025): 44, 88, 26 câu — đều đọc hết, phân loại theo PHẦN I–IV.
- Gọi API `/api/questions/import` với **10 file trên**, lặp **3 vòng**: **11 PASS / 0 FAIL** mỗi vòng (`test_upload_api.py`).
- Luồng lưu đề → thí sinh làm bài: lưu 25 câu, thí sinh `P1-01` nhận đủ 25 câu kèm 4 ảnh.

## Lưu ý khi dùng
- Ảnh/OCR: hãy xem lại số liệu và công thức trong màn hình xem trước trước khi bấm lưu.
- PDF bị lỗi font (ký hiệu toán nằm rời như `S ABC`, `2 a =`) là do chính file PDF; hệ thống giữ nguyên văn bản gốc và gán vào đúng phương án, không tự sửa thành sai.
- File tối đa 20 MB.

## Bố cục đề mới: nội dung đề → HẾT → đáp án (hỗ trợ từ bản này)
- Đọc được đề có đáp án ở cuối dạng **bảng** (`Câu | 1 | 2 ...` + `ĐA | B | A ...`) lẫn dạng **chữ**:
  `PHẦN II ... • Câu 1: a) Đúng | b) Sai (...)`, `PHẦN III ... • Câu 2: 510 (...)`, `PHẦN IV ...` (hướng dẫn chấm).
- Cắt đề đúng tại chữ **HẾT** ngay trước phần đáp án, không cắt nhầm ở HẾT của lời giải hay ở "lời giải chi tiết" trong đề.
- Đáp án Đúng/Sai đọc theo từng ý (kể cả khi mỗi ý một dòng); trả lời ngắn lấy đúng giá trị trước phần giải thích.
- Hình trong DOCX được tách nguyên byte (không nén lại) và gắn đúng câu; đã đối chiếu MD5 với `word/media`.
- Tệp không phải đề (ma trận/đặc tả) bị từ chối với thông báo rõ thay vì tạo câu rác.
- Kiểm thử: `test_de_mau_moi.py` (19 mục: đủ câu, đúng loại, đúng đáp án từng câu, đúng hình) + bộ test cũ.

## Bổ sung dạng đề (bản này)
- Nhận dạng đề **Tin học/THPT** với `PHẦN I/II/III`, câu `Câu 1:` và phương án bị PDF tách dòng (`A.`, `B.`... riêng dòng vẫn ghép đúng).
- Nhận dạng **HSG**: `Bài 1 (4,0 điểm). ...` là câu tự luận; các ý `a) b)` nằm trong thân bài, không bị đổi thành phương án; phần `ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM` đọc thành đáp án tự luận.
- Đọc bảng đáp án ở cuối đề cho cả 3 phần: `Câu 1 2 3` + `Chọn C A C`, bảng Đ/S dọc `a) Đ a) S...`, trả lời ngắn `Đáp án 0,91 0,62...`; khoá đáp án tách theo từng PHẦN nên số câu trùng giữa các phần không bị lẫn.
- Cắt đề tại chữ HẾT cuối cùng, bỏ phần ma trận/lời giải phía sau; tệp ma trận/đặc tả bị từ chối rõ ràng.
- Hỗ trợ `.txt` HSG Tin và PDF THPT thật trong bộ test; xem `test_dang_de_moi.py`, `test_dap_an_thpt.py`.
