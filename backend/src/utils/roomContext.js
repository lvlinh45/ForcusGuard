const Room = require('../models/Room');
const env = require('../config/env');

/** Phòng từ token: giám thị/thí sinh bị khóa vào đúng phòng của tài khoản. */
function tokenRoom(req) {
    const user = req.user || {};
    if ((user.role === 'proctor' || user.role === 'student') && user.room_code) {
        return String(user.room_code).trim().toUpperCase();
    }
    return '';
}

/**
 * Phòng cho request hiện tại:
 * - proctor/student: luôn là phòng trong token (bỏ qua tham số client gửi).
 * - admin: theo room/room_code được chọn, mặc định là phòng gốc env.ROOM_CODE.
 */
function resolveRoom(req, explicit) {
    const forced = tokenRoom(req);
    if (forced) return forced;
    const requested = explicit
        || (req && (req.query?.room || req.query?.room_code || req.body?.room_code));
    if (requested) return String(requested).trim().toUpperCase();
    return String(env.ROOM_CODE || 'MASTER').trim().toUpperCase();
}

/** Chặn thao tác khi phòng đã bị quản trị viên xóa. */
async function ensureRoomActive(room) {
    const doc = await Room.findOne({ room_code: room, active: { $ne: false } }).lean();
    return doc;
}

module.exports = { resolveRoom, tokenRoom, ensureRoomActive };
