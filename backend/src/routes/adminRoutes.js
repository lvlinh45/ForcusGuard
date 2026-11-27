const express = require('express');
const env = require('../config/env');
const Account = require('../models/Account');
const StudentSession = require('../models/StudentSession');
const ViolationLog = require('../models/ViolationLog');
const { requireAuth } = require('../middleware/authMiddleware');
const { hashPassword } = require('../utils/auth');
const { getVietnamTimeString } = require('../utils/time');
const { getSnapshotFilePath, deleteRoomSnapshots } = require('../utils/snapshotStorage');
const { buildRoomReportWorkbook } = require('../services/excelService');

const router = express.Router();

function resolveRoom(req) {
    return (req.query.room || req.body?.room_code || req.user?.room_code || env.ROOM_CODE)
        .trim()
        .toUpperCase();
}

// Lấy nhật ký vi phạm theo phòng
router.get('/logs', requireAuth(['admin']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const logs = await ViolationLog.find({ room_code: room }).sort({ createdAt: -1 }).lean();
        res.json(logs);
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Lấy danh sách phiên thí sinh theo phòng
router.get('/students', requireAuth(['admin']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const students = await StudentSession.find({ room_code: room }).sort({ createdAt: -1 }).lean();
        res.json(students);
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Lấy hồ sơ + nhật ký vi phạm chi tiết của 1 thí sinh
router.get('/student/:student_id', requireAuth(['admin']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const studentId = String(req.params.student_id || '').trim().toUpperCase();

        const [session, account, logs] = await Promise.all([
            StudentSession.findOne({ room_code: room, student_id: studentId }).lean(),
            Account.findOne({ room_code: room, student_id: studentId }).lean(),
            ViolationLog.find({ room_code: room, student_id: studentId }).sort({ createdAt: -1 }).lean()
        ]);

        if (!session && !account) {
            return res.status(404).json({ success: false, message: `Không tìm thấy thí sinh [${studentId}] trong phòng ${room}!` });
        }

        const student = session || {
            room_code: room,
            student_id: account.student_id,
            student_name: account.student_name,
            student_class: account.student_class,
            student_school: account.student_school,
            login_time: '',
            status: 'active',
            violation_count: logs.length,
            is_locked: false
        };

        res.json({ success: true, student, logs });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Khóa hoặc mở khóa màn hình thí sinh (theo báo cáo gốc FocusGuard)
router.post('/students/:student_id/lock', requireAuth(['admin']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const studentId = String(req.params.student_id || '').trim().toUpperCase();
        const locked = Boolean(req.body.locked);
        const reason = String(req.body.reason || (locked ? 'Giám thị tạm khóa phiên thi' : '')).trim();

        const existingSession = await StudentSession.findOne({ room_code: room, student_id: studentId }).lean();
        if (!existingSession) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy phiên thi của thí sinh!' });
        }

        const nextThreshold = locked
            ? existingSession.next_lock_threshold || env.AUTO_LOCK_THRESHOLD
            : (existingSession.violation_count || 0) + env.AUTO_LOCK_THRESHOLD;

        const session = await StudentSession.findOneAndUpdate(
            { room_code: room, student_id: studentId },
            {
                is_locked: locked,
                lock_reason: locked ? reason : '',
                status: locked ? 'locked' : 'active',
                next_lock_threshold: nextThreshold
            },
            { new: true }
        ).lean();

        const io = req.app.get('io');
        if (io) {
            io.to(`student:${room}:${studentId}`).emit(locked ? 'force_lock_screen' : 'unlock_screen', {
                reason: session.lock_reason
            });
            io.to(`room:${room}:admins`).emit('update_students_list');
        }

        res.json({ success: true, student: session });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Quản lý danh sách tài khoản thí sinh trong phòng
router.get('/accounts', requireAuth(['admin']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const accounts = await Account.find({ room_code: room })
            .select('-password_hash')
            .sort({ student_id: 1 })
            .lean();
        res.json({ success: true, accounts });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.post('/accounts', requireAuth(['admin']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const studentId = String(req.body.student_id || '').trim().toUpperCase();
        const password = String(req.body.password || '');
        const studentName = String(req.body.student_name || '').trim();
        const studentClass = String(req.body.student_class || '').trim();
        const studentSchool = String(req.body.student_school || '').trim();

        if (!studentId || !password || !studentName) {
            return res.status(400).json({ success: false, message: 'Vui lòng nhập SBD, mật khẩu và họ tên!' });
        }

        const created = await Account.findOneAndUpdate(
            { room_code: room, student_id: studentId },
            {
                room_code: room,
                student_id: studentId,
                password_hash: hashPassword(password),
                student_name: studentName,
                student_class: studentClass,
                student_school: studentSchool,
                created_at: getVietnamTimeString()
            },
            { upsert: true, new: true }
        ).select('-password_hash').lean();

        res.json({ success: true, message: `Đã lưu tài khoản ${studentId} cho phòng ${room}!`, account: created });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.delete('/accounts/:student_id', requireAuth(['admin']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const studentId = String(req.params.student_id || '').trim().toUpperCase();
        await Account.deleteOne({ room_code: room, student_id: studentId });
        res.json({ success: true, message: `Đã xóa tài khoản ${studentId}!` });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Xuất file báo cáo Excel (.xlsx) nội bộ bằng ExcelJS
router.get('/export-excel', requireAuth(['admin']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const [logs, students] = await Promise.all([
            ViolationLog.find({ room_code: room }).sort({ createdAt: -1 }).lean(),
            StudentSession.find({ room_code: room }).sort({ createdAt: -1 }).lean()
        ]);

        const buffer = await buildRoomReportWorkbook(room, logs, students);
        const filename = `FocusGuard_${room}_Report.xlsx`;

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(Buffer.from(buffer));
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Reset nhật ký vi phạm (Excel)
router.post('/reset-excel', requireAuth(['admin']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        await Promise.all([
            ViolationLog.deleteMany({ room_code: room }),
            StudentSession.updateMany(
                { room_code: room },
                { $set: { violation_count: 0, next_lock_threshold: env.AUTO_LOCK_THRESHOLD } }
            )
        ]);
        deleteRoomSnapshots(room);

        const io = req.app.get('io');
        if (io) {
            io.to(`room:${room}:admins`).emit('excel_reset_success', { room_code: room });
            io.to(`room:${room}:admins`).emit('update_students_list');
        }

        res.json({
            success: true,
            message: `Đã xóa sạch nhật ký vi phạm và ảnh bằng chứng của phòng ${room}!`
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Reset toàn bộ dữ liệu phiên thi của phòng (giữ nguyên tài khoản & bộ đề)
router.post('/reset-data', requireAuth(['admin']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        await Promise.all([
            ViolationLog.deleteMany({ room_code: room }),
            StudentSession.deleteMany({ room_code: room })
        ]);
        deleteRoomSnapshots(room);

        const io = req.app.get('io');
        if (io) {
            io.to(`room:${room}:admins`).emit('data_reset_success', { room_code: room });
        }

        res.json({ success: true, message: `Đã reset toàn bộ phiên thi phòng ${room}!` });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Phục vụ ảnh snapshot .jpg trên ổ đĩa có kiểm tra token Admin
router.get('/snapshots/:filename', requireAuth(['admin']), (req, res) => {
    const filePath = getSnapshotFilePath(req.params.filename);
    if (!filePath) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy ảnh bằng chứng!' });
    }
    return res.sendFile(filePath);
});

module.exports = router;
