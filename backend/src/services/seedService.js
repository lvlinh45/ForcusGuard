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
    const existingRoomCount = await Room.countDocuments();
    if (existingRoomCount > 0) {
        console.log(`📚 Đã tìm thấy ${existingRoomCount} phòng thi trong MongoDB.`);
        return;
    }

    const [accRooms, bankRooms] = await Promise.all([
        Account.distinct('room_code'),
        QuestionBank.distinct('room_code')
    ]);
    const roomsToSeed = new Set([
        ...Object.keys(PRECREATED_ACCOUNTS_BY_ROOM),
        env.ROOM_CODE,
        ...accRooms,
        ...bankRooms
    ]);

    for (const roomCode of roomsToSeed) {
        await Room.updateOne(
            { room_code: roomCode },
            { $setOnInsert: { room_code: roomCode, created_at: now } },
            { upsert: true }
        );

        const accounts = PRECREATED_ACCOUNTS_BY_ROOM[roomCode] || [];
        for (const acc of accounts) {
            await Account.updateOne(
                { room_code: roomCode, student_id: acc.student_id },
                {
                    $setOnInsert: {
                        room_code: roomCode,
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

        await QuestionBank.updateOne(
            { room_code: roomCode },
            {
                $setOnInsert: {
                    room_code: roomCode,
                    questions: SAMPLE_QUESTIONS,
                    updated_at: now
                }
            },
            { upsert: true }
        );
    }

    console.log(`📚 Đã đồng bộ dữ liệu mẫu cho các phòng: ${Array.from(roomsToSeed).join(', ')}`);
}

module.exports = {
    SAMPLE_QUESTIONS,
    seedInitialData
};
