const { verifyToken } = require('../utils/auth');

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
    return (req, res, next) => {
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
        req.user = decoded;
        return next();
    };
}

module.exports = {
    extractToken,
    requireAuth
};
