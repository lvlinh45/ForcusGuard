const express = require('express');
const env = require('../config/env');
const Account = require('../models/Account');
const Room = require('../models/Room');
const StudentSession = require('../models/StudentSession');
const ViolationLog = require('../models/ViolationLog');
const { requireAuth } = require('../middleware/authMiddleware');
const { hashPassword } = require('../utils/auth');
const { getVietnamTimeString } = require('../utils/time');
const { getSnapshotFilePath, deleteRoomSnapshots } = require('../utils/snapshotStorage');
const { buildRoomReportWorkbook } = require('../services/excelService');
const { getLiveStudentIds } = require('../socket/socketHandler');

const router = express.Router();

const { resolveRoom } = require('../utils/roomContext');

// Lấy nhật ký vi phạm theo phòng
router.get('/logs', requireAuth(['proctor']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const logs = await ViolationLog.find({ room_code: room }).sort({ createdAt: -1 }).lean();
        res.json(logs);
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Lấy danh sách phiên thí sinh theo phòng (tự đồng bộ trạng thái thật)
router.get('/students', requireAuth(['proctor']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const io = req.app.get('io');
        const sessions = await StudentSession.find({ room_code: room }).sort({ createdAt: -1 }).lean();
        const staleHeartbeatMs = Math.max(5000, Number(env.HEARTBEAT_TIMEOUT_MS) || 15000);
        const now = Date.now();
        const result = [];

        for (const session of sessions) {
            const studentId = session.student_id;
            let status = session.status;

            // "Đã nộp bài" chỉ đúng khi có mốc thời gian nộp thật
            if (status === 'submitted' && !session.exam_result?.submitted_at) {
                status = 'active';
                await StudentSession.updateOne(
                    { room_code: room, student_id: studentId, status: 'submitted' },
                    { $set: { status: 'active' } }
                );
            }

            // Còn trạng thái đang làm bài nhưng đã quá lâu không có heartbeat và không còn kết nối
            if (status === 'active' || status === 'heartbeat_lost') {
                const lastBeat = session.last_heartbeat_at ? new Date(session.last_heartbeat_at).getTime() : 0;
                const stale = !lastBeat || now - lastBeat > staleHeartbeatMs;
                if (stale) {
                    let alive = 0;
                    if (io) {
                        try {
                            const sockets = await io.in(`student:${room}:${studentId}`).fetchSockets();
                            alive = sockets.length;
                        } catch {
                            alive = 0;
                        }
                    }
                    if (alive === 0) {
                        status = 'disconnected';
                        await StudentSession.updateOne(
                            { room_code: room, student_id: studentId, status: { $in: ['active', 'heartbeat_lost'] } },
                            { $set: { status: 'disconnected', ai_active: false, camera_active: false } }
                        );
                    }
                }
            }

            result.push({
                ...session,
                status,
                has_submitted: status === 'submitted' && Boolean(session.exam_result?.submitted_at)
            });
        }

        res.json(result);
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Lấy hồ sơ + nhật ký vi phạm chi tiết của 1 thí sinh
router.get('/student/:student_id', requireAuth(['proctor']), async (req, res) => {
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
router.post('/students/:student_id/lock', requireAuth(['proctor']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const studentId = String(req.params.student_id || '').trim().toUpperCase();
        const locked = Boolean(req.body.locked);
        const reason = String(req.body.reason || (locked ? 'Giám thị tạm khóa phiên thi' : '')).trim();

        const existingSession = await StudentSession.findOne({ room_code: room, student_id: studentId }).lean();
        if (!existingSession) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy phiên thi của thí sinh!' });
        }
        // Giải phóng phiên: cho phép thí sinh đăng nhập lại (bị kẹt sau khi mất mạng / đổi máy).
        if (req.body.release === true) {
            const io = req.app.get('io');
            if (io) {
                io.to(`student:${room}:${studentId}`).emit('session_released', {
                    message: 'Giám thị đã giải phóng phiên thi. Bạn có thể đăng nhập lại.'
                });
            }
            await StudentSession.deleteOne({ room_code: room, student_id: studentId });
            if (io) io.to(`room:${room}:admins`).emit('update_students_list');
            return res.json({ success: true, released: true, student_id: studentId });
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
router.get('/accounts', requireAuth(['proctor']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const accounts = await Account.find({ room_code: room, role: 'student' })
            .select('-password_hash')
            .sort({ student_id: 1 })
            .lean();
        res.json({ success: true, accounts });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.post('/accounts', requireAuth(['proctor']), async (req, res) => {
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

        // Một SBD không được trùng giữa 2 phòng CÙNG đang hoạt động (bản ghi ở phòng đã đóng thì bỏ qua).
        const sameId = await Account.find({ student_id: studentId, role: 'student' }).select('room_code').lean();
        const otherRooms = sameId.map((a) => a.room_code).filter((r) => r && r !== room);
        if (otherRooms.length) {
            const active = await Room.find({ room_code: { $in: otherRooms }, active: { $ne: false } })
                .select('room_code venue_name room_number').lean();
            if (active.length) {
                const r = active[0];
                return res.status(409).json({
                    success: false,
                    message: `SBD ${studentId} đã được dùng ở ${r.venue_name || r.room_code} · Phòng ${r.room_number || r.room_code}. Mỗi SBD chỉ thuộc 1 phòng đang hoạt động.`
                });
            }
        }

        const created = await Account.findOneAndUpdate(
            { room_code: room, student_id: studentId, role: 'student' },
            {
                room_code: room,
                role: 'student',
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

router.delete('/accounts/:student_id', requireAuth(['proctor']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const studentId = String(req.params.student_id || '').trim().toUpperCase();
        await Account.deleteOne({ room_code: room, student_id: studentId, role: 'student' });
        res.json({ success: true, message: `Đã xóa tài khoản ${studentId}!` });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Xuất file báo cáo Excel (.xlsx) nội bộ bằng ExcelJS
router.get('/export-excel', requireAuth(['proctor']), async (req, res) => {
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
router.post('/reset-excel', requireAuth(['proctor']), async (req, res) => {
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
router.post('/reset-data', requireAuth(['proctor']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        // Thí sinh đang thực sự trong phòng thi KHÔNG bị xóa khỏi danh sách.
        const liveIds = getLiveStudentIds(room);
        const sessions = await StudentSession.find({ room_code: room }).lean();
        const kept = [];
        const removed = [];
        for (const session of sessions) {
            if (liveIds.has(session.student_id)) {
                kept.push(session.student_id);
                await StudentSession.updateOne(
                    { _id: session._id },
                    {
                        $set: {
                            violation_count: 0,
                            next_lock_threshold: env.AUTO_LOCK_THRESHOLD,
                            is_locked: false,
                            lock_reason: '',
                            status: session.status === 'submitted' ? 'submitted' : 'active'
                        }
                    }
                );
            } else {
                removed.push(session.student_id);
                await StudentSession.deleteOne({ _id: session._id });
            }
        }
        await ViolationLog.deleteMany({ room_code: room });
        deleteRoomSnapshots(room);

        const io = req.app.get('io');
        if (io) {
            io.to(`room:${room}:admins`).emit('data_reset_success', { room_code: room, kept });
            io.to(`room:${room}:admins`).emit('update_students_list');
        }

        res.json({
            success: true,
            kept,
            removed,
            message: `Đã reset dữ liệu phòng ${room}! Giữ lại ${kept.length} thí sinh đang trong phòng thi.`
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Phục vụ ảnh snapshot .jpg trên ổ đĩa có kiểm tra token Admin
router.get('/snapshots/:filename', requireAuth(['proctor']), (req, res) => {
    const filePath = getSnapshotFilePath(req.params.filename);
    if (!filePath) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy ảnh bằng chứng!' });
    }
    return res.sendFile(filePath);
});

module.exports = router;
