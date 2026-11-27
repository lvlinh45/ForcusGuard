const express = require('express');
const http = require('http');
const https = require('https');
const fs = require('fs');
const { Server } = require('socket.io');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

// Đọc --port và --room từ dòng lệnh (hoặc biến môi trường PORT / ROOM_CODE)
function parseCliArgs(argv) {
    const args = {};
    for (let i = 0; i < argv.length; i++) {
        if (argv[i].startsWith('--')) {
            const key = argv[i].slice(2);
            const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : 'true';
            args[key] = val;
        }
    }
    return args;
}

const cli = parseCliArgs(process.argv.slice(2));
const PORT = Number(cli.port || process.env.PORT || 3001);
const ROOM_CODE = (cli.room || process.env.ROOM_CODE || `PHONG_${PORT}`).trim();
const SAFE_ROOM_FILE = ROOM_CODE.replace(/[^a-zA-Z0-9_-]/g, '_');
const DB_PATH = path.join(__dirname, `focusguard_${SAFE_ROOM_FILE}.db`);
const GOOGLE_SCRIPT_URL = process.env.GOOGLE_SCRIPT_URL || '';

// Bộ đề ví dụ đơn giản mặc định nếu phòng chưa có câu hỏi nào
const SAMPLE_QUESTIONS = [
    {
        question: "Trong lập trình JavaScript, từ khóa nào dùng để khai báo hằng số?",
        options: ["var", "let", "const", "function"],
        correct_index: 2
    },
    {
        question: "Giao thức nào thường được dùng để truyền tải dữ liệu web được mã hóa?",
        options: ["HTTP", "HTTPS", "FTP", "SMTP"],
        correct_index: 1
    },
    {
        question: "Kết quả của phép tính 15 + 27 là bao nhiêu?",
        options: ["40", "41", "42", "43"],
        correct_index: 2
    },
    {
        question: "Thiết bị nào sau đây dùng để thu hình ảnh trực tiếp cho hệ thống giám sát AI?",
        options: ["Webcam", "Bàn phím", "Loa", "Chuột máy tính"],
        correct_index: 0
    },
    {
        question: "Mạng LAN là viết tắt của cụm từ nào?",
        options: ["Local Area Network", "Large Access Node", "Linear Array Net", "Low Area Link"],
        correct_index: 0
    }
];

// Danh sách 10 tài khoản mẫu cho PHONG1 và 10 tài khoản mẫu cho PHONG2
const PRECREATED_ACCOUNTS_BY_ROOM = {
    PHONG1: [
        { student_id: 'P1-01', password: '111', student_name: 'Nguyễn Văn An', student_class: '12A1', student_school: 'THPT Chuyên' },
        { student_id: 'P1-02', password: '111', student_name: 'Trần Thị Bình', student_class: '12A1', student_school: 'THPT Chuyên' },
        { student_id: 'P1-03', password: '111', student_name: 'Lê Hoàng Cường', student_class: '12A1', student_school: 'THPT Chuyên' },
        { student_id: 'P1-04', password: '111', student_name: 'Phạm Minh Dũng', student_class: '12A1', student_school: 'THPT Chuyên' },
        { student_id: 'P1-05', password: '111', student_name: 'Hoàng Thu Hà', student_class: '12A1', student_school: 'THPT Chuyên' },
        { student_id: 'P1-06', password: '111', student_name: 'Đỗ Quang Hải', student_class: '12A1', student_school: 'THPT Chuyên' },
        { student_id: 'P1-07', password: '111', student_name: 'Vũ Khánh Linh', student_class: '12A1', student_school: 'THPT Chuyên' },
        { student_id: 'P1-08', password: '111', student_name: 'Bùi Đức Minh', student_class: '12A1', student_school: 'THPT Chuyên' },
        { student_id: 'P1-09', password: '111', student_name: 'Đặng Ngọc Nga', student_class: '12A1', student_school: 'THPT Chuyên' },
        { student_id: 'P1-10', password: '111', student_name: 'Ngô Tuấn Phong', student_class: '12A1', student_school: 'THPT Chuyên' }
    ],
    PHONG2: [
        { student_id: 'P2-01', password: '222', student_name: 'Phan Thanh Quân', student_class: '12A2', student_school: 'THPT Chuyên' },
        { student_id: 'P2-02', password: '222', student_name: 'Lý Mai Phương', student_class: '12A2', student_school: 'THPT Chuyên' },
        { student_id: 'P2-03', password: '222', student_name: 'Trịnh Quốc Bảo', student_class: '12A2', student_school: 'THPT Chuyên' },
        { student_id: 'P2-04', password: '222', student_name: 'Đinh Mỹ Duyên', student_class: '12A2', student_school: 'THPT Chuyên' },
        { student_id: 'P2-05', password: '222', student_name: 'Hồ Gia Huy', student_class: '12A2', student_school: 'THPT Chuyên' },
        { student_id: 'P2-06', password: '222', student_name: 'Tạ Bảo Khánh', student_class: '12A2', student_school: 'THPT Chuyên' },
        { student_id: 'P2-07', password: '222', student_name: 'Mai Nhật Lam', student_class: '12A2', student_school: 'THPT Chuyên' },
        { student_id: 'P2-08', password: '222', student_name: 'Dương Kim Ngân', student_class: '12A2', student_school: 'THPT Chuyên' },
        { student_id: 'P2-09', password: '222', student_name: 'Châu Hữu Nghĩa', student_class: '12A2', student_school: 'THPT Chuyên' },
        { student_id: 'P2-10', password: '222', student_name: 'Võ Yến Nhi', student_class: '12A2', student_school: 'THPT Chuyên' }
    ]
};

function getVietnamTimeString(dateInput = new Date()) {
    const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(date.getTime())) return '';

    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    }).formatToParts(date);

    const map = {};
    for (const p of parts) {
        if (p.type !== 'literal') map[p.type] = p.value;
    }
    return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second}`;
}

const app = express();

// Kiểm tra chứng chỉ SSL/TLS cho HTTPS
const certPath = process.env.SSL_CERT || path.join(__dirname, 'cert.pem');
const keyPath = process.env.SSL_KEY || path.join(__dirname, 'key.pem');
const hasSslCert = fs.existsSync(certPath) && fs.existsSync(keyPath);

const server = hasSslCert
    ? https.createServer(
        {
            key: fs.readFileSync(keyPath),
            cert: fs.readFileSync(certPath)
        },
        app
    )
    : http.createServer(app);

const io = new Server(server, { cors: { origin: "*" } });

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Phục vụ các trang HTML ở thư mục gốc (không expose toàn bộ __dirname để tránh lộ server.js / .db)
app.get('/', (req, res) => res.redirect('/student.html'));
app.get('/student.html', (req, res) => res.sendFile(path.join(__dirname, 'student.html')));
app.get('/student-profile.html', (req, res) => res.sendFile(path.join(__dirname, 'student-profile.html')));
app.get('/admin.html', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));

// Cấu hình tài khoản Admin (có thể đổi qua biến môi trường ADMIN_USER / ADMIN_PASS)
const ADMIN_USERNAME = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASS || 'focusguard@2026';

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derivedKey = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derivedKey}`;
}

function verifyPassword(password, storedHash) {
    if (!storedHash || !storedHash.includes(':')) return false;
    const [salt, originalHex] = storedHash.split(':');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    const originalBuf = Buffer.from(originalHex, 'hex');
    if (derivedBuf.length !== originalBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

function seedAccountsForCurrentRoom() {
    const normalizedRoom = ROOM_CODE.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const roomAccounts = PRECREATED_ACCOUNTS_BY_ROOM[normalizedRoom] || [];
    if (!roomAccounts.length) return;

    const vnCreatedAt = getVietnamTimeString();
    roomAccounts.forEach((acc) => {
        const pwHash = hashPassword(acc.password);
        db.run(
            `INSERT OR IGNORE INTO accounts (student_id, password_hash, student_name, student_class, student_school, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [acc.student_id, pwHash, acc.student_name, acc.student_class, acc.student_school, vnCreatedAt]
        );
    });
    console.log(`👥 [${ROOM_CODE}] Đã kiểm tra/nạp sẵn ${roomAccounts.length} tài khoản thí sinh.`);
}

// Khởi tạo cơ sở dữ liệu SQLite riêng cho từng phòng
const db = new sqlite3.Database(DB_PATH, (err) => {
    if (err) console.error(`[${ROOM_CODE}] Lỗi kết nối SQLite:`, err.message);
    else console.log(`✅ [${ROOM_CODE}] Đã kết nối SQLite tại: ${DB_PATH}`);
});

db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id TEXT UNIQUE,
        password_hash TEXT,
        student_name TEXT,
        student_class TEXT,
        student_school TEXT,
        created_at TEXT
    )`, [], () => {
        seedAccountsForCurrentRoom();
    });

    db.run(`CREATE TABLE IF NOT EXISTS students (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id TEXT UNIQUE,
        student_name TEXT,
        student_class TEXT,
        student_school TEXT,
        login_time TEXT
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS violation_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id TEXT,
        student_name TEXT,
        violation_type TEXT,
        details TEXT,
        snapshot TEXT,
        timestamp TEXT
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS question_bank (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        question_data TEXT
    )`, [], () => {
        db.get(`SELECT COUNT(*) AS total FROM question_bank`, [], (err, row) => {
            if (!err && row && row.total === 0) {
                db.run(
                    `INSERT INTO question_bank (question_data) VALUES (?)`,
                    [JSON.stringify(SAMPLE_QUESTIONS)],
                    (insertErr) => {
                        if (!insertErr) {
                            console.log(`📚 [${ROOM_CODE}] Đã nạp sẵn bộ đề ví dụ (${SAMPLE_QUESTIONS.length} câu).`);
                        }
                    }
                );
            }
        });
    });
});

// Thuật toán xáo trộn mảng Fisher-Yates
function shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

function getLanIps() {
    const nets = os.networkInterfaces();
    const ips = [];
    for (const name of Object.keys(nets)) {
        for (const net of nets[name] || []) {
            if (net.family === 'IPv4' && !net.internal) {
                ips.push(net.address);
            }
        }
    }
    return ips;
}

async function sendToGoogleSheet(logData) {
    if (!GOOGLE_SCRIPT_URL) return;
    try {
        const payload = {
            id: logData.id || "",
            student_id: logData.student_id || "",
            student_name: logData.student_name || "",
            violation_type: logData.violation_type || "",
            details: logData.details || "",
            snapshot_status: logData.snapshot ? "🔒 Đã lưu mã hóa trên Server nội bộ" : "Không có",
            timestamp: logData.timestamp || getVietnamTimeString(),
            room_code: ROOM_CODE
        };

        const response = await fetch(GOOGLE_SCRIPT_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const text = await response.text();
        console.log(`📊 [${ROOM_CODE}] Đồng bộ Google Sheet:`, text);
    } catch (err) {
        console.error(`❌ [${ROOM_CODE}] Lỗi đồng bộ Google Sheet:`, err.message);
    }
}

async function resetGoogleSheetIfConfigured() {
    if (!GOOGLE_SCRIPT_URL) return { skipped: true };
    const response = await fetch(GOOGLE_SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset', room_code: ROOM_CODE, port: PORT })
    });
    return { skipped: false, ok: response.ok };
}

// API Thông tin phòng & cổng
app.get('/api/room-info', (req, res) => {
    res.json({
        room_code: ROOM_CODE,
        port: PORT,
        protocol: hasSslCert ? 'https' : 'http',
        lan_ips: getLanIps()
    });
});

// API Đăng nhập thí sinh: chỉ cho phép tài khoản có sẵn trong phòng, sai SBD/mật khẩu từ chối ngay
app.post('/api/student/auth', (req, res) => {
    const { student_id, password } = req.body;
    const sbd = (student_id || '').trim().toUpperCase();
    const pass = password || '';

    if (!sbd || !pass) {
        return res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ SBD và mật khẩu!' });
    }

    db.get(`SELECT * FROM accounts WHERE student_id = ?`, [sbd], (err, account) => {
        if (err) return res.status(500).json({ success: false, message: err.message });

        if (!account) {
            return res.status(401).json({
                success: false,
                message: `SBD [${sbd}] không tồn tại trong ${ROOM_CODE}! Không được phép vào phòng thi.`
            });
        }

        if (!verifyPassword(pass, account.password_hash)) {
            return res.status(401).json({
                success: false,
                message: 'Sai mật khẩu thí sinh! Không được phép vào phòng thi.'
            });
        }

        return res.json({
            success: true,
            message: 'Đăng nhập thành công!',
            student: {
                student_id: account.student_id,
                student_name: account.student_name,
                student_class: account.student_class,
                student_school: account.student_school
            }
        });
    });
});

// API Đăng nhập Admin
app.post('/api/admin/login', (req, res) => {
    const { username, password } = req.body;
    if ((username || '').trim() === ADMIN_USERNAME && (password || '') === ADMIN_PASSWORD) {
        return res.json({ success: true, username: ADMIN_USERNAME, room_code: ROOM_CODE, message: 'Đăng nhập Admin thành công!' });
    }
    return res.status(401).json({ success: false, message: 'Sai tên đăng nhập hoặc mật khẩu Admin!' });
});

// API Tải lên ngân hàng câu hỏi
app.post('/api/upload-questions', (req, res) => {
    const { questions } = req.body;
    db.run(`DELETE FROM question_bank`, [], () => {
        db.run(`INSERT INTO question_bank (question_data) VALUES (?)`, [JSON.stringify(questions)], (err) => {
            if (err) return res.status(500).json({ success: false, error: err.message });
            res.json({ success: true, message: 'Đã tải lên bộ đề thành công!' });
        });
    });
});

// API Lấy đề thi random cho từng học sinh
app.get('/api/get-exam/:student_id', (req, res) => {
    db.get(`SELECT question_data FROM question_bank LIMIT 1`, [], (err, row) => {
        if (err || !row) return res.status(404).json({ success: false, message: 'Chưa có bộ đề nào trên hệ thống!' });

        let questions = JSON.parse(row.question_data);
        shuffleArray(questions);

        let randomizedExam = questions.map((q, index) => {
            let options = [...q.options];
            let correctText = options[q.correct_index];
            shuffleArray(options);
            let newCorrectIndex = options.indexOf(correctText);

            return {
                id: index + 1,
                question: q.question,
                options: options,
                correct_index: newCorrectIndex
            };
        });

        res.json({ success: true, exam: randomizedExam });
    });
});

// API lấy lịch sử vi phạm
app.get('/api/logs', (req, res) => {
    db.all(`SELECT * FROM violation_logs ORDER BY id DESC`, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// API lấy danh sách học sinh
app.get('/api/students', (req, res) => {
    db.all(`SELECT * FROM students ORDER BY id DESC`, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// API Reset riêng cho báo cáo Excel / Google Sheet
app.post('/api/reset-excel', async (req, res) => {
    db.run(`DELETE FROM violation_logs`, async (err) => {
        if (err) {
            return res.status(500).json({ success: false, message: 'Lỗi xóa nhật ký cho báo cáo Excel: ' + err.message });
        }

        let sheetResult = { skipped: true };
        try {
            sheetResult = await resetGoogleSheetIfConfigured();
        } catch (sheetErr) {
            console.warn(`[${ROOM_CODE}] Không thể reset Google Sheet:`, sheetErr.message);
        }

        io.emit('excel_reset_success', { room_code: ROOM_CODE, sheet: sheetResult });
        res.json({
            success: true,
            message: sheetResult.skipped
                ? 'Đã reset dữ liệu báo cáo Excel trên hệ thống!'
                : 'Đã reset dữ liệu báo cáo Excel và gửi lệnh làm mới Google Sheet!'
        });
    });
});

// API Reset dữ liệu phiên thi (giữ nguyên tài khoản đã đăng ký)
app.post('/api/reset-data', (req, res) => {
    db.serialize(() => {
        db.run(`DELETE FROM violation_logs`);
        db.run(`DELETE FROM students`, [], () => {
            io.emit('data_reset_success');
            res.json({ success: true });
        });
    });
});

// Xử lý kết nối Socket.IO thời gian thực
io.on('connection', (socket) => {
    socket.on('join_session', (data) => {
        if (data.role === 'student' && data.student_id) {
            const vnNow = getVietnamTimeString();
            db.run(
                `INSERT INTO students (student_id, student_name, student_class, student_school, login_time)
                 VALUES (?, ?, ?, ?, ?)
                 ON CONFLICT(student_id) DO UPDATE SET
                   student_name = excluded.student_name,
                   student_class = excluded.student_class,
                   student_school = excluded.student_school,
                   login_time = excluded.login_time`,
                [data.student_id, data.student_name, data.student_class, data.student_school, vnNow],
                (err) => {
                    if (!err) {
                        io.emit('update_students_list');
                    }
                }
            );
        }
    });

    // Nhận vi phạm từ học sinh, phát cảnh báo tới Admin và đồng bộ lên Google Sheet
    socket.on('send_violation', (data) => {
        const vnTimestamp = getVietnamTimeString();
        db.run(
            `INSERT INTO violation_logs (student_id, student_name, violation_type, details, snapshot, timestamp) VALUES (?, ?, ?, ?, ?, ?)`,
            [data.student_id, data.student_name, data.violation_type, data.details, data.snapshot, vnTimestamp],
            function (err) {
                if (!err) {
                    const logEntry = { id: this.lastID, ...data, room_code: ROOM_CODE, timestamp: vnTimestamp };
                    io.emit('new_violation_alert', logEntry);
                    sendToGoogleSheet(logEntry);
                }
            }
        );
    });
});

server.listen(PORT, '0.0.0.0', () => {
    const scheme = hasSslCert ? 'https' : 'http';
    const ips = getLanIps();
    console.log(`🚀 [${ROOM_CODE}] FocusGuard (${scheme.toUpperCase()}) đang chạy tại cổng ${PORT} [${getVietnamTimeString()} +07]:`);
    console.log(`   - Local: ${scheme}://localhost:${PORT}`);
    ips.forEach((ip) => {
        console.log(`   - LAN:   ${scheme}://${ip}:${PORT}/student.html  |  ${scheme}://${ip}:${PORT}/admin.html`);
    });
    if (!hasSslCert) {
        console.log(`⚠️ [${ROOM_CODE}] Không tìm thấy cert.pem và key.pem tại ${__dirname}, đang chạy HTTP.`);
    }
});