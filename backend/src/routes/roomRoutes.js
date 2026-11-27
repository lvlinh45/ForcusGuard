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

async function getAvailableRooms() {
    const docs = await Room.find().sort({ room_code: 1 }).select('room_code').lean();
    if (docs.length > 0) {
        return docs.map((d) => d.room_code);
    }
    return [env.ROOM_CODE];
}

router.get('/health', (_req, res) => {
    res.json({ ok: true, room_code: env.ROOM_CODE });
});

router.get('/room-info', async (req, res) => {
    try {
        const availableRooms = await getAvailableRooms();
        const requestedRoom = (req.query.room || availableRooms[0] || env.ROOM_CODE).trim().toUpperCase();

        res.json({
            room_code: requestedRoom,
            default_room: availableRooms.includes(env.ROOM_CODE) ? env.ROOM_CODE : availableRooms[0],
            available_rooms: availableRooms,
            port: env.PORT,
            auto_lock_threshold: env.AUTO_LOCK_THRESHOLD,
            heartbeat_timeout_ms: env.HEARTBEAT_TIMEOUT_MS,
            lan_ips: getLanIps()
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Tạo phòng thi mới (chỉ Admin)
router.post('/rooms', requireAuth(['admin']), async (req, res) => {
    try {
        const roomCode = String(req.body.room_code || '')
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9_-]/g, '');

        if (!roomCode) {
            return res.status(400).json({ success: false, message: 'Mã phòng thi không hợp lệ!' });
        }

        await Room.updateOne(
            { room_code: roomCode },
            { $setOnInsert: { room_code: roomCode, created_at: getVietnamTimeString() } },
            { upsert: true }
        );

        const availableRooms = await getAvailableRooms();
        return res.json({
            success: true,
            room_code: roomCode,
            available_rooms: availableRooms,
            message: `Đã tạo/mở phòng thi ${roomCode}!`
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

// Xóa phòng thi và toàn bộ dữ liệu liên quan (chỉ Admin)
router.delete('/rooms/:room_code', requireAuth(['admin']), async (req, res) => {
    try {
        const roomCode = String(req.params.room_code || '').trim().toUpperCase();
        if (!roomCode) {
            return res.status(400).json({ success: false, message: 'Thiếu mã phòng cần xóa!' });
        }

        const totalRooms = await Room.countDocuments();
        if (totalRooms <= 1) {
            return res.status(400).json({
                success: false,
                message: 'Không thể xóa phòng cuối cùng! Hệ thống cần ít nhất 1 phòng thi.'
            });
        }

        await Promise.all([
            Room.deleteOne({ room_code: roomCode }),
            Account.deleteMany({ room_code: roomCode }),
            QuestionBank.deleteMany({ room_code: roomCode }),
            StudentSession.deleteMany({ room_code: roomCode }),
            ViolationLog.deleteMany({ room_code: roomCode })
        ]);
        deleteRoomSnapshots(roomCode);

        const io = req.app.get('io');
        if (io) {
            io.to(`room:${roomCode}:admins`).emit('data_reset_success', { room_code: roomCode });
        }

        const availableRooms = await getAvailableRooms();
        return res.json({
            success: true,
            available_rooms: availableRooms,
            message: `Đã xóa hoàn toàn phòng thi ${roomCode} và dữ liệu liên quan!`
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
});

module.exports = router;
