const express = require('express');
const env = require('../config/env');
const Account = require('../models/Account');
const { verifyPassword, signToken } = require('../utils/auth');

const router = express.Router();

router.post('/student/auth', async (req, res) => {
    try {
        const { student_id, password, room_code } = req.body;
        const room = (room_code || env.ROOM_CODE).trim().toUpperCase();
        const sbd = (student_id || '').trim().toUpperCase();
        const pass = password || '';

        if (!sbd || !pass) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng nhập đầy đủ SBD và mật khẩu!'
            });
        }

        const account = await Account.findOne({ room_code: room, student_id: sbd }).lean();
        if (!account) {
            return res.status(401).json({
                success: false,
                message: `SBD [${sbd}] không tồn tại trong ${room}! Không được phép vào phòng thi.`
            });
        }

        if (!verifyPassword(pass, account.password_hash)) {
            return res.status(401).json({
                success: false,
                message: 'Sai mật khẩu thí sinh! Không được phép vào phòng thi.'
            });
        }

        const studentProfile = {
            room_code: room,
            student_id: account.student_id,
            student_name: account.student_name,
            student_class: account.student_class,
            student_school: account.student_school
        };

        const token = signToken({ role: 'student', ...studentProfile });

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

router.post('/admin/login', (req, res) => {
    const { username, password, room_code } = req.body;
    const room = (room_code || env.ROOM_CODE).trim().toUpperCase();

    if ((username || '').trim() === env.ADMIN_USER && (password || '') === env.ADMIN_PASS) {
        const token = signToken({
            role: 'admin',
            username: env.ADMIN_USER,
            room_code: room
        });
        return res.json({
            success: true,
            token,
            username: env.ADMIN_USER,
            room_code: room,
            message: 'Đăng nhập Giám thị thành công!'
        });
    }

    return res.status(401).json({
        success: false,
        message: 'Sai tên đăng nhập hoặc mật khẩu Giám thị!'
    });
});

module.exports = router;
