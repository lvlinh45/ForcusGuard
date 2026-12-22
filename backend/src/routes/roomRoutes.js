const express = require('express');
const os = require('os');
const env = require('../config/env');
const Room = require('../models/Room');
const Account = require('../models/Account');
const QuestionBank = require('../models/QuestionBank');
const StudentSession = require('../models/StudentSession');
const ViolationLog = require('../models/ViolationLog');
const { requireAuth } = require('../middleware/authMiddleware');
const { getVietnamTimeString } = require('../utils/time');
const { deleteRoomSnapshots } = require('../utils/snapshotStorage');

const router = express.Router();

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

async function listActiveRooms() {
    return Room.find({ active: { $ne: false } }).sort({ venue_name: 1, room_number: 1, room_code: 1 }).lean();
}

/** Chuẩn hoá tên địa điểm để so trùng (không phân biệt hoa thường/dấu cách). */
function normalizeVenue(name) {
    return String(name || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
        .toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Mã phòng duy nhất: PHONG< số >, nếu trùng thì thêm slug địa điểm rồi hậu tố. */
async function makeUniqueRoomCode(roomNumber, venueName) {
    const slug = normalizeVenue(venueName).replace(/[^a-z0-9]+/g, '').slice(0, 10).toUpperCase();
    const base = `PHONG${roomNumber}${slug ? '-' + slug : ''}`.slice(0, 20);
    let code = base;
    let i = 2;
    while (await Room.exists({ room_code: code })) {
        code = `${base.slice(0, 20 - String(i).length - 1)}-${i}`;
        i++;
    }
    return code;
}

router.get('/health', (_req, res) => {
    res.json({ ok: true, room_code: env.ROOM_CODE });
});

// Thông tin phòng: dùng chung cho cả hệ thống (nhiều phòng chạy song song).
router.get('/room-info', async (req, res) => {
    try {
        const rooms = await listActiveRooms();
        const requestedRoom = String(req.query.room || env.ROOM_CODE).trim().toUpperCase();
        const roomDoc = rooms.find((r) => r.room_code === requestedRoom) || rooms[0] || null;
        res.json({
            room_code: roomDoc?.room_code || '',
            venue_name: roomDoc?.venue_name || '',
            room_number: roomDoc?.room_number || 0,
            default_room: roomDoc?.room_code || '',
            rooms: rooms.map((r) => ({
                room_code: r.room_code,
                venue_name: r.venue_name || '',
                room_number: r.room_number || 0
            })),
            available_rooms: rooms.map((r) => r.room_code),
            port: env.PORT,
            auto_lock_threshold: env.AUTO_LOCK_THRESHOLD,
            heartbeat_timeout_ms: env.HEARTBEAT_TIMEOUT_MS,
            lan_ips: getLanIps()
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Danh sách phòng đang hoạt động
router.get('/rooms', requireAuth(['admin']), async (_req, res) => {
    try {
        const rooms = await listActiveRooms();
        res.json({
            success: true,
            rooms: rooms.map((r) => ({
                room_code: r.room_code, venue_name: r.venue_name || '',
                room_number: r.room_number || 0, created_at: r.created_at || ''
            })),
            available_rooms: rooms.map((r) => r.room_code)
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Tạo/mở phòng thi (chỉ Quản trị viên) — nhiều phòng chạy song song.
// Số phòng được phép trùng giữa các địa điểm khác nhau, nhưng cùng một địa điểm
// không thể có 2 phòng cùng số (VD: Hải Lăng · Phòng 1 là duy nhất).
router.post('/rooms', requireAuth(['admin']), async (req, res) => {
    try {
        const venueName = String(req.body.venue_name || '').trim();
        const roomNumber = Math.max(0, Math.floor(Number(req.body.room_number) || 0));
        let requested = String(req.body.room_code || '').trim().toUpperCase();

        if (!venueName) {
            return res.status(400).json({ success: false, message: 'Nhập tên trường / địa điểm thi.' });
        }
        if (!roomNumber) {
            return res.status(400).json({ success: false, message: 'Nhập số phòng (VD: 3).' });
        }
        if (requested) {
            if (!/^[A-Z0-9_-]{2,24}$/.test(requested)) {
                return res.status(400).json({ success: false, message: 'Mã phòng 2–24 ký tự A-Z, 0-9, _ hoặc -.' });
            }
        } else {
            requested = await makeUniqueRoomCode(roomNumber, venueName);
        }

        // Không cho trùng địa điểm + số phòng (số phòng vẫn có thể trùng ở địa điểm khác).
        const activeRooms = await Room.find({ active: { $ne: false }, room_number: roomNumber })
            .select('room_code venue_name room_number').lean();
        const clash = activeRooms.find((r) => r.room_code !== requested
            && normalizeVenue(r.venue_name) === normalizeVenue(venueName));
        if (clash) {
            return res.status(409).json({
                success: false,
                message: `Địa điểm “${venueName}” đã có Phòng ${roomNumber} (mã ${clash.room_code}). Số phòng chỉ được trùng khi khác địa điểm.`
            });
        }

        await Room.updateOne(
            { room_code: requested },
            {
                $set: { venue_name: venueName, room_number: roomNumber, active: true },
                $setOnInsert: { room_code: requested, created_at: getVietnamTimeString() }
            },
            { upsert: true }
        );
        const rooms = await listActiveRooms();
        return res.json({
            success: true,
            room_code: requested,
            available_rooms: rooms.map((r) => r.room_code),
            message: `Đã mở phòng thi ${venueName} · Phòng ${roomNumber} (${requested})!`
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// Ngừng hoạt động phòng: chặn đăng nhập ngay, đóng phiên đang chạy, giữ dữ liệu để đối soát.
router.delete('/rooms/:room_code', requireAuth(['admin']), async (req, res) => {
    try {
        const roomCode = String(req.params.room_code || '').trim().toUpperCase();
        if (!roomCode) return res.status(400).json({ success: false, message: 'Thiếu mã phòng.' });

        await Room.updateOne(
            { room_code: roomCode },
            { $set: { active: false, closed_at: getVietnamTimeString() } }
        );
        const sessions = await StudentSession.find({ room_code: roomCode }).select('student_id').lean();
        await StudentSession.deleteMany({ room_code: roomCode });

        const io = req.app.get('io');
        if (io) {
            io.to(`room:${roomCode}:admins`).emit('room_closed', { room_code: roomCode });
            for (const s of sessions) {
                io.to(`student:${roomCode}:${s.student_id}`).emit('session_released', {
                    message: `Phòng ${roomCode} đã ngừng hoạt động.`
                });
            }
            io.to(`room:${roomCode}:admins`).emit('update_students_list');
        }

        const rooms = await listActiveRooms();
        return res.json({
            success: true,
            available_rooms: rooms.map((r) => r.room_code),
            message: `Đã ngừng hoạt động phòng ${roomCode}. Tài khoản của phòng không thể đăng nhập được nữa.`
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

module.exports = router;
