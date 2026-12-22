import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Read sanitized real screenshots as base64 data URIs so HTML & PDF are 100% self-contained
const studentImgBase64 = fs
  .readFileSync(path.join(__dirname, 'screenshot_thi_sinh_clean.png'))
  .toString('base64');
const adminImgBase64 = fs
  .readFileSync(path.join(__dirname, 'screenshot_giam_thi_clean.png'))
  .toString('base64');

const SHARED_CSS = `
  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  :root {
    --navy: #0D3B66;
    --ochre: #C26A1B;
    --ochre-soft: #F7EFE4;
    --slate-bg: #F1F5F9;
    --paper: #FFFFFF;
    --cream: #FAF8F4;
    --ink: #1C252C;
    --muted: #4E5D6C;
    --rule: #C5D0DC;
    --font-head: 'Arial', 'Segoe UI', sans-serif;
    --font-body: 'Segoe UI', 'Arial', sans-serif;
  }

  html, body {
    font-family: var(--font-body);
    font-weight: 400;
    color: var(--ink);
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }

  svg text {
    font-family: 'Segoe UI', Arial, sans-serif;
  }

  /* ==================== PANEL CONTAINERS (1:1 PHYSICAL MM) ==================== */
  .panel {
    height: 1200mm;
    background: var(--cream);
    position: relative;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    padding: 16mm 18mm 14mm 18mm;
    gap: 11mm;
    border-top: 6mm solid var(--navy);
  }

  .panel-left, .panel-right {
    width: 500mm;
  }

  .panel-center {
    width: 1000mm;
  }

  /* ==================== ARCHITECTURAL HEADERS (FLAT PRINT STYLE) ==================== */
  .wing-header {
    background: var(--navy);
    color: #ffffff;
    padding: 11mm 14mm 10mm 14mm;
    border-bottom: 3.5mm solid var(--ochre);
    flex-shrink: 0;
  }

  .wing-kicker {
    font-family: var(--font-head);
    font-size: 16.5pt;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #E8CAA3;
    margin-bottom: 3.5mm;
  }

  .wing-heading {
    font-family: var(--font-head);
    font-size: 32pt;
    font-weight: 700;
    line-height: 1.2;
    text-transform: uppercase;
    letter-spacing: 0.01em;
  }

  /* Center Title Header */
  .center-header {
    background: var(--navy);
    color: #ffffff;
    padding: 13mm 18mm 12mm 18mm;
    border-bottom: 4mm solid var(--ochre);
    flex-shrink: 0;
  }

  .center-meta {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding-bottom: 5.5mm;
    margin-bottom: 7mm;
    border-bottom: 0.5mm solid rgba(255, 255, 255, 0.28);
    font-family: var(--font-head);
    font-size: 17pt;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .center-meta .field-txt {
    color: #F5CFA0;
    font-weight: 700;
  }

  .center-title {
    font-family: var(--font-head);
    font-size: 46pt;
    font-weight: 700;
    line-height: 1.2;
    text-align: center;
    text-transform: uppercase;
    letter-spacing: 0.005em;
  }

  /* Editorial KPI Strip */
  .stat-strip {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    background: var(--paper);
    border: 0.8mm solid var(--rule);
    border-left: 4mm solid var(--ochre);
    flex-shrink: 0;
  }

  .stat-cell {
    padding: 6.5mm 8mm;
    text-align: center;
    border-right: 0.6mm solid var(--rule);
  }

  .stat-cell:last-child {
    border-right: none;
  }

  .stat-val {
    font-family: var(--font-head);
    font-size: 43pt;
    font-weight: 700;
    color: var(--navy);
    line-height: 1.08;
  }

  .stat-val.accent {
    color: var(--ochre);
  }

  .stat-lbl {
    font-family: var(--font-head);
    font-size: 15pt;
    font-weight: 700;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.03em;
    margin-top: 2mm;
  }

  /* ==================== EDITORIAL CONTENT BLOCKS ==================== */
  .block {
    background: var(--paper);
    border: 0.7mm solid var(--rule);
    padding: 9.5mm 12mm;
    display: flex;
    flex-direction: column;
  }

  .block.grow {
    flex: 1;
    min-height: 0;
  }

  .block.warm {
    background: var(--ochre-soft);
    border-color: #DFC3A3;
  }

  .block.cool {
    background: var(--slate-bg);
    border-color: #B9C7D8;
  }

  /* Clean Print Section Heading */
  .sec-title {
    font-family: var(--font-head);
    font-size: 22.5pt;
    font-weight: 700;
    color: var(--navy);
    text-transform: uppercase;
    letter-spacing: 0.015em;
    padding-bottom: 3.5mm;
    margin-bottom: 6.5mm;
    border-bottom: 1.4mm solid var(--navy);
    position: relative;
    flex-shrink: 0;
  }

  .sec-title::after {
    content: "";
    position: absolute;
    left: 0;
    bottom: -1.4mm;
    width: 34mm;
    height: 1.4mm;
    background: var(--ochre);
  }

  .sec-title.ochre {
    color: #8C470D;
    border-bottom-color: var(--ochre);
  }

  .sec-title.ochre::after {
    background: var(--navy);
  }

  /* ==================== TYPOGRAPHY (STRICT 400 / 600 / 700 LOCAL WEIGHTS) ==================== */
  p, li {
    font-size: 23pt;
    line-height: 1.42;
    color: var(--ink);
    font-weight: 400;
  }

  strong, b {
    font-weight: 700;
    color: #0B1F33;
  }

  ul.clean {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 5.8mm;
  }

  ul.clean li {
    position: relative;
    padding-left: 8.5mm;
  }

  ul.clean li::before {
    content: "▪";
    position: absolute;
    left: 0;
    top: 0;
    color: var(--ochre);
    font-size: 21pt;
    line-height: 1.38;
  }

  ul.clean.navy-sq li::before {
    color: var(--navy);
  }

  .caption {
    font-size: 17pt;
    font-style: italic;
    color: var(--muted);
    text-align: center;
    margin-top: 4.5mm;
    line-height: 1.34;
  }

  .caption b {
    font-style: normal;
    font-weight: 700;
    color: var(--ink);
  }

  /* Real Academic Math Typography */
  .math-box {
    background: var(--cream);
    border-left: 2.5mm solid var(--navy);
    border-top: 0.5mm solid var(--rule);
    border-right: 0.5mm solid var(--rule);
    border-bottom: 0.5mm solid var(--rule);
    padding: 5mm 7mm;
    margin: 4mm 0;
    font-family: 'Cambria', 'Times New Roman', serif;
    font-size: 21pt;
    color: #0B1F33;
    text-align: center;
  }

  .frac {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    vertical-align: middle;
    margin: 0 2mm;
    line-height: 1.12;
  }

  .frac .num {
    border-bottom: 0.7mm solid #0B1F33;
    padding: 0 3mm 1mm 3mm;
  }

  .frac .den {
    padding: 1mm 3mm 0 3mm;
  }

  /* ==================== LEFT WING: STEPS ==================== */
  .step-list {
    display: flex;
    flex-direction: column;
    gap: 5.8mm;
  }

  .step-row {
    display: grid;
    grid-template-columns: 20mm 1fr;
    gap: 5.5mm;
    align-items: start;
    padding-bottom: 5.2mm;
    border-bottom: 0.5mm solid #DDE4EC;
  }

  .step-row:last-child {
    padding-bottom: 0;
    border-bottom: none;
  }

  .step-idx {
    font-family: var(--font-head);
    font-size: 28pt;
    font-weight: 700;
    color: var(--ochre);
    line-height: 1;
    padding-top: 1mm;
    border-right: 1.2mm solid var(--navy);
    text-align: center;
  }

  .step-row h4 {
    font-family: var(--font-head);
    font-size: 21pt;
    font-weight: 700;
    color: var(--navy);
    margin-bottom: 1.8mm;
  }

  .step-row p {
    font-size: 20.5pt;
    line-height: 1.38;
  }

  /* ==================== CENTER LAYOUT GRIDS ==================== */
  .grid-3 {
    display: grid;
    grid-template-columns: 1.05fr 1fr 0.95fr;
    gap: 10mm;
  }

  .grid-results {
    display: grid;
    grid-template-columns: 0.94fr 1.06fr;
    gap: 10mm;
  }

  .grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10mm;
  }

  .subhead {
    font-family: var(--font-head);
    font-size: 19pt;
    font-weight: 700;
    color: var(--navy);
    margin-top: 4.5mm;
    margin-bottom: 2.5mm;
  }

  .subhead:first-of-type {
    margin-top: 0;
  }

  /* Academic Table (APA/IEEE Clean Print Style) */
  table.acad-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 20pt;
    border-top: 1.4mm solid var(--navy);
    border-bottom: 1.4mm solid var(--navy);
    flex: 1;
  }

  table.acad-table th {
    background: var(--navy);
    color: #ffffff;
    font-family: var(--font-head);
    font-size: 18pt;
    font-weight: 700;
    text-align: left;
    padding: 5.5mm 5mm;
  }

  table.acad-table td {
    padding: 5.8mm 5mm;
    border-bottom: 0.5mm solid var(--rule);
    vertical-align: middle;
    line-height: 1.36;
  }

  table.acad-table tr:nth-child(even) td {
    background: #F6F8FB;
  }

  table.acad-table tr:last-child td {
    border-bottom: none;
  }

  .num-highlight {
    font-family: var(--font-head);
    font-weight: 700;
    color: var(--navy);
  }

  .num-ochre {
    font-family: var(--font-head);
    font-weight: 700;
    color: var(--ochre);
  }

  /* ==================== RIGHT WING: FEATURES, REAL SCREENSHOTS & TIMELINE ==================== */
  .feat-list {
    display: flex;
    flex-direction: column;
    gap: 5.8mm;
  }

  .feat-row {
    padding-left: 6.5mm;
    border-left: 2.2mm solid var(--navy);
  }

  .feat-row.ochre-b {
    border-left-color: var(--ochre);
  }

  .feat-row h4 {
    font-family: var(--font-head);
    font-size: 21pt;
    font-weight: 700;
    color: var(--navy);
    margin-bottom: 1.6mm;
  }

  .feat-row p {
    font-size: 20.5pt;
    line-height: 1.38;
  }

  .screenshot-frame {
    border: 0.9mm solid #94A3B8;
    background: #FFFFFF;
    padding: 2mm;
  }

  .screenshot-frame img {
    display: block;
    width: 100%;
    height: auto;
  }

  /* Clean Vertical Timeline for Future Work */
  .timeline {
    display: flex;
    flex-direction: column;
    gap: 4.5mm;
    margin-top: 4mm;
    padding-left: 6mm;
    border-left: 1.5mm solid var(--navy);
  }

  .tl-item {
    position: relative;
    padding: 3.5mm 7mm 3.5mm 8mm;
    background: var(--paper);
    border: 0.6mm solid #DFC3A3;
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }

  .tl-item::before {
    content: "";
    position: absolute;
    left: -9.6mm;
    top: 50%;
    transform: translateY(-50%);
    width: 5.5mm;
    height: 5.5mm;
    background: var(--ochre);
    border: 1.2mm solid var(--ochre-soft);
  }

  .tl-item h4 {
    font-family: var(--font-head);
    font-size: 20pt;
    font-weight: 700;
    color: var(--navy);
    margin-bottom: 1.8mm;
  }

  .tl-item p {
    font-size: 20pt;
    line-height: 1.38;
  }

  /* ==================== FOOTER ==================== */
  .panel-footer {
    margin-top: auto;
    padding-top: 4mm;
    border-top: 0.8mm solid var(--navy);
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-family: var(--font-head);
    font-size: 14.5pt;
    font-weight: 700;
    color: var(--muted);
    letter-spacing: 0.03em;
    flex-shrink: 0;
  }
`;

// ==================== MẶT TRÁI (500 x 1200 mm) ====================
const LEFT_PANEL_HTML = `
<section class="panel panel-left">
  <header class="wing-header">
    <div class="wing-kicker">Thực hiện &amp; Nguyên lý</div>
    <h2 class="wing-heading">Quá Trình Thực Hiện<br/>&amp; Cơ Sở Kỹ Thuật</h2>
  </header>

  <!-- 1. QUÁ TRÌNH THỰC HIỆN -->
  <div class="block">
    <h3 class="sec-title">1. Quá trình chế tạo sản phẩm</h3>
    <div class="step-list">
      <div class="step-row">
        <div class="step-idx">01</div>
        <div>
          <h4>Đặc tả hành vi giám sát</h4>
          <p>Phân loại các dấu hiệu bất thường chính khi thi trên máy: quay/cúi đầu quá mức, rời khung hình, có người thứ hai, xuất hiện điện thoại/tài liệu, chuyển cửa sổ và đăng nhập trùng.</p>
        </div>
      </div>

      <div class="step-row">
        <div class="step-idx">02</div>
        <div>
          <h4>Xây dựng lõi Edge AI tại trình duyệt</h4>
          <p>Tích hợp <b>MediaPipe Face Mesh</b> (478 điểm mốc, 640×480) và <b>EfficientDet-Lite0</b>; cài đặt bộ lọc kính phản quang, khóa thí sinh trung tâm và cờ trạng thái chống đếm lặp.</p>
        </div>
      </div>

      <div class="step-row">
        <div class="step-idx">03</div>
        <div>
          <h4>Máy chủ thời gian thực &amp; Dữ liệu</h4>
          <p>Xây dựng kênh WebSocket đẩy cảnh báo trước khi ghi cơ sở dữ liệu; phân tách dữ liệu theo mã phòng trên MongoDB, lưu ảnh bằng chứng .jpg cục bộ và duy trì tín hiệu nhịp tim định kỳ để phát hiện mất kết nối.</p>
        </div>
      </div>

      <div class="step-row">
        <div class="step-idx">04</div>
        <div>
          <h4>Quản lý đề thi &amp; Đóng gói triển khai</h4>
          <p>Hỗ trợ nạp đề đa định dạng, xáo đề riêng theo số báo danh, ẩn nội dung đề khỏi màn hình quản trị, chấm điểm trên máy chủ và đóng gói Docker cho mạng LAN.</p>
        </div>
      </div>
    </div>
  </div>

  <!-- 2. SƠ ĐỒ KIẾN TRÚC KỸ THUẬT -->
  <div class="block">
    <h3 class="sec-title">2. Kiến trúc xử lý biên (Edge AI)</h3>
    <svg viewBox="0 0 436 278" width="100%" style="display:block; height:auto;" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <marker id="arrowNavy" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#0D3B66" />
        </marker>
        <marker id="arrowOchre" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#C26A1B" />
        </marker>
      </defs>

      <!-- Block 1: Client Edge -->
      <rect x="4" y="4" width="428" height="78" fill="#F1F5F9" stroke="#0D3B66" stroke-width="1.8"/>
      <rect x="4" y="4" width="428" height="22" fill="#0D3B66"/>
      <text x="218" y="19" text-anchor="middle" font-family="Arial, Segoe UI, sans-serif" font-size="10" font-weight="700" fill="#FFFFFF">TẦNG 1: TRÌNH DUYỆT THÍ SINH (XỬ LÝ EDGE AI CỤC BỘ)</text>
      <rect x="14" y="33" width="196" height="41" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.1"/>
      <text x="112" y="48" text-anchor="middle" font-size="9.2" font-weight="700" fill="#0D3B66">Webcam 640×480 (Không lưu video)</text>
      <text x="112" y="63" text-anchor="middle" font-size="8.6" fill="#334155">Face Mesh (478 mốc) + EfficientDet-Lite0</text>
      <rect x="224" y="33" width="198" height="41" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.1"/>
      <text x="323" y="48" text-anchor="middle" font-size="9.2" font-weight="700" fill="#0D3B66">Xử lý nhiễu &amp; Khóa môi trường</text>
      <text x="323" y="63" text-anchor="middle" font-size="8.6" fill="#334155">Lọc kính kép • Cờ trạng thái • Toàn màn hình</text>

      <!-- Arrows 1 -> 2 -->
      <line x1="115" y1="82" x2="115" y2="110" stroke="#0D3B66" stroke-width="2" marker-end="url(#arrowNavy)"/>
      <rect x="26" y="87" width="178" height="16" fill="#FFFFFF" stroke="#0D3B66" stroke-width="0.9"/>
      <text x="115" y="98" text-anchor="middle" font-size="8.4" font-weight="700" fill="#0D3B66">Dữ liệu sự kiện JSON (~0,6 KB)</text>

      <line x1="322" y1="82" x2="322" y2="110" stroke="#C26A1B" stroke-width="2" marker-end="url(#arrowOchre)"/>
      <rect x="226" y="87" width="192" height="16" fill="#FAF8F4" stroke="#C26A1B" stroke-width="0.9"/>
      <text x="322" y="98" text-anchor="middle" font-size="8.4" font-weight="700" fill="#8C470D">Ảnh bằng chứng khi vi phạm (30–40 KB)</text>

      <!-- Block 2: Server -->
      <rect x="4" y="114" width="428" height="78" fill="#FAF8F4" stroke="#0D3B66" stroke-width="1.8"/>
      <rect x="4" y="114" width="428" height="22" fill="#0D3B66"/>
      <text x="218" y="129" text-anchor="middle" font-family="Arial, Segoe UI, sans-serif" font-size="10" font-weight="700" fill="#FFFFFF">TẦNG 2: MÁY CHỦ MẠNG LAN (DOCKER + WEBSOCKET)</text>

      <rect x="14" y="143" width="132" height="41" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.1"/>
      <text x="80" y="158" text-anchor="middle" font-size="9.2" font-weight="700" fill="#0D3B66">Xử lý thời gian thực</text>
      <text x="80" y="173" text-anchor="middle" font-size="8.3" fill="#334155">Đẩy cảnh báo • Chấm bài</text>

      <rect x="155" y="143" width="134" height="41" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.1"/>
      <text x="222" y="158" text-anchor="middle" font-size="9.2" font-weight="700" fill="#0D3B66">CSDL MongoDB</text>
      <text x="222" y="173" text-anchor="middle" font-size="8.3" fill="#334155">Tách phòng • Đề • Nhật ký</text>

      <rect x="298" y="143" width="124" height="41" fill="#F7EFE4" stroke="#C26A1B" stroke-width="1.1"/>
      <text x="360" y="158" text-anchor="middle" font-size="9.2" font-weight="700" fill="#8C470D">Ổ đĩa ảnh LAN</text>
      <text x="360" y="173" text-anchor="middle" font-size="8.3" fill="#5A3412">Lưu tệp .jpg riêng biệt</text>

      <!-- Arrow 2 -> 3 -->
      <line x1="218" y1="192" x2="218" y2="218" stroke="#0D3B66" stroke-width="2" marker-end="url(#arrowNavy)"/>
      <rect x="110" y="196" width="216" height="16" fill="#FFFFFF" stroke="#0D3B66" stroke-width="0.9"/>
      <text x="218" y="207" text-anchor="middle" font-size="8.5" font-weight="700" fill="#0D3B66">Đồng bộ cảnh báo tức thì (&lt; 1 giây)</text>

      <!-- Block 3: Proctor -->
      <rect x="4" y="222" width="428" height="52" fill="#F1F5F9" stroke="#C26A1B" stroke-width="1.8"/>
      <rect x="4" y="222" width="428" height="20" fill="#C26A1B"/>
      <text x="218" y="235.5" text-anchor="middle" font-family="Arial, Segoe UI, sans-serif" font-size="9.8" font-weight="700" fill="#FFFFFF">TẦNG 3: MÀN HÌNH GIÁM THỊ &amp; HỘI ĐỒNG COI THI</text>
      <text x="218" y="261" text-anchor="middle" font-size="9.4" font-weight="700" fill="#1C252C">Nhật ký &amp; Ảnh .jpg   |   Khóa / Mở khóa màn hình   |   Xuất Excel &amp; Phiếu PDF</text>
    </svg>
    <div class="caption"><b>Hình 1:</b> Kiến trúc xử lý biên (Edge AI) và luồng truyền dữ liệu tối ưu băng thông <i>(Đồ họa do học sinh tự thiết kế và thực hiện)</i>.</div>
  </div>

  <!-- 3. CƠ SỞ THUẬT TOÁN & MINH HỌA HÌNH HỌC -->
  <div class="block grow">
    <h3 class="sec-title">3. Thuật toán cốt lõi &amp; Khử nhiễu</h3>

    <p style="margin-bottom: 2mm; font-size: 20.5pt;"><b>a) Ước lượng góc quay đầu (Head Pose):</b> Dựa trên tỷ lệ khoảng cách ngang giữa đầu mũi <i>(x<sub>n</sub>, y<sub>n</sub>)</i> và hai mắt <i>(x<sub>t</sub>, x<sub>p</sub>)</i>:</p>
    <div class="math-box">
      <i>headX</i> =
      <span class="frac">
        <span class="num">|<i>x<sub>n</sub></i> − <i>x<sub>t</sub></i>| − |<i>x<sub>n</sub></i> − <i>x<sub>p</sub></i>|</span>
        <span class="den">max(|<i>x<sub>p</sub></i> − <i>x<sub>t</sub></i>| ; 0,08)</span>
      </span>
      &nbsp;&nbsp;;&nbsp;&nbsp;
      <i>headY</i> = <i>y<sub>n</sub></i>
    </div>
    <p style="font-size: 18.8pt; margin-bottom: 4.5mm;">Cảnh báo khi |<i>headX</i>| &gt; 0,38 hoặc <i>headY</i> ∉ [0,22 ; 0,88] duy trì ≥ 3 khung hình và ≥ 0,25 giây.</p>

    <!-- Geometric Schematic SVG: Head Pose Landmarks + Dual Glass Filter -->
    <svg viewBox="0 0 436 154" width="100%" style="display:block; height:auto; margin: 2mm 0;" xmlns="http://www.w3.org/2000/svg">
      <!-- Left Box: Geometric Head Pose -->
      <rect x="2" y="2" width="210" height="150" fill="#FAF8F4" stroke="#CBD5E1" stroke-width="1.2"/>
      <text x="107" y="18" text-anchor="middle" font-family="Arial, Segoe UI, sans-serif" font-size="9.2" font-weight="700" fill="#0D3B66">A. HÌNH HỌC TƯ THẾ ĐẦU</text>
      <ellipse cx="107" cy="78" rx="46" ry="52" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.2" stroke-dasharray="4 3"/>
      <line x1="42" y1="68" x2="172" y2="68" stroke="#CBD5E1" stroke-width="1"/>
      <line x1="107" y1="24" x2="107" y2="132" stroke="#CBD5E1" stroke-width="1"/>
      <line x1="76" y1="68" x2="138" y2="68" stroke="#0D3B66" stroke-width="1.8"/>
      <line x1="76" y1="68" x2="122" y2="86" stroke="#C26A1B" stroke-width="1.8" stroke-dasharray="3 2"/>
      <line x1="138" y1="68" x2="122" y2="86" stroke="#C26A1B" stroke-width="1.8"/>
      <circle cx="76" cy="68" r="4.5" fill="#0D3B66"/>
      <circle cx="138" cy="68" r="4.5" fill="#0D3B66"/>
      <circle cx="122" cy="86" r="5" fill="#C26A1B"/>
      <text x="64" y="61" font-size="9" font-weight="700" fill="#0D3B66">T(x_t)</text>
      <text x="139" y="61" font-size="9" font-weight="700" fill="#0D3B66">P(x_p)</text>
      <text x="129" y="96" font-size="9" font-weight="700" fill="#C26A1B">N(x_n, y_n)</text>
      <text x="107" y="144" text-anchor="middle" font-size="8.2" fill="#4E5D6C">Mũi lệch trục → |headX| tăng vượt 0,38</text>

      <!-- Right Box: Dual Glass Reflection Filter -->
      <rect x="224" y="2" width="210" height="150" fill="#FAF8F4" stroke="#CBD5E1" stroke-width="1.2"/>
      <text x="329" y="18" text-anchor="middle" font-family="Arial, Segoe UI, sans-serif" font-size="9.2" font-weight="700" fill="#0D3B66">B. LỌC PHẢN XẠ KÍNH MẮT KÉP</text>
      <rect x="250" y="31" width="114" height="86" fill="#FFFFFF" stroke="#0D3B66" stroke-width="2"/>
      <text x="307" y="43" text-anchor="middle" font-size="8.1" font-weight="700" fill="#0D3B66">Khung chính (Center-Lock)</text>
      <circle cx="307" cy="76" r="3.8" fill="#0D3B66"/>
      <text x="289" y="92" font-size="7.8" font-weight="700" fill="#0D3B66">C_chính</text>
      <rect x="280" y="54" width="58" height="44" fill="rgba(194,106,27,0.14)" stroke="#C26A1B" stroke-width="1.6" stroke-dasharray="4 2"/>
      <circle cx="311" cy="75" r="3.2" fill="#C26A1B"/>
      <line x1="338" y1="68" x2="370" y2="68" stroke="#C26A1B" stroke-width="1.2"/>
      <text x="373" y="65" font-size="7.8" font-weight="700" fill="#8C470D">Nhiễu kính</text>
      <text x="373" y="76" font-size="7.5" font-weight="700" fill="#8C470D">(Bị loại)</text>
      <text x="329" y="132" text-anchor="middle" font-size="8.2" font-weight="700" fill="#8C470D">Loại khi Area &gt; 0,04 và Dist &lt; 0,06</text>
      <text x="329" y="144" text-anchor="middle" font-size="8.2" fill="#4E5D6C">Kết hợp Cờ trạng thái xóa đếm lặp 30fps</text>
    </svg>

    <ul class="clean" style="margin-top: 4mm; gap: 3.5mm;">
      <li style="font-size: 19pt;"><b>Cờ trạng thái (State Flag):</b> Chuyển <i>Bình thường → Vi phạm (ghi 1 lần) → Bình thường</i>, chống lặp cùng loại 0,8 giây.</li>
      <li style="font-size: 19pt;"><b>Quét vật dụng (EfficientDet-Lite0):</b> Chu kỳ 0,8 giây, ngưỡng tin cậy 0,5, phát hiện điện thoại/tài liệu dưới 2 giây.</li>
    </ul>

    <div class="caption"><b>Hình 2:</b> Minh họa hình học ước lượng tư thế đầu và bộ lọc phản xạ kính mắt <i>(Đồ họa do học sinh tự thiết kế và thực hiện)</i>.</div>
  </div>

  <footer class="panel-footer">
    <span>FOCUSGUARD • CÔNG NGHỆ THÔNG TIN</span>
    <span>MẶT TRÁI (1/3)</span>
  </footer>
</section>
`;

// ==================== MẶT GIỮA (1000 x 1200 mm) ====================
const CENTER_PANEL_HTML = `
<section class="panel panel-center">
  <!-- ARCHITECTURAL MAIN TITLE HEADER (STRICT COMPLIANCE: NO SCHOOL/STUDENT/LOGO/QR) -->
  <header class="center-header">
    <div class="center-meta">
      <span>Bảng thuyết minh kết quả thực hiện dự án Khoa học Kỹ thuật</span>
      <span class="field-txt">Lĩnh vực dự thi: Công nghệ thông tin</span>
    </div>
    <h1 class="center-title">FOCUSGUARD – HỆ THỐNG HỖ TRỢ GIÁM SÁT THI TRỰC TUYẾN<br/>ỨNG DỤNG TRÍ TUỆ NHÂN TẠO BIÊN (EDGE AI) VÀ THỊ GIÁC MÁY TÍNH</h1>
  </header>

  <!-- 4 KEY METRICS STRIP -->
  <div class="stat-strip">
    <div class="stat-cell">
      <div class="stat-val">94,1%</div>
      <div class="stat-lbl">Độ chính xác (Precision)</div>
    </div>
    <div class="stat-cell">
      <div class="stat-val">96,0%</div>
      <div class="stat-lbl">Độ nhạy (Recall)</div>
    </div>
    <div class="stat-cell">
      <div class="stat-val accent">95,0%</div>
      <div class="stat-lbl">Điểm F1 (200 lượt đo)</div>
    </div>
    <div class="stat-cell">
      <div class="stat-val">&lt; 1 giây</div>
      <div class="stat-lbl">Độ trễ LAN (24–26 FPS)</div>
    </div>
  </div>

  <!-- HÀNG 1: MỤC TIÊU | PHƯƠNG PHÁP | ĐIỂM MỚI -->
  <div class="grid-3">
    <!-- I. Vấn đề & Mục tiêu -->
    <div class="block">
      <h3 class="sec-title">I. Vấn đề &amp; Mục tiêu</h3>
      <div class="subhead">Vấn đề thực tiễn</div>
      <ul class="clean" style="gap: 3.5mm; margin-bottom: 5mm;">
        <li><b>Quá tải thị giác:</b> Giám sát thủ công nhiều khung webcam nhỏ dễ mệt mỏi và bỏ sót vi phạm.</li>
        <li><b>Nghẽn mạng &amp; riêng tư:</b> Truyền video thô liên tục làm nặng mạng LAN và tăng rủi ro lộ hình ảnh học sinh.</li>
        <li><b>Báo động giả:</b> Phản xạ gọng kính dễ tách 1 người thành 2 mặt; ghi nhận theo 30fps gây nhiễu nhật ký.</li>
      </ul>
      <div class="subhead">Mục tiêu nghiên cứu</div>
      <ul class="clean navy-sq" style="gap: 3.5mm;">
        <li>Suy luận <b>Edge AI ngay tại trình duyệt</b> (&lt; 0,1s/khung hình), không truyền hay lưu video thô.</li>
        <li>Xây dựng bộ lọc kính phản quang, khóa trung tâm và cờ trạng thái chống báo nhầm.</li>
        <li>Kiểm chứng thực nghiệm hiệu năng, độ chính xác và đánh giá khách quan vai trò <i>hỗ trợ giám thị</i>.</li>
      </ul>
    </div>

    <!-- II. Phương pháp nghiên cứu -->
    <div class="block">
      <h3 class="sec-title">II. Phương pháp nghiên cứu</h3>
      <ul class="clean navy-sq" style="gap: 4.5mm;">
        <li><b>Nghiên cứu lý thuyết:</b> Khảo sát MediaPipe Face Mesh (478 điểm mốc), EfficientDet-Lite0, ước lượng tư thế đầu, chỉ số mắt/miệng (EAR/MAR) và truyền thông WebSocket.</li>
        <li><b>Thực nghiệm Đợt 1 (Kỹ thuật):</b> Kiểm thử 10 kịch bản giả lập (mỗi kịch bản 5 lượt) để hiệu chỉnh ngưỡng và đánh giá bộ lọc kính mắt.</li>
        <li><b>Thực nghiệm Đợt 2 (Mở rộng):</b> Thử nghiệm với 10 học sinh gồm 100 lượt hành vi vi phạm và 100 giai đoạn làm bài bình thường (có phiếu đồng ý đạo đức nghiên cứu).</li>
        <li><b>Phương pháp đánh giá:</b> Đo FPS, CPU/RAM, kích thước gói tin, độ trễ mạng LAN (10 máy đồng thời) và tính <i>Precision, Recall, F1</i> từ Ma trận nhầm lẫn.</li>
      </ul>
    </div>

    <!-- III. Điểm mới của dự án -->
    <div class="block warm">
      <h3 class="sec-title ochre">III. Điểm mới của đề tài</h3>
      <ul class="clean" style="gap: 5.5mm;">
        <li><b>Kiến trúc Edge AI bảo vệ riêng tư:</b> Toàn bộ xử lý thị giác chạy trên máy trạm thí sinh; chỉ truyền dữ liệu sự kiện (~0,6 KB) và ảnh bằng chứng (30–40 KB) khi phát hiện vi phạm.</li>
        <li><b>Triệt tiêu lỗi phản xạ gọng kính:</b> Bộ lọc hình học kết hợp khóa trung tâm hạ tỷ lệ báo nhầm nhiều người khi đeo kính từ <b>5/5 xuống 0/5 lượt</b>.</li>
        <li><b>Chống đếm lặp &amp; lộ đề:</b> Cờ trạng thái loại bỏ lỗi đếm lặp 30fps; đề thi được xáo theo số báo danh và ẩn nội dung trên màn hình quản trị.</li>
        <li><b>Triển khai gọn nhẹ:</b> Đóng gói Docker tách phòng thi độc lập, tận dụng trực tiếp phòng máy Tin học sẵn có.</li>
      </ul>
    </div>
  </div>

  <!-- HÀNG 2: IV. KẾT QUẢ THỰC NGHIỆM & V. PHÂN TÍCH ĐỢT 2 -->
  <div class="grid-results">
    <!-- Bảng 1 -->
    <div class="block">
      <h3 class="sec-title">IV. Kết quả Đợt 1 &amp; Hiệu năng hệ thống</h3>
      <table class="acad-table">
        <thead>
          <tr>
            <th style="width: 31%;">Hạng mục đánh giá</th>
            <th style="width: 28%;">Kết quả đo</th>
            <th>Điều kiện &amp; Ghi nhận</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><b>Đợt 1 (10 kịch bản)</b></td>
            <td><span class="num-highlight">9/10 đạt 5/5</span><br/>Thu nhỏ: 4/5</td>
            <td>Ngồi làm bài bình thường 5 phút: <b>0 báo sai</b>.</td>
          </tr>
          <tr>
            <td><b>Lọc kính phản quang</b></td>
            <td><span class="num-ochre">5/5 → 0/5</span><br/>(báo nhầm)</td>
            <td>Khắc phục hoàn toàn lỗi tách 2 mặt khi đeo kính.</td>
          </tr>
          <tr>
            <td><b>Tốc độ suy luận AI</b></td>
            <td><span class="num-highlight">24 – 26 FPS</span><br/>55 – 80 ms/khung</td>
            <td>Máy Core i5-8250U, RAM 8 GB, webcam 720p (640×480).</td>
          </tr>
          <tr>
            <td><b>Thử tải 10 máy / 15p</b></td>
            <td>Client: <b>20–28% CPU</b><br/>Server: <b>~35% CPU</b></td>
            <td>RAM trình duyệt ~420 MB; <b>0% mất gói tin</b> trên LAN.</td>
          </tr>
          <tr>
            <td><b>Lưu lượng gói tin</b></td>
            <td>JSON: <b>~0,6 KB</b><br/>Ảnh: <b>30–40 KB</b></td>
            <td>Tách bạch gói sự kiện nhẹ và ảnh bằng chứng .jpg.</td>
          </tr>
        </tbody>
      </table>
      <div class="caption"><b>Bảng 1:</b> Tổng hợp kết quả kiểm thử kỹ thuật Đợt 1 và thông số hiệu năng hệ thống <i>(Số liệu do học sinh tự đo và tổng hợp)</i>.</div>
    </div>

    <!-- Biểu đồ 1 -->
    <div class="block">
      <h3 class="sec-title">V. Phân tích Đợt 2 (10 HS) &amp; Độ trễ LAN</h3>
      <div style="flex: 1; display: flex; align-items: center;">
        <svg viewBox="0 0 510 264" width="100%" style="display:block; height:auto;" xmlns="http://www.w3.org/2000/svg">
          <!-- TOP LEFT: Confusion Matrix -->
          <text x="118" y="13" text-anchor="middle" font-family="Arial, Segoe UI, sans-serif" font-size="9.6" font-weight="700" fill="#0D3B66">A. MA TRẬN NHẦM LẪN (N = 200)</text>
          <rect x="6" y="21" width="68" height="22" fill="#0D3B66"/>
          <text x="40" y="35" text-anchor="middle" font-size="7.6" font-weight="700" fill="#FFFFFF">Thực / Dự báo</text>
          <rect x="74" y="21" width="78" height="22" fill="#0D3B66"/>
          <text x="113" y="35" text-anchor="middle" font-size="7.8" font-weight="700" fill="#FFFFFF">Báo vi phạm</text>
          <rect x="152" y="21" width="78" height="22" fill="#0D3B66"/>
          <text x="191" y="35" text-anchor="middle" font-size="7.8" font-weight="700" fill="#FFFFFF">Bình thường</text>

          <rect x="6" y="43" width="68" height="36" fill="#F1F5F9" stroke="#CBD5E1"/>
          <text x="40" y="59" text-anchor="middle" font-size="8" font-weight="700" fill="#1C252C">Vi phạm</text>
          <text x="40" y="71" text-anchor="middle" font-size="7.4" fill="#4E5D6C">(100 lượt)</text>
          <rect x="74" y="43" width="78" height="36" fill="#E6F0FA" stroke="#0D3B66" stroke-width="1.2"/>
          <text x="113" y="61" text-anchor="middle" font-family="Arial, Segoe UI, sans-serif" font-size="14" font-weight="700" fill="#0D3B66">96</text>
          <text x="113" y="73" text-anchor="middle" font-size="7.4" font-weight="700" fill="#0D3B66">TP (Đúng)</text>
          <rect x="152" y="43" width="78" height="36" fill="#FDF3E7" stroke="#C26A1B" stroke-width="1"/>
          <text x="191" y="61" text-anchor="middle" font-family="Arial, Segoe UI, sans-serif" font-size="14" font-weight="700" fill="#C26A1B">4</text>
          <text x="191" y="73" text-anchor="middle" font-size="7.4" font-weight="700" fill="#8C470D">FN (Bỏ sót)</text>

          <rect x="6" y="79" width="68" height="36" fill="#F1F5F9" stroke="#CBD5E1"/>
          <text x="40" y="95" text-anchor="middle" font-size="8" font-weight="700" fill="#1C252C">Bình thường</text>
          <text x="40" y="107" text-anchor="middle" font-size="7.4" fill="#4E5D6C">(100 lượt)</text>
          <rect x="74" y="79" width="78" height="36" fill="#FDF3E7" stroke="#C26A1B" stroke-width="1"/>
          <text x="113" y="97" text-anchor="middle" font-family="Arial, Segoe UI, sans-serif" font-size="14" font-weight="700" fill="#C26A1B">6</text>
          <text x="113" y="109" text-anchor="middle" font-size="7.4" font-weight="700" fill="#8C470D">FP (Báo nhầm)</text>
          <rect x="152" y="79" width="78" height="36" fill="#E6F0FA" stroke="#0D3B66" stroke-width="1.2"/>
          <text x="191" y="97" text-anchor="middle" font-family="Arial, Segoe UI, sans-serif" font-size="14" font-weight="700" fill="#0D3B66">94</text>
          <text x="191" y="109" text-anchor="middle" font-size="7.4" font-weight="700" fill="#0D3B66">TN (Ổn định)</text>

          <text x="6" y="129" font-size="7.8" fill="#4E5D6C">• 4 FN: ngược sáng cửa sổ  • 6 FP: cúi ghi chép lâu</text>

          <!-- TOP RIGHT: Column Chart -->
          <text x="382" y="13" text-anchor="middle" font-family="Arial, Segoe UI, sans-serif" font-size="9.6" font-weight="700" fill="#0D3B66">B. CHỈ SỐ ĐỘ CHÍNH XÁC (%)</text>
          <line x1="278" y1="28" x2="494" y2="28" stroke="#E2E8F0" stroke-width="0.9"/>
          <line x1="278" y1="49.5" x2="494" y2="49.5" stroke="#E2E8F0" stroke-width="0.9"/>
          <line x1="278" y1="71" x2="494" y2="71" stroke="#E2E8F0" stroke-width="0.9"/>
          <line x1="278" y1="92.5" x2="494" y2="92.5" stroke="#E2E8F0" stroke-width="0.9"/>
          <line x1="278" y1="24" x2="278" y2="114" stroke="#334155" stroke-width="1.2"/>
          <line x1="278" y1="114" x2="496" y2="114" stroke="#334155" stroke-width="1.2"/>

          <text x="273" y="31" text-anchor="end" font-size="7.5" fill="#4E5D6C">100%</text>
          <text x="273" y="52.5" text-anchor="end" font-size="7.5" fill="#4E5D6C">75%</text>
          <text x="273" y="74" text-anchor="end" font-size="7.5" fill="#4E5D6C">50%</text>
          <text x="273" y="95.5" text-anchor="end" font-size="7.5" fill="#4E5D6C">25%</text>
          <text x="273" y="116" text-anchor="end" font-size="7.5" fill="#4E5D6C">0%</text>

          <rect x="298" y="33.1" width="42" height="80.9" fill="#0D3B66"/>
          <text x="319" y="29" text-anchor="middle" font-size="8.6" font-weight="700" fill="#0D3B66">94,1%</text>
          <text x="319" y="126" text-anchor="middle" font-size="8.2" font-weight="700" fill="#1C252C">Precision</text>

          <rect x="366" y="31.4" width="42" height="82.6" fill="#2A6F97"/>
          <text x="387" y="27" text-anchor="middle" font-size="8.6" font-weight="700" fill="#2A6F97">96,0%</text>
          <text x="387" y="126" text-anchor="middle" font-size="8.2" font-weight="700" fill="#1C252C">Recall</text>

          <rect x="434" y="32.3" width="42" height="81.7" fill="#C26A1B"/>
          <text x="455" y="28" text-anchor="middle" font-size="8.6" font-weight="700" fill="#C26A1B">95,0%</text>
          <text x="455" y="126" text-anchor="middle" font-size="8.2" font-weight="700" fill="#1C252C">Điểm F1</text>

          <line x1="6" y1="142" x2="504" y2="142" stroke="#CBD5E1" stroke-width="1"/>

          <!-- BOTTOM: Horizontal Bar Chart for LAN Alert Latency -->
          <text x="255" y="158" text-anchor="middle" font-family="Arial, Segoe UI, sans-serif" font-size="9.6" font-weight="700" fill="#0D3B66">C. ĐỘ TRỄ CẢNH BÁO TRÊN MẠNG LAN (THỬ TẢI 10 MÁY TRẠM)</text>

          <line x1="175" y1="167" x2="175" y2="248" stroke="#334155" stroke-width="1.2"/>
          <line x1="247.5" y1="167" x2="247.5" y2="248" stroke="#E2E8F0" stroke-width="0.9"/>
          <line x1="320" y1="167" x2="320" y2="248" stroke="#C26A1B" stroke-width="1.1" stroke-dasharray="4 3"/>
          <line x1="392.5" y1="167" x2="392.5" y2="248" stroke="#E2E8F0" stroke-width="0.9"/>
          <line x1="465" y1="167" x2="465" y2="248" stroke="#E2E8F0" stroke-width="0.9"/>
          <line x1="175" y1="248" x2="475" y2="248" stroke="#334155" stroke-width="1.2"/>

          <text x="175" y="259" text-anchor="middle" font-size="7.8" fill="#4E5D6C">0,0s</text>
          <text x="247.5" y="259" text-anchor="middle" font-size="7.8" fill="#4E5D6C">0,5s</text>
          <text x="320" y="259" text-anchor="middle" font-size="7.8" font-weight="700" fill="#C26A1B">1,0s (Mốc mục tiêu)</text>
          <text x="392.5" y="259" text-anchor="middle" font-size="7.8" fill="#4E5D6C">1,5s</text>
          <text x="465" y="259" text-anchor="middle" font-size="7.8" fill="#4E5D6C">2,0s</text>

          <text x="168" y="181" text-anchor="end" font-size="8.6" font-weight="700" fill="#1C252C">Đổi tab / Thoát toàn màn hình</text>
          <rect x="175" y="170" width="43.5" height="14" fill="#0D3B66"/>
          <text x="224" y="180.5" font-size="8.4" font-weight="700" fill="#0D3B66">&lt; 0,3s (phát ngay)</text>

          <text x="168" y="201" text-anchor="end" font-size="8.6" font-weight="700" fill="#1C252C">Nhiều người trong khung</text>
          <rect x="175" y="190" width="72.5" height="14" fill="#1D5B8C"/>
          <text x="253" y="200.5" font-size="8.4" font-weight="700" fill="#1D5B8C">&lt; 0,5s (giữ 0,15s)</text>

          <text x="168" y="221" text-anchor="end" font-size="8.6" font-weight="700" fill="#1C252C">Rời khung / Mất tập trung</text>
          <rect x="175" y="210" width="116" height="14" fill="#2A6F97"/>
          <text x="296" y="220.5" font-size="8.4" font-weight="700" fill="#2A6F97">&lt; 0,8s (giữ 0,25s)</text>

          <text x="168" y="241" text-anchor="end" font-size="8.6" font-weight="700" fill="#1C252C">Điện thoại / Tài liệu (quét 0,8s)</text>
          <rect x="175" y="230" width="278" height="14" fill="#C26A1B"/>
          <text x="458" y="240.5" font-size="8.4" font-weight="700" fill="#8C470D">&lt; 2,0s</text>
        </svg>
      </div>
      <div class="caption"><b>Biểu đồ 1:</b> Kết quả đánh giá Đợt 2 (10 học sinh) và độ trễ cảnh báo theo nhóm hành vi trên mạng LAN <i>(Đồ thị được tạo và do học sinh tự thực hiện)</i>.</div>
    </div>
  </div>

  <!-- HÀNG 3: MÔ HÌNH TRIỂN KHAI & QUY TRÌNH XỬ LÝ -->
  <div class="grid-2">
    <div class="block">
      <h3 class="sec-title">VI. Mô hình triển khai tại phòng máy</h3>
      <svg viewBox="0 0 480 270" width="100%" style="display:block; height:auto;" xmlns="http://www.w3.org/2000/svg">
        <!-- Cloud DB -->
        <path d="M372 64 a14 14 0 0 1 2 -27 a22 22 0 0 1 40 -10 a18 18 0 0 1 32 12 a14 14 0 0 1 -2 25 z" fill="#E6F0FA" stroke="#0D3B66" stroke-width="1.8" stroke-linejoin="round"/>
        <text x="410" y="43" text-anchor="middle" font-size="10" font-weight="700" fill="#0D3B66">MongoDB</text>
        <text x="410" y="55" text-anchor="middle" font-size="8" fill="#334155">Atlas (Internet)</text>
        <!-- Server -->
        <rect x="190" y="14" width="110" height="56" fill="#0D3B66"/>
        <rect x="198" y="22" width="94" height="10" fill="#2A6F97"/>
        <rect x="198" y="36" width="94" height="10" fill="#2A6F97"/>
        <text x="245" y="60" text-anchor="middle" font-size="9" font-weight="700" fill="#FFFFFF">MÁY CHỦ DOCKER</text>
        <line x1="300" y1="46" x2="359" y2="46" stroke="#0D3B66" stroke-width="1.5" stroke-dasharray="5 3"/>
        <!-- Proctor PC -->
        <rect x="20" y="14" width="84" height="50" fill="#FFFFFF" stroke="#C26A1B" stroke-width="2"/>
        <rect x="26" y="20" width="72" height="34" fill="#F7EFE4"/>
        <text x="62" y="40" text-anchor="middle" font-size="8" font-weight="700" fill="#8C470D">Dashboard</text>
        <rect x="50" y="64" width="24" height="6" fill="#C26A1B"/>
        <text x="62" y="84" text-anchor="middle" font-size="9" font-weight="700" fill="#8C470D">MÁY GIÁM THỊ</text>
        <line x1="104" y1="42" x2="190" y2="42" stroke="#C26A1B" stroke-width="1.5"/>
        <!-- Switch -->
        <rect x="120" y="112" width="240" height="22" fill="#F1F5F9" stroke="#0D3B66" stroke-width="1.5"/>
        <circle cx="140" cy="123" r="3" fill="#0D3B66"/><circle cx="160" cy="123" r="3" fill="#0D3B66"/><circle cx="180" cy="123" r="3" fill="#0D3B66"/><circle cx="200" cy="123" r="3" fill="#0D3B66"/>
        <text x="290" y="126" text-anchor="middle" font-size="9" font-weight="700" fill="#0D3B66">SWITCH MẠNG LAN</text>
        <line x1="245" y1="70" x2="245" y2="112" stroke="#0D3B66" stroke-width="1.5"/>
        <line x1="62" y1="90" x2="62" y2="123" stroke="#C26A1B" stroke-width="1.5"/>
        <line x1="62" y1="123" x2="120" y2="123" stroke="#C26A1B" stroke-width="1.5"/>
        <!-- Student PCs -->
        <line x1="60" y1="134" x2="60" y2="160" stroke="#0D3B66"/><line x1="130" y1="134" x2="130" y2="160" stroke="#0D3B66"/><line x1="200" y1="134" x2="200" y2="160" stroke="#0D3B66"/><line x1="270" y1="134" x2="270" y2="160" stroke="#0D3B66"/><line x1="340" y1="134" x2="340" y2="160" stroke="#0D3B66"/><line x1="410" y1="134" x2="410" y2="160" stroke="#0D3B66"/>
        <line x1="60" y1="134" x2="120" y2="134" stroke="#0D3B66"/><line x1="360" y1="134" x2="410" y2="134" stroke="#0D3B66"/>
        <g font-size="8" font-weight="700" fill="#0D3B66" text-anchor="middle">
          <rect x="36" y="160" width="48" height="32" fill="#FFFFFF" stroke="#0D3B66" stroke-width="1.5"/><circle cx="60" cy="165" r="2" fill="#C26A1B"/><text x="60" y="182">TS 01</text>
          <rect x="106" y="160" width="48" height="32" fill="#FFFFFF" stroke="#0D3B66" stroke-width="1.5"/><circle cx="130" cy="165" r="2" fill="#C26A1B"/><text x="130" y="182">TS 02</text>
          <rect x="176" y="160" width="48" height="32" fill="#FFFFFF" stroke="#0D3B66" stroke-width="1.5"/><circle cx="200" cy="165" r="2" fill="#C26A1B"/><text x="200" y="182">TS 03</text>
          <rect x="246" y="160" width="48" height="32" fill="#FFFFFF" stroke="#0D3B66" stroke-width="1.5"/><circle cx="270" cy="165" r="2" fill="#C26A1B"/><text x="270" y="182">TS 04</text>
          <rect x="316" y="160" width="48" height="32" fill="#FFFFFF" stroke="#0D3B66" stroke-width="1.5"/><circle cx="340" cy="165" r="2" fill="#C26A1B"/><text x="340" y="182">…</text>
          <rect x="386" y="160" width="48" height="32" fill="#FFFFFF" stroke="#0D3B66" stroke-width="1.5"/><circle cx="410" cy="165" r="2" fill="#C26A1B"/><text x="410" y="182">TS 10</text>
        </g>
        <text x="240" y="214" text-anchor="middle" font-size="9.4" font-weight="700" fill="#1C252C">MÁY TRẠM THÍ SINH (trình duyệt Chrome/Edge + Webcam, chạy Edge AI)</text>
        <rect x="10" y="226" width="460" height="36" fill="#F7EFE4" stroke="#DFC3A3"/>
        <text x="240" y="241" text-anchor="middle" font-size="8.8" fill="#1C252C">Mỗi phòng thi một bản triển khai (container) độc lập, tách dữ liệu theo mã phòng.</text>
        <text x="240" y="254" text-anchor="middle" font-size="8.8" fill="#1C252C">Thí sinh chỉ gửi sự kiện nhẹ (~0,6 KB) về máy chủ, không gửi video.</text>
      </svg>
      <div class="caption"><b>Hình 3:</b> Mô hình triển khai hệ thống trong một phòng máy Tin học <i>(Đồ họa do học sinh tự thiết kế và thực hiện)</i>.</div>
    </div>

    <div class="block">
      <h3 class="sec-title">VII. Quy trình xử lý một sự kiện vi phạm</h3>
      <svg viewBox="0 0 480 270" width="100%" style="display:block; height:auto;" xmlns="http://www.w3.org/2000/svg">
        <defs><marker id="fa" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 1L10 5L0 9z" fill="#0D3B66"/></marker></defs>
        <g font-size="9" font-weight="700" text-anchor="middle">
          <rect x="8" y="10" width="108" height="44" fill="#0D3B66"/><text x="62" y="29" fill="#FFFFFF">Khung hình webcam</text><text x="62" y="42" fill="#E2E8F0" font-weight="400">(30 fps, 640×480)</text>
          <rect x="186" y="10" width="108" height="44" fill="#0D3B66"/><text x="240" y="29" fill="#FFFFFF">Face Mesh + Vật dụng</text><text x="240" y="42" fill="#E2E8F0" font-weight="400">(478 mốc, EfficientDet)</text>
          <rect x="364" y="10" width="108" height="44" fill="#0D3B66"/><text x="418" y="29" fill="#FFFFFF">Lọc kính + Khóa</text><text x="418" y="42" fill="#E2E8F0" font-weight="400">trung tâm</text>
        </g>
        <line x1="116" y1="32" x2="184" y2="32" stroke="#0D3B66" stroke-width="1.6" marker-end="url(#fa)"/>
        <line x1="294" y1="32" x2="362" y2="32" stroke="#0D3B66" stroke-width="1.6" marker-end="url(#fa)"/>
        <line x1="418" y1="54" x2="418" y2="82" stroke="#0D3B66" stroke-width="1.6" marker-end="url(#fa)"/>
        <!-- Decision -->
        <polygon points="418,84 472,116 418,148 364,116" fill="#FDF3E7" stroke="#C26A1B" stroke-width="1.8"/>
        <text x="418" y="113" text-anchor="middle" font-size="8.4" font-weight="700" fill="#8C470D">Vượt ngưỡng</text><text x="418" y="124" text-anchor="middle" font-size="8.4" font-weight="700" fill="#8C470D">≥ 3 khung?</text>
        <text x="346" y="110" font-size="8.4" font-weight="700" fill="#C26A1B">Có</text>
        <text x="424" y="162" font-size="8.4" font-weight="700" fill="#4E5D6C">Không</text>
        <path d="M418 148 L418 164 L40 164 L40 100 L40 56 L40 32" fill="none" stroke="#94A3B8" stroke-width="1.2" stroke-dasharray="4 3"/>
        <text x="230" y="176" text-anchor="middle" font-size="8.2" fill="#4E5D6C">Tiếp tục theo dõi khung hình kế tiếp</text>
        <line x1="364" y1="116" x2="300" y2="116" stroke="#C26A1B" stroke-width="1.6" marker-end="url(#fa)"/>
        <g font-size="9" font-weight="700" text-anchor="middle">
          <rect x="186" y="94" width="112" height="44" fill="#C26A1B"/><text x="242" y="113" fill="#FFFFFF">Cờ trạng thái: ghi</text><text x="242" y="126" fill="#FFFFFF">1 lần + chụp ảnh</text>
          <rect x="70" y="94" width="110" height="44" fill="#0D3B66"/><text x="125" y="113" fill="#FFFFFF">Gửi JSON + ảnh</text><text x="125" y="126" fill="#E2E8F0" font-weight="400">qua WebSocket</text>
        </g>
        <line x1="186" y1="116" x2="182" y2="116" stroke="#0D3B66" stroke-width="1.6" marker-end="url(#fa)"/>
        <line x1="125" y1="138" x2="125" y2="192" stroke="#0D3B66" stroke-width="1.6" marker-end="url(#fa)"/>
        <g font-size="9" font-weight="700" text-anchor="middle">
          <rect x="8" y="194" width="140" height="36" fill="#F1F5F9" stroke="#0D3B66" stroke-width="1.5"/><text x="78" y="209" fill="#0D3B66">Máy chủ lưu ảnh .jpg</text><text x="78" y="221" fill="#0D3B66">+ ghi nhật ký</text>
          <rect x="170" y="194" width="140" height="36" fill="#F1F5F9" stroke="#0D3B66" stroke-width="1.5"/><text x="240" y="209" fill="#0D3B66">Đẩy cảnh báo tức thì</text><text x="240" y="221" fill="#0D3B66">(&lt; 1 giây)</text>
          <rect x="332" y="194" width="140" height="36" fill="#F7EFE4" stroke="#C26A1B" stroke-width="1.5"/><text x="402" y="209" fill="#8C470D">Giám thị xem ảnh,</text><text x="402" y="221" fill="#8C470D">khóa / mở khóa</text>
        </g>
        <line x1="148" y1="212" x2="168" y2="212" stroke="#0D3B66" stroke-width="1.6" marker-end="url(#fa)"/>
        <line x1="310" y1="212" x2="330" y2="212" stroke="#0D3B66" stroke-width="1.6" marker-end="url(#fa)"/>
        <rect x="10" y="242" width="460" height="24" fill="#F7EFE4" stroke="#DFC3A3"/>
        <text x="240" y="258" text-anchor="middle" font-size="8.8" fill="#1C252C">Toàn bộ chuỗi từ phát hiện đến hiển thị cảnh báo hoàn thành dưới 1 giây.</text>
      </svg>
      <div class="caption"><b>Hình 4:</b> Lưu đồ xử lý một sự kiện vi phạm từ máy thí sinh đến màn hình giám thị <i>(Đồ họa do học sinh tự thiết kế và thực hiện)</i>.</div>
    </div>
  </div>

  <!-- HÀNG 4: KẾT LUẬN & Ý NGHĨA -->
  <div class="grid-2" style="flex: 1; min-height: 0;">
    <div class="block cool">
      <h3 class="sec-title">VIII. Kết luận &amp; Đánh giá khách quan</h3>
      <p style="margin-bottom: 5mm;">Nguyên mẫu <b>FocusGuard</b> vận hành ổn định trên mạng nội bộ, đáp ứng trọn vẹn quy trình giám sát thời gian thực, quản lý đề chống lộ và xuất hồ sơ đối soát sau thi.</p>
      <div class="subhead">Giới hạn cần tiếp tục hoàn thiện</div>
      <ul class="clean" style="gap: 4mm;">
        <li><b>Vai trò hỗ trợ:</b> Dựa trên mô hình tiền huấn luyện và quy tắc ngưỡng; không thay thế hoàn toàn sự giám sát của giám thị.</li>
        <li><b>Giới hạn phía trình duyệt:</b> Có nguy cơ bị can thiệp kỹ thuật (DevTools, camera ảo); ánh sáng ngược gây bỏ sót (4 FN).</li>
        <li><b>Quy mô thực nghiệm:</b> Mới đánh giá trên 10 học sinh và 10 máy trạm, cần mở rộng thử tải quy mô lớp học đầy đủ.</li>
      </ul>
    </div>

    <div class="block">
      <h3 class="sec-title">IX. Ý nghĩa của dự án</h3>
      <ul class="clean navy-sq" style="gap: 6mm;">
        <li><b>Ý nghĩa Khoa học &amp; Công nghệ:</b> Chứng minh hiệu quả kết hợp suy luận Edge AI trên trình duyệt với kênh truyền thời gian thực; giải quyết triệt để lỗi phản xạ gọng kính và đếm lặp 30fps.</li>
        <li><b>Ý nghĩa Thực tiễn:</b> Cung cấp giao diện theo dõi tập trung cho giám thị, lưu đầy đủ nhật ký kèm ảnh bằng chứng .jpg, xuất báo cáo Excel và phiếu xác nhận bài làm PDF.</li>
        <li><b>Ý nghĩa Kinh tế &amp; Xã hội:</b> Tận dụng phòng máy phổ thông sẵn có với chi phí thấp, bảo vệ quyền riêng tư hình ảnh học sinh và góp phần nâng cao tính nghiêm minh trong kiểm tra.</li>
      </ul>
    </div>
  </div>

  <footer class="panel-footer">
    <span>FOCUSGUARD – HỆ THỐNG HỖ TRỢ GIÁM SÁT THI TRỰC TUYẾN ỨNG DỤNG EDGE AI &amp; THỊ GIÁC MÁY TÍNH</span>
    <span>MẶT GIỮA (2/3)</span>
  </footer>
</section>
`;

// ==================== MẶT PHẢI (500 x 1200 mm) ====================
const RIGHT_PANEL_HTML = `
<section class="panel panel-right">
  <header class="wing-header">
    <div class="wing-kicker">Sản phẩm &amp; Triển vọng</div>
    <h2 class="wing-heading">Sản Phẩm Hoàn Thiện<br/>&amp; Hướng Phát Triển</h2>
  </header>

  <!-- 1. TÍNH NĂNG HOÀN THIỆN -->
  <div class="block">
    <h3 class="sec-title">1. Tính năng sản phẩm đạt được</h3>
    <div class="feat-list">
      <div class="feat-row">
        <h4>Kiểm soát môi trường làm bài chặt chẽ</h4>
        <p>Tự động ép chế độ toàn màn hình, phát hiện chuyển cửa sổ hoặc mở nhiều tab, giới hạn 1 phiên đăng nhập cho mỗi số báo danh và tự khôi phục bài làm khi tải lại trang.</p>
      </div>
      <div class="feat-row ochre-b">
        <h4>Quản lý đề thi linh hoạt &amp; Chống lộ đề</h4>
        <p>Nạp đề đa định dạng (giữ nguyên hình vẽ và công thức), hỗ trợ 4 dạng câu hỏi, xáo đề riêng theo thí sinh, ẩn nội dung đề khỏi giao diện quản trị và chấm điểm phía máy chủ.</p>
      </div>
      <div class="feat-row">
        <h4>Giám sát trực tiếp &amp; Hồ sơ đối soát</h4>
        <p>Cảnh báo vi phạm dưới 1 giây kèm ảnh bằng chứng .jpg, cho phép khóa/mở khóa hoặc giải phóng phiên thí sinh, xuất bảng tổng hợp Excel và phiếu xác nhận bài làm PDF.</p>
      </div>
    </div>
  </div>

  <!-- 2. ẢNH CHỤP GIAO DIỆN THỰC TẾ (ĐÃ ẨN DANH 100% TÊN TRƯỜNG & TÊN HỌC SINH) -->
  <div class="block">
    <h3 class="sec-title">2. Giao diện thực tế sản phẩm</h3>

    <div style="margin-bottom: 6.5mm;">
      <div class="screenshot-frame">
        <img src="data:image/png;base64,${studentImgBase64}" alt="Giao diện Cổng Thí sinh" />
      </div>
      <div class="caption"><b>Hình 5:</b> Giao diện Cổng Thí sinh thực tế khi làm bài (đã ẩn danh thông tin đơn vị và thí sinh) <i>(Ảnh do học sinh tự chụp)</i>.</div>
    </div>

    <div>
      <div class="screenshot-frame">
        <img src="data:image/png;base64,${adminImgBase64}" alt="Giao diện Quản trị Giám thị" />
      </div>
      <div class="caption"><b>Hình 6:</b> Giao diện Quản trị phòng thi dành cho Giám thị (đã ẩn danh thông tin đơn vị và thí sinh) <i>(Ảnh do học sinh tự chụp)</i>.</div>
    </div>
  </div>

  <!-- 3. KIẾN NGHỊ & HƯỚNG PHÁT TRIỂN -->
  <div class="block warm">
    <h3 class="sec-title ochre">3. Kiến nghị &amp; Hướng phát triển</h3>
    <p style="font-size: 19.5pt; margin-bottom: 2.5mm;"><b>Kiến nghị áp dụng:</b> Triển khai thử nghiệm nội bộ tại phòng Tin học trong các buổi kiểm tra trên máy tính để đánh giá thực tế khả năng hỗ trợ giám thị.</p>

    <div class="timeline">
      <div class="tl-item">
        <h4>Hướng 1 — Đối soát bảo mật phía máy chủ</h4>
        <p>Kiểm tra chéo chuỗi nhịp tim và số sự kiện theo thời gian trực tuyến nhằm phát hiện hành vi vô hiệu hóa phía trình duyệt.</p>
      </div>

      <div class="tl-item">
        <h4>Hướng 2 — Hiệu chỉnh ánh sáng theo từng phòng</h4>
        <p>Tự động thích ứng ngưỡng nhận diện theo điều kiện ánh sáng phòng máy để giảm bỏ sót khi ngược sáng cửa sổ.</p>
      </div>

      <div class="tl-item">
        <h4>Hướng 3 — Thử tải quy mô lớp học (30–40 máy)</h4>
        <p>Mở rộng thực nghiệm lặp đa phòng máy với quy mô đầy đủ kết hợp thiết bị đo góc đầu chuẩn hóa.</p>
      </div>

      <div class="tl-item">
        <h4>Hướng 4 — Giám sát âm thanh &amp; Đối chiếu ảnh thẻ</h4>
        <p>Bổ sung nhận diện trao đổi bằng âm thanh và bước xác thực ảnh thẻ thí sinh trước giờ thi chống thi hộ.</p>
      </div>
    </div>

    <div class="caption"><b>Hình 7:</b> Lộ trình nâng cấp và mở rộng nghiên cứu hệ thống FocusGuard <i>(Đồ họa do học sinh tự thiết kế và thực hiện)</i>.</div>
  </div>

  <!-- 4. YÊU CẦU TRIỂN KHAI -->
  <div class="block">
    <h3 class="sec-title">4. Yêu cầu triển khai thực tế</h3>
    <table class="acad-table">
      <thead><tr><th style="width:34%;">Thành phần</th><th>Cấu hình đã thử nghiệm</th></tr></thead>
      <tbody>
        <tr><td><b>Máy thí sinh</b></td><td>Core i5-8250U, RAM 8 GB, webcam 720p, trình duyệt Chrome</td></tr>
        <tr><td><b>Máy chủ</b></td><td>Docker Compose, một lệnh khởi chạy; mạng LAN nội bộ và kết nối Internet tới CSDL MongoDB Atlas</td></tr>
        <tr><td><b>Chi phí</b></td><td>Dùng phòng máy sẵn có, không cần mua thêm thiết bị</td></tr>
      </tbody>
    </table>
  </div>

  <!-- 5. QUY TRÌNH SỬ DỤNG -->
  <div class="block grow cool">
    <h3 class="sec-title">5. Quy trình sử dụng trong một buổi kiểm tra</h3>
    <div class="step-list" style="flex:1; justify-content: space-evenly;">
      <div class="step-row">
        <div class="step-idx">B1</div>
        <div><h4>Chuẩn bị</h4><p>Khởi chạy máy chủ bằng Docker, tạo phòng thi, nạp bộ đề và danh sách tài khoản thí sinh.</p></div>
      </div>
      <div class="step-row">
        <div class="step-idx">B2</div>
        <div><h4>Làm bài</h4><p>Thí sinh đăng nhập, kiểm tra webcam, vào chế độ toàn màn hình; AI tự theo dõi ngay trên máy.</p></div>
      </div>
      <div class="step-row">
        <div class="step-idx">B3</div>
        <div><h4>Giám sát &amp; tổng hợp</h4><p>Giám thị nhận cảnh báo kèm ảnh, xử lý tại chỗ; sau thi xuất Excel và phiếu bài làm PDF.</p></div>
      </div>
    </div>
  </div>

  <footer class="panel-footer">
    <span>FOCUSGUARD • CÔNG NGHỆ THÔNG TIN</span>
    <span>MẶT PHẢI (3/3)</span>
  </footer>
</section>
`;

function wrapSinglePanel(title, widthMm, heightMm, bodyHtml) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>${title}</title>
  <style>
    @page {
      size: ${widthMm}mm ${heightMm}mm;
      margin: 0;
    }
    ${SHARED_CSS}
    html, body {
      width: ${widthMm}mm;
      height: ${heightMm}mm;
      margin: 0;
      padding: 0;
      overflow: hidden;
      background: #ffffff;
    }
  </style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
}

function wrapOverview3Panels() {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>FocusGuard — Poster Trưng Bày 3 Mặt (Tổng Thể)</title>
  <style>
    @page {
      size: 2076mm 1264mm;
      margin: 0;
    }
    ${SHARED_CSS}
    html, body {
      width: 2076mm;
      height: 1264mm;
      margin: 0;
      padding: 0;
      background: #D6DCE4;
      overflow: hidden;
    }
    .trifold-stage {
      width: 2076mm;
      height: 1264mm;
      padding: 24mm 26mm;
      display: flex;
      justify-content: center;
      align-items: center;
      gap: 12mm;
      background: #D6DCE4;
    }
    .frame-wrap {
      background: #FFFFFF;
      padding: 6mm;
      border: 1.5mm solid #8B97A6;
    }
    .hinge-col {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      height: 920mm;
      flex-shrink: 0;
    }
    .hinge {
      width: 4mm;
      height: 28mm;
      background: #7A8696;
      border: 0.4mm solid #525E6E;
    }
  </style>
</head>
<body>
  <main class="trifold-stage">
    <div class="frame-wrap">${LEFT_PANEL_HTML}</div>
    <div class="hinge-col"><div class="hinge"></div><div class="hinge"></div><div class="hinge"></div></div>
    <div class="frame-wrap">${CENTER_PANEL_HTML}</div>
    <div class="hinge-col"><div class="hinge"></div><div class="hinge"></div><div class="hinge"></div></div>
    <div class="frame-wrap">${RIGHT_PANEL_HTML}</div>
  </main>
</body>
</html>`;
}

const files = [
  {
    html: 'mat_trai.html',
    pdf: 'FocusGuard_Mat_Trai_50x120cm.pdf',
    content: wrapSinglePanel('FocusGuard — Mặt Trái (50×120 cm)', 500, 1200, LEFT_PANEL_HTML),
  },
  {
    html: 'mat_giua.html',
    pdf: 'FocusGuard_Mat_Giua_100x120cm.pdf',
    content: wrapSinglePanel('FocusGuard — Mặt Giữa (100×120 cm)', 1000, 1200, CENTER_PANEL_HTML),
  },
  {
    html: 'mat_phai.html',
    pdf: 'FocusGuard_Mat_Phai_50x120cm.pdf',
    content: wrapSinglePanel('FocusGuard — Mặt Phải (50×120 cm)', 500, 1200, RIGHT_PANEL_HTML),
  },
  {
    html: 'poster_trung_bay_3mat.html',
    pdf: 'FocusGuard_Poster_Trung_Bay_3Mat_TongThe.pdf',
    content: wrapOverview3Panels(),
  },
];

for (const f of files) {
  fs.writeFileSync(path.join(__dirname, f.html), f.content, 'utf8');
  console.log('Generated HTML:', f.html);
}

const chromeCandidates = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];
const chromePath = chromeCandidates.find((p) => fs.existsSync(p));
if (!chromePath) {
  throw new Error('Chrome/Edge not found for PDF export.');
}

for (const f of files) {
  const htmlPath = path.join(__dirname, f.html);
  const pdfPath = path.join(__dirname, f.pdf);
  const url = pathToFileURL(htmlPath).href;
  execFileSync(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--print-to-pdf-no-header',
      `--print-to-pdf=${pdfPath}`,
      url,
    ],
    { stdio: 'pipe' }
  );
  const sizeKb = (fs.statSync(pdfPath).size / 1024).toFixed(1);
  console.log(`Exported PDF: ${f.pdf} (${sizeKb} KB)`);
}
