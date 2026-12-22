const { verifyToken } = require('../utils/auth');
const env = require('../config/env');
const Room = require('../models/Room');

function extractToken(req) {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
        return authHeader.slice(7).trim();
    }
    if (req.query && typeof req.query.token === 'string') {
        return req.query.token.trim();
    }
    return '';
}

function requireAuth(allowedRoles = []) {
    return async (req, res, next) => {
        const token = extractToken(req);
        const decoded = verifyToken(token);
        if (!decoded) {
            return res.status(401).json({
                success: false,
                message: 'Phiên đăng nhập hết hạn hoặc chưa xác thực!'
            });
        }
        if (allowedRoles.length > 0 && !allowedRoles.includes(decoded.role)) {
            return res.status(403).json({
                success: false,
                message: 'Bạn không có quyền thực hiện thao tác này!'
            });
        }
        // Mọi phòng chạy chung 1 tiến trình: token mang room_code, dữ liệu tách theo phòng.
        // Phòng đã bị xóa (active=false) thì từ chối ngay.
        if (decoded.room_code && decoded.role !== 'admin') {
            try {
                const roomDoc = await Room.findOne({ room_code: decoded.room_code }).select('active').lean();
                if (roomDoc && roomDoc.active === false) {
                    return res.status(403).json({
                        success: false,
                        message: `Phòng ${decoded.room_code} đã ngừng hoạt động!`
                    });
                }
            } catch { /* lỗi DB tạm thời: để route xử lý */ }
        }
        req.user = decoded;
        return next();
    };
}

module.exports = {
    extractToken,
    requireAuth
};
