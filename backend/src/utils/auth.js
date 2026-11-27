const crypto = require('crypto');
const env = require('../config/env');

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derivedKey = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derivedKey}`;
}

function verifyPassword(password, storedHash) {
    if (!storedHash || !storedHash.includes(':')) return false;
    const [salt, originalHex] = storedHash.split(':');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    const originalBuf = Buffer.from(originalHex, 'hex');
    if (derivedBuf.length !== originalBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

function base64UrlEncode(obj) {
    return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

function signToken(payload, expiresInSeconds = 12 * 60 * 60) {
    const header = base64UrlEncode({ alg: 'HS256', typ: 'JWT' });
    const body = base64UrlEncode({
        ...payload,
        exp: Math.floor(Date.now() / 1000) + expiresInSeconds
    });
    const signature = crypto
        .createHmac('sha256', env.AUTH_SECRET)
        .update(`${header}.${body}`)
        .digest('base64url');
    return `${header}.${body}.${signature}`;
}

function verifyToken(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [header, body, signature] = parts;
    const expectedSig = crypto
        .createHmac('sha256', env.AUTH_SECRET)
        .update(`${header}.${body}`)
        .digest('base64url');

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
    }

    try {
        const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
            return null;
        }
        return decoded;
    } catch {
        return null;
    }
}

module.exports = {
    hashPassword,
    verifyPassword,
    signToken,
    verifyToken
};
