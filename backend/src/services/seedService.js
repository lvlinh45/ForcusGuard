const env = require('../config/env');
const Room = require('../models/Room');
const Account = require('../models/Account');
const QuestionBank = require('../models/QuestionBank');
const { hashPassword } = require('../utils/auth');
const { getVietnamTimeString } = require('../utils/time');

const SAMPLE_QUESTIONS = [
    {
        question: 'Trong lập trình JavaScript, từ khóa nào dùng để khai báo hằng số?',
        options: ['var', 'let', 'const', 'function'],
        correct_index: 2
    },
    {
        question: 'Giao thức nào thường được dùng để truyền tải dữ liệu web được mã hóa?',
        options: ['HTTP', 'HTTPS', 'FTP', 'SMTP'],
        correct_index: 1
    },
    {
        question: 'Kết quả của phép tính 15 + 27 là bao nhiêu?',
        options: ['40', '41', '42', '43'],
        correct_index: 2
    },
    {
        question: 'Thiết bị nào sau đây dùng để thu hình ảnh trực tiếp cho hệ thống giám sát AI?',
        options: ['Loa ngoài', 'Webcam', 'Máy in', 'Bàn phím'],
        correct_index: 1
    },
    {
        question: 'Mạng LAN là viết tắt của cụm từ nào?',
        options: ['Local Area Network', 'Large Access Node', 'Linear Array Net', 'Low Area Link'],
        correct_index: 0
    }
];

const PRECREATED_ACCOUNTS_BY_ROOM = {
    PHONG1: [
        { student_id: 'P1-01', password: '111', student_name: 'Nguyễn Văn An', student_class: '12A1', student_school: 'THPT Hải Lăng' },
        { student_id: 'P1-02', password: '111', student_name: 'Trần Thị Bình', student_class: '12A1', student_school: 'THPT Hải Lăng' },
        { student_id: 'P1-03', password: '111', student_name: 'Lê Hoàng Cường', student_class: '12A1', student_school: 'THPT Hải Lăng' },
        { student_id: 'P1-04', password: '111', student_name: 'Phạm Minh Dũng', student_class: '12A1', student_school: 'THPT Hải Lăng' },
        { student_id: 'P1-05', password: '111', student_name: 'Hoàng Thu Hà', student_class: '12A1', student_school: 'THPT Hải Lăng' },
        { student_id: 'P1-06', password: '111', student_name: 'Đỗ Quang Hải', student_class: '12A1', student_school: 'THPT Hải Lăng' },
        { student_id: 'P1-07', password: '111', student_name: 'Vũ Khánh Linh', student_class: '12A1', student_school: 'THPT Hải Lăng' },
        { student_id: 'P1-08', password: '111', student_name: 'Bùi Đức Minh', student_class: '12A1', student_school: 'THPT Hải Lăng' },
        { student_id: 'P1-09', password: '111', student_name: 'Đặng Ngọc Nga', student_class: '12A1', student_school: 'THPT Hải Lăng' },
        { student_id: 'P1-10', password: '111', student_name: 'Ngô Tuấn Phong', student_class: '12A1', student_school: 'THPT Hải Lăng' }
    ],
    PHONG2: [
        { student_id: 'P2-01', password: '222', student_name: 'Phan Thanh Quân', student_class: '12A2', student_school: 'THPT Hải Lăng' },
        { student_id: 'P2-02', password: '222', student_name: 'Lý Mai Phương', student_class: '12A2', student_school: 'THPT Hải Lăng' },
        { student_id: 'P2-03', password: '222', student_name: 'Trịnh Quốc Bảo', student_class: '12A2', student_school: 'THPT Hải Lăng' },
        { student_id: 'P2-04', password: '222', student_name: 'Đinh Mỹ Duyên', student_class: '12A2', student_school: 'THPT Hải Lăng' },
        { student_id: 'P2-05', password: '222', student_name: 'Hồ Gia Huy', student_class: '12A2', student_school: 'THPT Hải Lăng' },
        { student_id: 'P2-06', password: '222', student_name: 'Tạ Bảo Khánh', student_class: '12A2', student_school: 'THPT Hải Lăng' },
        { student_id: 'P2-07', password: '222', student_name: 'Mai Nhật Lam', student_class: '12A2', student_school: 'THPT Hải Lăng' },
        { student_id: 'P2-08', password: '222', student_name: 'Dương Kim Ngân', student_class: '12A2', student_school: 'THPT Hải Lăng' },
        { student_id: 'P2-09', password: '222', student_name: 'Châu Hữu Nghĩa', student_class: '12A2', student_school: 'THPT Hải Lăng' },
        { student_id: 'P2-10', password: '222', student_name: 'Võ Yến Nhi', student_class: '12A2', student_school: 'THPT Hải Lăng' }
    ]
};

async function seedInitialData() {
    const now = getVietnamTimeString();

    // 1) Tài khoản quản trị gốc (dùng cho /admin). Không seed phòng/đề nếu chưa có.
    const adminUser = env.ADMIN_USER || 'admin';
    const adminExists = await Account.findOne({ username: adminUser, role: 'admin' }).lean();
    if (!adminExists) {
        await Account.create({
            room_code: env.ROOM_CODE,
            role: 'admin',
            username: adminUser,
            student_id: `ADM${Date.now().toString(36).toUpperCase()}`,
            student_name: 'Quản trị viên',
            password_hash: hashPassword(env.ADMIN_PASS),
            created_at: now
        });
        console.log(`🛡️  Đã tạo tài khoản quản trị ${adminUser}.`);
    }

    // 2) Hai phòng mẫu: THPT Hải Lăng · Phòng 1 / Phòng 2 (do quản trị viên tạo).
    //    Chỉ tạo khi CSDL chưa có phòng nào: phòng đã xóa thì tôn trọng (không tự sống lại).
    const roomSpecs = [
        { room_code: 'PHONG1', room_number: 1 },
        { room_code: 'PHONG2', room_number: 2 }
    ];
    const anyRoom = await Room.countDocuments({});
    if (anyRoom === 0) {
        for (const spec of roomSpecs) {
            await Room.updateOne(
                { room_code: spec.room_code },
                {
                    $set: { venue_name: 'THPT Hải Lăng', room_number: spec.room_number, active: true },
                    $setOnInsert: { room_code: spec.room_code, created_at: now }
                },
                { upsert: true }
            );
        }
    } else {
        // Điền tên trường cho phòng mẫu cũ còn thiếu (không đổi trạng thái active).
        await Room.updateMany(
            { room_code: { $in: roomSpecs.map((r) => r.room_code) }, $or: [{ venue_name: '' }, { venue_name: null }, { venue_name: { $exists: false } }] },
            { $set: { venue_name: 'THPT Hải Lăng' } }
        );
        await Room.updateOne({ room_code: 'PHONG1', room_number: { $in: [0, null] } }, { $set: { room_number: 1 } });
        await Room.updateOne({ room_code: 'PHONG2', room_number: { $in: [0, null] } }, { $set: { room_number: 2 } });
    }

    // 3) Giám thị cho từng phòng (do quản trị viên tạo): gv1 -> PHONG1, gv2 -> PHONG2.
    const proctorPass = process.env.PROCTOR_PASS || 'proctor@2026';
    const proctorSpecs = [
        { username: 'gv1', room_code: 'PHONG1', name: 'Giám thị Phòng 1' },
        { username: 'gv2', room_code: 'PHONG2', name: 'Giám thị Phòng 2' }
    ];
    for (const p of proctorSpecs) {
        const roomDoc = await Room.findOne({ room_code: p.room_code }).lean();
        if (!roomDoc || roomDoc.active === false) continue;
        await Account.updateOne(
            { username: p.username, role: 'proctor' },
            {
                $set: { room_code: p.room_code },
                $setOnInsert: {
                    role: 'proctor', username: p.username,
                    student_id: `GV${p.room_code}${Date.now().toString(36).toUpperCase()}`,
                    student_name: p.name,
                    password_hash: hashPassword(proctorPass),
                    created_at: now
                }
            },
            { upsert: true }
        );
    }

    // 4) Thí sinh mỗi phòng (giám thị phòng tạo): 10 em/phòng.
    for (const spec of roomSpecs) {
        const roomDoc = await Room.findOne({ room_code: spec.room_code }).lean();
        if (!roomDoc || roomDoc.active === false) continue;
        const list = PRECREATED_ACCOUNTS_BY_ROOM[spec.room_code] || [];
        for (const acc of list) {
            await Account.updateOne(
                { room_code: spec.room_code, student_id: acc.student_id, role: 'student' },
                {
                    $setOnInsert: {
                        room_code: spec.room_code,
                        role: 'student',
                        student_id: acc.student_id,
                        password_hash: hashPassword(acc.password),
                        student_name: acc.student_name,
                        student_class: acc.student_class,
                        student_school: acc.student_school,
                        created_at: now
                    }
                },
                { upsert: true }
            );
        }
    }

    // 5) Dọn tài khoản nhân sự trùng username giữa các vai trò (giữ bản mới nhất).
    const staff = await Account.find({ role: { $in: ['admin', 'proctor'] } })
        .select('username role createdAt created_at').lean();
    const byName = new Map();
    for (const acc of staff) {
        const key = String(acc.username || '').trim().toLowerCase();
        if (!key) continue;
        const prev = byName.get(key);
        const stamp = new Date(acc.createdAt || acc.created_at || 0).getTime() || 0;
        const prevStamp = prev ? (new Date(prev.createdAt || prev.created_at || 0).getTime() || 0) : -1;
        if (!prev || stamp >= prevStamp) byName.set(key, acc);
    }
    const keepIds = new Set([...byName.values()].map((a) => String(a._id)));
    const dupIds = staff.filter((a) => !keepIds.has(String(a._id))).map((a) => a._id);
    if (dupIds.length) {
        await Account.deleteMany({ _id: { $in: dupIds } });
        console.log(`🧹 Đã dọn ${dupIds.length} tài khoản trùng tên đăng nhập.`);
    }

    const roomCount = await Room.countDocuments({ active: { $ne: false } });
    console.log(`📚 Hệ thống có ${roomCount} phòng đang hoạt động (mặc định mỗi phòng chạy song song trong 1 tiến trình).`);
}

module.exports = {
    SAMPLE_QUESTIONS,
    seedInitialData
};
