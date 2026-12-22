// Tạo Phòng 1 & Phòng 2 theo 4 quy tắc: room_code mọi bản ghi, tài khoản riêng từng phòng,
// 1 phiên/SBD, cổng & kênh realtime riêng.
const mongoose = require('mongoose');
const env = require('./src/config/env');
const Room = require('./src/models/Room');
const Account = require('./src/models/Account');
const QuestionBank = require('./src/models/QuestionBank');
const StudentSession = require('./src/models/StudentSession');
const { hashPassword } = require('./src/utils/auth');
const { getVietnamTimeString } = require('./src/utils/time');

const P1_NAMES = ['Nguyễn Văn An', 'Trần Thị Bình', 'Lê Hoàng Cường', 'Phạm Thị Dung', 'Hoàng Văn Em',
    'Vũ Thị Phương', 'Đặng Văn Hải', 'Bùi Thị Lan', 'Đỗ Văn Minh', 'Ngô Thị Ngọc'];
const P2_NAMES = ['Trần Quốc Bảo', 'Lê Thị Châu', 'Phạm Hoàng Dương', 'Hoàng Thanh Giang', 'Vũ Minh Hà',
    'Đặng Khôi Nguyên', 'Bùi Thảo Linh', 'Đỗ Gia Huy', 'Ngô Phương Thảo', 'Phan Nhật Tân'];

const ROOMS = [
    { code: 'PHONG1', prefix: 'P1', password: '111', names: P1_NAMES, admin: 'gv1', adminPass: 'Fg@2026-P1' },
    { code: 'PHONG2', prefix: 'P2', password: '222', names: P2_NAMES, admin: 'gv2', adminPass: 'Fg@2026-P2' },
];

async function upsertStudent(room, studentId, password, name) {
    const hash = hashPassword(password);
    const existing = await Account.findOne({ room_code: room, student_id: studentId });
    if (existing) {
        existing.password_hash = hash;
        existing.student_name = name;
        existing.role = 'student';
        await existing.save();
        return '↻';
    }
    await Account.create({
        room_code: room,
        role: 'student',
        student_id: studentId,
        student_name: name,
        student_class: '12A1',
        student_school: 'THPT Hải Lăng',
        password_hash: hash,
        created_at: new Date().toISOString()
    });
    return '✓';
}

(async () => {
    await mongoose.connect(env.MONGODB_URI, { dbName: env.MONGODB_DB_NAME, serverSelectionTimeoutMS: 20000 });
    console.log('DB:', env.MONGODB_DB_NAME);

    for (const r of ROOMS) {
        await Room.updateOne({ room_code: r.code }, { $setOnInsert: { room_code: r.code, created_at: getVietnamTimeString() } }, { upsert: true });
        console.log(`\n=== ${r.code} ===`);

        for (let i = 0; i < 10; i++) {
            const id = `${r.prefix}-${String(i + 1).padStart(2, '0')}`;
            const mark = await upsertStudent(r.code, id, r.password, r.names[i]);
            process.stdout.write(`${mark}${id}(${r.password}) `);
        }
        console.log('');

        // Tài khoản giám thị của phòng
        const admin = await Account.findOne({ room_code: r.code, role: 'admin', username: r.admin });
        if (!admin) {
            await Account.create({
                room_code: r.code, role: 'admin', username: r.admin,
                student_id: `ADM-${r.code}`, student_name: `Giám thị phòng ${r.code.slice(-1)}`,
                password_hash: hashPassword(r.adminPass), created_at: new Date().toISOString()
            });
            console.log(`✓ giám thị ${r.admin} / ${r.adminPass}`);
        } else {
            console.log(`↻ giám thị ${r.admin} đã có`);
        }

        // Ngân hàng đề: nếu phòng chưa có thì copy từ PHONG1 để test được ngay
        const bank = await QuestionBank.findOne({ room_code: r.code }).lean();
        if (!bank || !bank.questions.length) {
            const src = await QuestionBank.findOne({ room_code: 'PHONG1' }).lean();
            const questions = (src?.questions || []).map((q) => ({
                question: q.question, type: q.type || 'single_choice', options: q.options || [],
                correct_index: q.correct_index || 0, correct_indexes: q.correct_indexes || [],
                answer: q.answer || '', statements: q.statements || []
            }));
            if (questions.length) {
                await QuestionBank.findOneAndUpdate(
                    { room_code: r.code },
                    { room_code: r.code, questions, code_count: 1, shuffle_options: true, updated_at: getVietnamTimeString() },
                    { upsert: true }
                );
                console.log(`✓ bộ đề ${questions.length} câu (copy từ PHONG1)`);
            }
        } else {
            console.log(`↻ bộ đề ${bank.questions.length} câu đã có`);
        }
    }

    const counts = {};
    for (const a of await Account.find({ role: 'student' }).select('room_code').lean()) counts[a.room_code] = (counts[a.room_code] || 0) + 1;
    console.log('\nTài khoản thí sinh theo phòng:', JSON.stringify(counts));
    console.log('Phiên đang mở:', await StudentSession.countDocuments({ status: { $in: ['active', 'locked'] } }));
    process.exit(0);
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });