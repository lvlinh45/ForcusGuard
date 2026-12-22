# FocusGuard — Hệ Thống Giám Sát Thi Trực Tuyến Bằng Edge AI

FocusGuard là hệ thống hỗ trợ giám sát thi trực tuyến theo kiến trúc **Edge AI (Client-side MediaPipe Face Mesh)** kết hợp **ReactJS (Shadcn UI)**, **Node.js (Express + Socket.IO)**, **MongoDB Atlas** và triển khai trọn gói qua **Docker Compose**.

---

## 1. Tính năng nổi bật

### AI tích hợp
| AI | Chạy ở đâu | Cấu hình | Chức năng |
|---|---|---|---|
| **MediaPipe Face Mesh 468/478 landmark** | Trình duyệt (`ProctoringMonitor`) | CDN, không cần key | Nhận diện khuôn mặt, EAR/MAR, hướng đầu, nhiều người, glass-reflection filter |
| **MediaPipe Object Detector (EfficientDet-Lite0)** | Trình duyệt | CDN, không cần key | Phát hiện **điện thoại / tài liệu (sách)** trong khung hình → báo admin ngay |
| **LLM chấm trả lời ngắn** (tương thích OpenAI) | Backend | `AI_ENABLED`, `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` | Chấm theo ngữ nghĩa, chấp nhận cách viết tương đương; dùng được OpenAI hoặc **Ollama local** (`http://localhost:11434/v1`) |

### Bố cục file Excel nhập đề

| Cột | Nội dung |
|---|---|
| A | Câu hỏi (có thể dán kèm hình vẽ/đồ thị) |
| B | Loại: `TNKQ` / `Trắc nghiệm khách quan` · `TNĐS` / `Trắc nghiệm đúng sai` · `Trả lời ngắn` · `TL` / `Tự luận` |
| C–F | Các ý A/B/C/D (hoặc các ý của câu đúng/sai) |
| G | Đáp án đúng: `B`, `A B` / `A và B` (nhiều đáp án), `Đ, S, Đ, S` (đúng/sai), hoặc đáp án văn bản |

Ảnh dán trong Excel được đọc từ `xl/media` và gắn vào đúng câu (hoặc đúng phương án) theo vị trí neo của ảnh. File DOCX/PDF xuất ra dùng font **Arial** để dấu tiếng Việt không bị lỗi trên mọi máy.

### Phiếu xác nhận bài làm

Sau khi nộp, thí sinh tải được **Phiếu xác nhận bài làm** (`.docx`) theo bố cục: họ tên · SBD · thời gian nộp · bảng *Chi tiết phương án đã chọn* (đáp án đã chọn / đáp án đúng / kết quả) · ô chữ ký thí sinh + 2 giám thị.

API AI: `GET /api/ai/status`, `POST /api/ai/grade-short`, `POST /api/ai/explain` (chỉ admin). Khi chưa cấu hình, luồng chấm thường (exact-match) vẫn chạy như cũ, API trả 503 với thông báo rõ ràng.

### Phía Thí sinh (`/`)
- **Kiểm tra Webcam & Tư thế AI trước khi thi:** Hiển thị khung hình `640×480` lật gương kèm khung oval căn chỉnh và 3 chỉ số live (`Khuôn mặt`, `Tư thế đầu`, `EAR / MAR`) giúp thí sinh biết ngay góc ngồi & ánh sáng đã đạt chuẩn chưa.
- **Giám sát Edge AI trực tiếp trên trình duyệt (không gửi video thô về server):**
  - Độ phân giải suy luận `640×480` tối ưu cho máy phòng tin học cấu hình vừa và thấp.
  - **Dual Glass Reflection Filter & Center-Locking:** Khóa thí sinh chính ở vùng trung tâm, lọc nhiễu phản xạ gọng kính khi bật đa khuôn mặt (`maxNumFaces: 4`).
  - **Sinh trắc học EAR / MAR & tư thế đầu (`headX`, `headY`):** Kết hợp cờ trạng thái (`State Flag`) và ngưỡng giữ `CONFIRM_FRAMES` (~1 giây) để hạn chế báo nhầm.
  - **Chống gian lận chuyển tab (`visibilitychange` & `window.blur`)** và **tín hiệu Heartbeat 5 giây/lần** để phát hiện đóng băng JS hoặc tắt camera.
- **Đề thi xáo trộn & chấm điểm phía Server:** Câu hỏi và phương án được xáo trộn theo **mã đề** (101, 102, ...) gán cố định cho từng thí sinh, không trả đáp án đúng về trình duyệt, tự động khóa màn hình nếu chạm ngưỡng vi phạm.
- **Nhiều dạng câu hỏi làm trực tiếp trên web:** trắc nghiệm A/B/C/D, **trả lời ngắn** (ô nhập tự do), **đúng/sai nhiều phát biểu** (tích Đúng/Sai từng ý). Ảnh hình vẽ và công thức hoá học (`H₂SO₄`, số mũ, ký tự đặc biệt) giữ nguyên định dạng Word, không mờ, không sai.
- **Chống gian lận đa nhiệm:** bắt buộc **toàn màn hình** khi làm bài (thoát toàn màn hình → báo giám thị ngay), phát hiện **mở nhiều tab cùng lúc** (BroadcastChannel), đổi tab/thu nhỏ cửa sổ.
- **Lưu & tải lại bài thi:** toàn bộ bài làm được lưu kèm đáp án từng câu, tải về **DOCX** (đề + đáp án, hoặc bài làm có điểm và dấu đúng/sai).

### Phía Giám thị / Quản trị (`/admin`)
- **Xác thực tài khoản Giám thị (HMAC-SHA256 Token):** Bảo vệ toàn bộ API nhật ký, thí sinh, ảnh bằng chứng và bộ đề.
- **Theo dõi thời gian thực qua Socket.IO:** Nhận cảnh báo vi phạm tức thì (phát hiện người thứ 2 trong khung hình: ~150ms), cảnh báo mất Heartbeat 15s, và chủ động **Khóa / Mở khóa** màn hình thí sinh.
- **Lưu ảnh bằng chứng dạng `.jpg` nhẹ trên ổ đĩa:** Chỉ lưu đường dẫn trong MongoDB, tránh phình dung lượng database.
- **Quản lý nhiều phòng thi & Bộ đề thi:**
  - Chuyển đổi nhanh hoặc tạo phòng thi mới (`PHONG1`, `PHONG2`, `PHONG3`...).
  - **Import đề từ `.docx`, `.pdf`, `.txt`, `.xlsx` hoặc `.json`**, xem trước số câu theo từng dạng, thêm nối tiếp hoặc thay thế bộ đề.
  - **Cấu hình số mã đề** và bật/tắt xáo phương án; **xuất đề + đáp án ra `.docx`**.
  - Tạo, sửa, xóa từng câu hỏi trực quan và quản lý danh sách tài khoản thí sinh.
- **Xuất báo cáo Excel (`.xlsx`) nội bộ** bằng `exceljs` gồm 2 sheet: *Nhật ký vi phạm* và *Danh sách thí sinh*.

---

## 2. Cấu trúc thư mục

```text
ForcusGuard/
├── backend/                  # Node.js + Express + Socket.IO + Mongoose
│   ├── src/
│   │   ├── config/           # env.js, db.js (MongoDB Atlas)
│   │   ├── middleware/       # authMiddleware.js
│   │   ├── models/           # Account, StudentSession, ViolationLog, QuestionBank
│   │   ├── routes/           # authRoutes, examRoutes, adminRoutes, roomRoutes
│   │   ├── services/         # seedService, excelService
│   │   ├── socket/           # socketHandler (Realtime + 5s Heartbeat watchdog)
│   │   ├── utils/            # auth, time, shuffle, snapshotStorage
│   │   └── server.js
│   └── Dockerfile
├── frontend/                 # ReactJS + Vite + Tailwind CSS + Shadcn UI
│   ├── src/
│   │   ├── components/
│   │   │   ├── ui/           # Shadcn UI primitives
│   │   │   ├── shared/       # AppHeader, ProctoringMonitor, ViolationTable, SnapshotModal...
│   │   │   └── admin/        # QuestionBankManager (Import Excel/JSON, CRUD câu hỏi)
│   │   ├── lib/              # api.js, socket.js, format.js, aiProctoring.js
│   │   └── pages/            # StudentExamPage, AdminDashboardPage, StudentProfilePage
│   ├── nginx.conf
│   └── Dockerfile
├── FocusGuard/               # Hồ sơ tài liệu và báo cáo phản biện sản phẩm
├── docker-compose.yml
├── .env.example
└── .gitignore
```

---

## 3. Yêu cầu hệ thống

- **Docker Desktop** (khuyên dùng, đã tích hợp `docker compose`)
- Kết nối Internet tới **MongoDB Atlas** (hoặc MongoDB server riêng)
- Máy thí sinh có **Webcam** (trình duyệt hiện đại: Chrome / Edge)

*(Nếu chạy phát triển không qua Docker: cần **Node.js v20+ / v22 LTS** và `npm`.)*

---

## 4. Hướng dẫn cài đặt & chạy bằng Docker (Khuyên dùng)

### Bước 1: Tạo file cấu hình `.env`
Sao chép từ `.env.example` sang `.env` ở thư mục gốc (hoặc chỉnh sửa trực tiếp file `.env` hiện có):

```env
PORT=5000
ROOM_CODE=PHONG1
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net
MONGODB_DB_NAME=focusguard
ADMIN_USER=admin
ADMIN_PASS=focusguard@2026
AUTH_SECRET=focusguard_internal_hmac_secret_2026_change_in_prod
AUTO_LOCK_THRESHOLD=5
HEARTBEAT_TIMEOUT_MS=15000
UPLOAD_DIR=./uploads/snapshots
```

### Bước 2: Build và khởi chạy toàn bộ hệ thống
Mở **Docker Desktop** (chờ trạng thái *Running*), sau đó mở terminal tại thư mục gốc `ForcusGuard` và chạy:

```bash
docker compose up -d --build
```

Kiểm tra trạng thái các container:

```bash
docker compose ps
```

Khi `focusguard-backend` hiển thị `(healthy)` và `focusguard-frontend` hiển thị `Up`:
- **Cổng Thí sinh:** http://localhost:3001/
- **Cổng Giám thị (Admin):** http://localhost:3001/admin

### Các lệnh Docker hữu ích
```bash
# Xem log backend
docker logs -f focusguard-backend

# Dừng hệ thống
docker compose down
```

---

## 5. Tài khoản mẫu mặc định

Khi khởi động lần đầu, hệ thống tự seed dữ liệu mẫu vào MongoDB (database `focusguard`) cho 2 phòng:

| Vai trò | Đường dẫn | Thông tin đăng nhập |
| :--- | :--- | :--- |
| **Giám thị (Admin)** | `/admin` | Tài khoản: `admin` · Mật khẩu: `focusguard@2026` *(cấu hình trong `.env`)* |
| **Thí sinh Phòng 1** | `/` | Phòng: `PHONG1` · SBD: `P1-01` đến `P1-10` · Mật khẩu: `111` |
| **Thí sinh Phòng 2** | `/` | Phòng: `PHONG2` · SBD: `P2-01` đến `P2-10` · Mật khẩu: `222` |

---

## 6. Hướng dẫn chạy chế độ Development (Không dùng Docker)

Mở 2 terminal riêng biệt tại thư mục gốc:

**Terminal 1 — Backend (cổng 5000):**
```bash
cd backend
npm install
npm run dev
```

**Terminal 2 — Frontend (cổng 3001, tự proxy `/api` & `/socket.io` sang 5000):**
```bash
cd frontend
npm install
npm run dev
```

---

## 7. Triển khai trong mạng LAN

Trình duyệt web hiện đại **chỉ cho phép truy cập Camera (`getUserMedia`)** trên `http://localhost` hoặc kết nối **`https://`**. Vì vậy trên máy khác trong LAN phải dùng cổng HTTPS, không dùng `http://<IP>:3001`.

### Cổng truy cập
| Cổng | Giao thức | Dùng khi nào |
|---|---|---|
| `3001` | HTTP | Chỉ trên máy chủ (`http://localhost:3001`) |
| `3443` | HTTPS (tự ký) | Máy khác trong LAN (`https://<IP-LAN>:3443`) |

### Các bước
1. Chạy stack: `docker compose up -d --build`
2. IP đang dùng trong chứng chỉ: **172.22.16.1** (card `vEthernet (WSL (Hyper-V firewall))`).
   Đây là địa chỉ nội bộ của máy chủ — máy khác chỉ vào được nếu cùng dải mạng đó (xem ghi chú cuối mục).
3. Nếu IP khác IP đã tạo trong chứng chỉ, tạo lại (thay IP thật vào):
   `bash frontend/certs/generate-cert.sh 172.22.16.1`
   rồi `docker compose restart frontend`
4. Mở trên máy khác trong LAN: `https://172.22.16.1:3443`
5. Trình duyệt sẽ cảnh báo chứng chỉ tự ký → bấm **Advanced → Proceed to 172.22.16.1 (unsafe)**. Sau đó cấp quyền camera.
6. Mở firewall Windows cho 2 cổng (PowerShell với quyền Admin):
   ```powershell
   New-NetFirewallRule -DisplayName "FocusGuard LAN 3443" -Direction Inbound -Protocol TCP -LocalPort 3443 -Action Allow
   New-NetFirewallRule -DisplayName "FocusGuard LAN 3001" -Direction Inbound -Protocol TCP -LocalPort 3001 -Action Allow
   ```

Chứng chỉ tự ký nằm ở `frontend/certs/` (bị `.gitignore` bỏ qua `*.pem` khi dùng git, nhưng vẫn có trong bản zip này).

### Bỏ cảnh báo "trang web không an toàn" (khuyến nghị)

Cert tự ký luôn gây cảnh báo vì máy khách không biết ai ký nó. Cách chuẩn trong LAN là dùng **CA nội bộ** rồi cài CA đó lên từng máy **một lần**:

```bash
bash frontend/certs/generate-cert.sh 172.22.16.1   # tạo Root CA + cert server ký bởi CA
docker compose restart frontend
```

File cần cài lên máy khách: **`frontend/certs/ca/rootCA.crt`**

| Thiết bị | Cách cài CA |
|---|---|
| Windows | Nhấp đúp `rootCA.crt` → Install Certificate → **Local Machine** → *Place all certificates in the following store* → **Trusted Root Certification Authorities** → Next/Finish → khởi động lại Chrome/Edge |
| Android | Settings → Security → Encryption & credentials → Install a certificate → **CA certificate** → chọn `rootCA.crt` (đổi đuôi thành `.crt`/`.cer` nếu cần) |
| iOS/iPadOS | Gửi file qua AirDrop/Zalo → Settings → Profile Downloaded → Install; sau đó bật Settings → General → About → **Certificate Trust Settings** → bật full trust cho "FocusGuard Local CA" |
| macOS | Nhấp đúp `rootCA.crt` → Keychain Access → System → tìm "FocusGuard Local CA" → chuột phải → Get Info → Trust → **Always Trust** |

Cài xong, mở `https://172.22.16.1:3443` sẽ **không còn cảnh báo** và ổ thanh địa chỉ hiện bình thường.

Lưu ý: `rootCA.key` trong `frontend/certs/ca/` là khoá riêng của CA — ai có file này có thể ký cert giả cho mọi tên miền. Chỉ để trên máy chủ, không phát cho học sinh.

### Hai cách khác không phải cài CA

1. **Tên miền công khai + Let's Encrypt (DNS-01)**: ví dụ `focusguard.duckdns.org` trỏ về `172.22.16.1`, xin cert bằng DNS challenge. Cert do CA công cộng ký nên **không máy nào cần cài gì**, không cảnh báo. Cần internet khi xin/gia hạn cert (90 ngày/lần, tự động bằng acme.sh).
2. **Cloudflare Tunnel / ngrok** — HTTPS công khai, không cảnh báo, nhưng traffic đi vòng qua internet nên độ trễ tăng; không phù hợp khi cần phản hồi vi phạm dưới 1 giây.

---

## 8. Chạy server riêng lẻ cho từng phòng thi

Mỗi server **chỉ phục vụ đúng 1 phòng** (`ROOM_CODE` lấy từ `.env`). Admin/thí sinh của phòng này không thể đọc hoặc thao tác dữ liệu phòng khác, kể cả khi gửi `?room=PHONG2` hay dùng token của phòng khác — middleware chặn và trả 403.

### Trường hợp 1: Mỗi phòng một máy (khuyến nghị)

Copy toàn bộ dự án vào từng máy, mỗi máy một file `.env`:

```ini
# Máy phòng 1
ROOM_CODE=PHONG1
BACKEND_PORT=5000
FRONTEND_PORT=3001
HTTPS_PORT=3443

# Máy phòng 2
ROOM_CODE=PHONG2
BACKEND_PORT=5000
FRONTEND_PORT=3001
HTTPS_PORT=3443
```

Trên mỗi máy:
```bash
docker compose up -d --build
```
Dùng chung `MONGODB_URI` Atlas thì vẫn tách biệt dữ liệu vì mọi truy vấn đều lọc theo `room_code` cố định của server.

### Trường hợp 2: Nhiều phòng trên cùng một máy

Tạo 2 thư mục riêng (mỗi thư mục là một bản project, có `.env` riêng):

```
D:\FocusGuard\PHONG1\   -> .env: ROOM_CODE=PHONG1, BACKEND_PORT=5001, FRONTEND_PORT=3002, HTTPS_PORT=3444
D:\FocusGuard\PHONG2\   -> .env: ROOM_CODE=PHONG2, BACKEND_PORT=5002, FRONTEND_PORT=3003, HTTPS_PORT=3445
```

Chạy riêng từng thư mục:
```bash
cd D:\FocusGuard\PHONG1 && docker compose -p focusguard-phong1 up -d --build
cd D:\FocusGuard\PHONG2 && docker compose -p focusguard-phong2 up -d --build
```

| Phòng | Admin | Thí sinh | HTTPS LAN |
|---|---|---|---|
| PHONG1 | `http://localhost:3002/admin` | `http://localhost:3002/` | `https://<IP>:3444` |
| PHONG2 | `http://localhost:3003/admin` | `http://localhost:3003/` | `https://<IP>:3445` |

> Mỗi bản phải có thư mục `frontend/certs` riêng nếu muốn dùng cùng lúc 2 cổng HTTPS (chứng chỉ đã tạo cho IP LAN ở mục 7).

### Tài khoản giám thị theo phòng

- Mặc định vẫn đăng nhập bằng `ADMIN_USER` / `ADMIN_PASS` trong `.env` của phòng đó.
- Tạo giám thị riêng: đăng nhập admin → API `POST /api/admin/accounts` với `{ "username": "gv1", "password": "..." }`, hoặc dùng giao diện quản lý tài khoản.
- Tài khoản giám thị chỉ tồn tại trong phòng tạo ra nó; đăng nhập ở server phòng khác sẽ bị từ chối.

### Hai phòng mẫu đã tạo sẵn (PHONG1 & PHONG2)

Chạy `node backend/seed_rooms.js` để tạo lại (idempotent):

| Phòng | Thí sinh | Mật khẩu | Giám thị |
|---|---|---|---|
| PHONG1 | `P1-01` … `P1-10` | `111` | `gv1` / `Fg@2026-P1` |
| PHONG2 | `P2-01` … `P2-10` | `222` | `gv2` / `Fg@2026-P2` |

- Mỗi bản ghi đều có `room_code`; SBD chỉ tồn tại trong phòng của nó (đăng nhập chéo phòng bị 401).
- **1 phiên/SBD**: mở tab/thiết bị thứ 2 cùng SBD sẽ bị chặn và ghi vi phạm `ĐĂNG NHẬP TRÙNG TÀI KHOẢN`.
- Giải phóng phiên: admin bấm **Giải phóng phiên** ở danh sách thí sinh (hoặc `POST /api/students/:student_id/release`) → phiên cũ bị ngắt, thí sinh đăng nhập lại được.
- Cổng & kênh realtime tách theo phòng: `room:<PHONG>:admins`, `student:<PHONG>:<SBD>`.

### Kiểm tra cách ly

```bash
curl http://localhost:5001/api/health   # -> {"room_code":"PHONG1"}
curl http://localhost:5002/api/health   # -> {"room_code":"PHONG2"}
```
Gọi API phòng 1 bằng token của phòng 2 → HTTP 403.

### Lịch thi & thời gian làm bài

- Admin: thẻ **Lịch Thi Phòng ...** → chọn *Thời điểm phát đề* (`datetime-local`, giờ VN) và *Thời gian làm bài (phút)* → **Lưu lịch thi**.
- Để mở ngay: bấm **Mở ngay (xóa lịch)**.
- Trước giờ phát đề, API `/api/get-exam` trả 403 và thí sinh thấy màn hình đếm ngược; tuyệt đối không trả câu hỏi ra trình duyệt.
- Hết thời gian → tự động nộp bài. Sau khi nộp, thí sinh xem lại đáp án nhưng giám sát (FaceMesh + Object Detector + tab/fullscreen) vẫn tiếp tục chạy.
