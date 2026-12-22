const express = require('express');
const env = require('../config/env');
const Account = require('../models/Account');
function roomLabel(venueName, roomCode, roomNumber) {
    const number = Number(roomNumber) || (String(roomCode || '').match(/(\d+)/)?.[1] || '');
    return `${(venueName || '').trim() || 'THPT Hải Lăng'} · Phòng ${number || roomCode || '—'}`;
}
const Room = require('../models/Room');
const StudentSession = require('../models/StudentSession');
const { requireAuth } = require('../middleware/authMiddleware');
const { verifyPassword, hashPassword, signToken } = require('../utils/auth');
const { getVietnamTimeString } = require('../utils/time');

const router = express.Router();

router.post('/student/auth', async (req, res) => {
    try {
        const { student_id, password } = req.body;
        const sbd = (student_id || '').trim().toUpperCase();
        const pass = password || '';

        if (!sbd || !pass) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng nhập đầy đủ SBD và mật khẩu!'
            });
        }

        // Thí sinh tự vào đúng phòng theo tài khoản được gán nhãn (không chọn phòng).
        // Một SBD có thể còn bản ghi cũ ở phòng đã ngừng hoạt động -> luôn ưu tiên phòng đang hoạt động.
        const candidates = await Account.find({ student_id: sbd, role: 'student' })
            .sort({ createdAt: -1 }).lean();
        if (!candidates.length) {
            return res.status(401).json({
                success: false,
                message: `SBD [${sbd}] không tồn tại! Không được phép vào phòng thi.`
            });
        }
        const activeRooms = await Room.find({
            room_code: { $in: candidates.map((a) => a.room_code) },
            active: { $ne: false }
        }).select('room_code venue_name room_number').lean();
        const activeMap = new Map(activeRooms.map((r) => [r.room_code, r]));
        const account = candidates.find((a) => activeMap.has(a.room_code)) || candidates[0];
        const roomDoc = activeMap.get(account.room_code)
            || await Room.findOne({ room_code: account.room_code }).lean();
        if (!activeMap.has(account.room_code)) {
            return res.status(403).json({
                success: false,
                message: `Phòng ${account.room_code} đã ngừng hoạt động! Liên hệ giám thị phòng đang hoạt động để được hỗ trợ.`
            });
        }
        const room = account.room_code;

        if (!verifyPassword(pass, account.password_hash)) {
            return res.status(401).json({
                success: false,
                message: 'Sai mật khẩu thí sinh! Không được phép vào phòng thi.'
            });
        }

        const label = roomLabel(roomDoc?.venue_name, room, roomDoc?.room_number);
        const studentProfile = {
            room_code: room,
            room_label: label,
            venue_name: roomDoc?.venue_name || '',
            room_number: roomDoc?.room_number || 0,
            student_id: account.student_id,
            student_name: account.student_name,
            student_class: account.student_class,
            student_school: account.student_school
        };

        const token = signToken({ role: 'student', ...studentProfile });

        // Đồng bộ phiên ngay khi đăng nhập (không đợi socket join) để admin thấy thí sinh vào phòng.
        // Phiên bị đánh dấu 'submitted' nhưng chưa có giờ nộp thực tế là dữ liệu cũ -> trả về 'active'.
        const existingSession = await StudentSession.findOne({ room_code: room, student_id: sbd }).lean();
        const staleSubmitted = existingSession?.status === 'submitted' && !existingSession?.exam_result?.submitted_at;
        const sessionUpdate = {
            room_code: room,
            student_id: sbd,
            student_name: account.student_name,
            student_class: account.student_class || '',
            student_school: account.student_school || '',
            login_time: getVietnamTimeString(),
            last_heartbeat_at: new Date()
        };
        if (staleSubmitted) {
            // Chưa nộp thật -> không giữ trạng thái "đã nộp bài"
            Object.assign(sessionUpdate, {
                status: 'active',
                is_locked: false,
                lock_reason: ''
            });
        } else if (existingSession?.is_locked) {
            sessionUpdate.status = 'locked';
        } else if (existingSession?.status === 'submitted') {
            sessionUpdate.status = 'submitted';
        } else {
            sessionUpdate.status = 'active';
        }

        await StudentSession.findOneAndUpdate(
            { room_code: room, student_id: sbd },
            { $set: sessionUpdate },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );

        const io = req.app.get('io');
        if (io) {
            io.to(`room:${room}:admins`).emit('update_students_list');
        }

        return res.json({
            success: true,
            message: 'Đăng nhập thành công!',
            token,
            student: studentProfile
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// Khôi phục trạng thái phiên khi thí sinh tải lại trang (giữ đăng nhập + bài đang làm)
router.get('/student/session', requireAuth(['student']), async (req, res) => {
    try {
        const room = String(req.user.room_code || '').trim().toUpperCase();
        const studentId = String(req.user.student_id || '').trim().toUpperCase();
        const session = await StudentSession.findOne({ room_code: room, student_id: studentId }).lean();

        if (!session) {
            return res.json({
                success: true,
                student: { room_code: room, room_label: req.user.room_label || room, student_id: studentId, student_name: req.user.student_name, student_class: req.user.student_class, student_school: req.user.student_school },
                status: 'active',
                is_locked: false,
                lock_reason: '',
                has_submitted: false,
                exam_result: null
            });
        }

        const hasSubmitted = session.status === 'submitted' && Boolean(session.exam_result?.submitted_at);
        return res.json({
            success: true,
            student: { room_code: room, room_label: req.user.room_label || room, student_id: session.student_id, student_name: session.student_name, student_class: session.student_class, student_school: session.student_school },
            status: hasSubmitted ? 'submitted' : (session.is_locked ? 'locked' : session.status),
            is_locked: Boolean(session.is_locked),
            lock_reason: session.lock_reason || '',
            has_submitted: hasSubmitted,
            exam_result: hasSubmitted ? session.exam_result : null
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

router.post('/admin/login', async (req, res) => {
    try {
        const { username, password } = req.body || {};
        const user = String(username || '').trim();
        const pass = String(password || '');
        // Cùng một cổng đăng nhập cho quản trị viên và giám thị: điền tên đăng nhập + mật khẩu.
        // Vai trò và phòng được server quyết định từ tài khoản, không do client gửi.
        // Cùng username có thể còn bản ghi ở phòng cũ đã ngừng hoạt động -> ưu tiên phòng đang hoạt động.
        const staffCandidates = await Account.find({ username: user, role: { $in: ['admin', 'proctor'] } })
            .sort({ createdAt: -1 }).lean();
        const staffRooms = await Room.find({
            room_code: { $in: staffCandidates.map((a) => a.room_code) },
            active: { $ne: false }
        }).select('room_code').lean();
        const staffActive = new Set(staffRooms.map((r) => r.room_code));
        const account = staffCandidates.find((a) => staffActive.has(a.room_code)) || staffCandidates[0] || null;
        const validDb = account && verifyPassword(pass, account.password_hash);
        const validEnv = user === env.ADMIN_USER && pass === env.ADMIN_PASS;

        if (!validDb && !validEnv) {
            return res.status(401).json({
                success: false,
                message: 'Sai tên đăng nhập hoặc mật khẩu!'
            });
        }

        const role = validEnv ? 'admin' : (account?.role === 'proctor' ? 'proctor' : 'admin');
        const room = validEnv ? env.ROOM_CODE : account.room_code;
        const roomDoc = validEnv ? null : await Room.findOne({ room_code: room }).lean();
        if (roomDoc && roomDoc.active === false) {
            return res.status(403).json({ success: false, message: `Phòng ${room} đã ngừng hoạt động!` });
        }
        const displayName = account?.student_name || user;
        const label = role === 'admin'
            ? 'Quản trị viên'
            : roomLabel(roomDoc?.venue_name, room, roomDoc?.room_number);
        const token = signToken({
            role, username: user, display_name: displayName, room_code: room, room_label: label,
            ...(role === 'proctor' ? { account_room: room } : {})
        });
        return res.json({
            success: true,
            token,
            role,
            username: user,
            display_name: displayName,
            room_code: room,
            room_label: label,
            message: role === 'proctor' ? 'Đăng nhập Giám thị thành công!' : 'Đăng nhập Quản trị viên thành công!'
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// Tạo tài khoản giám thị cho CHÍNH phòng này (không thể tạo cho phòng khác)
router.post('/admin/accounts', requireAuth(['admin']), async (req, res) => {
    try {
        const username = String(req.body.username || '').trim();
        const password = String(req.body.password || '');
        const displayName = String(req.body.display_name || username).trim();
        const accountRole = req.body.role === 'admin' ? 'admin' : 'proctor';
        if (!username || password.length < 3) {
            return res.status(400).json({ success: false, message: 'Cần username và mật khẩu ≥ 3 ký tự.' });
        }
        // Giám thị phải gắn với 1 phòng đang hoạt động (nhãn: trường + phòng giám sát).
        let room = String(req.body.room_code || '').trim().toUpperCase();
        if (accountRole === 'proctor') {
            if (!room) return res.status(400).json({ success: false, message: 'Chọn phòng giám sát cho tài khoản giám thị.' });
            const roomDoc = await Room.findOne({ room_code: room, active: { $ne: false } }).lean();
            if (!roomDoc) return res.status(400).json({ success: false, message: `Phòng ${room} không tồn tại hoặc đã ngừng hoạt động.` });
        } else {
            room = room || String(env.ROOM_CODE || 'MASTER').trim().toUpperCase();
        }
        const exists = await Account.findOne({ username, role: { $in: ['admin', 'proctor'] } });
        if (exists) {
            if (!password) return res.status(409).json({ success: false, message: 'Tên đăng nhập đã tồn tại.' });
            exists.password_hash = hashPassword(password);
            exists.student_name = displayName;
            exists.role = accountRole;
            if (accountRole === 'proctor') exists.room_code = room;
            await exists.save();
            return res.json({ success: true, role: accountRole, room_code: exists.room_code, message: `Đã cập nhật ${accountRole === 'admin' ? 'quản trị viên' : 'giám thị'} ${username}${accountRole === 'proctor' ? ' · phòng giám sát ' + exists.room_code : ''}.` });
        }
        await Account.create({
            room_code: room,
            role: accountRole,
            username,
            // student_id phải khác rỗng và duy nhất (index cũ room_code+student_id)
            student_id: `ADM${Date.now().toString(36).toUpperCase()}`,
            student_name: displayName,
            password_hash: hashPassword(password),
            created_at: new Date().toISOString()
        });
        res.json({ success: true, role: accountRole, room_code: room, message: `Đã tạo tài khoản ${accountRole === 'admin' ? 'quản trị viên' : 'giám thị'} ${username}${accountRole === 'proctor' ? ' cho phòng giám sát ' + room : ''}.` });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Xóa tài khoản quản trị viên/giám thị (không xóa tài khoản admin mặc định trong .env)
router.delete('/admin/accounts/:username', requireAuth(['admin']), async (req, res) => {
    try {
        const username = String(req.params.username || '').trim();
        if (!username) return res.status(400).json({ success: false, message: 'Thiếu tên đăng nhập.' });
        if (username === env.ADMIN_USER) {
            return res.status(400).json({ success: false, message: 'Không thể xóa tài khoản quản trị mặc định.' });
        }
        const r = await Account.deleteOne({ username, role: { $in: ['admin', 'proctor'] } });
        res.json({ success: true, removed: r.deletedCount });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Danh sách giám thị của phòng hiện tại
router.get('/admin/accounts', requireAuth(['admin']), async (_req, res) => {
    try {
        const docs = await Account.find({ role: { $in: ['admin', 'proctor'] } })
            .select('username student_name role room_code created_at')
            .lean();
        const rooms = await Room.find({ room_code: { $in: docs.filter((d) => d.role === 'proctor').map((d) => d.room_code) } })
            .select('room_code venue_name room_number').lean();
        const map = new Map(rooms.map((r) => [r.room_code, r]));
        res.json({
            success: true,
            accounts: docs.map((d) => ({
                ...d,
                room_label: d.role === 'admin' ? 'Quản trị viên' : roomLabel(map.get(d.room_code)?.venue_name, d.room_code, map.get(d.room_code)?.room_number)
            }))
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

module.exports = router;
