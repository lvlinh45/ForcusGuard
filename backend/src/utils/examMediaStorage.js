const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');

// Ảnh/đồ thị tách ra từ đề thi (docx/pdf) được lưu riêng, không nằm trong MongoDB.
const MEDIA_DIR = path.resolve(env.UPLOAD_DIR, '..', 'exam-media');

function ensureMediaDir() {
    if (!fs.existsSync(MEDIA_DIR)) {
        fs.mkdirSync(MEDIA_DIR, { recursive: true });
    }
}

function extFromMime(mime = '') {
    if (/png/i.test(mime)) return 'png';
    if (/gif/i.test(mime)) return 'gif';
    if (/svg/i.test(mime)) return 'svg';
    if (/bmp/i.test(mime)) return 'bmp';
    return 'jpg';
}

/**
 * Lưu 1 buffer ảnh của đề thi, trả về URL tương đối để nhúng vào HTML câu hỏi.
 */
function saveExamMedia(buffer, mimeOrExt, roomCode = 'ROOM') {
    if (!buffer || !buffer.length) return null;
    if (buffer.length > 8 * 1024 * 1024) return null;
    ensureMediaDir();
    const ext = String(mimeOrExt || '').includes('/') ? extFromMime(mimeOrExt) : String(mimeOrExt || 'jpg').replace(/^\./, '');
    const safeRoom = String(roomCode || 'ROOM').replace(/[^a-zA-Z0-9_-]/g, '_').toUpperCase();
    const hash = crypto.createHash('sha1').update(buffer).digest('hex').slice(0, 12);
    const filename = `${safeRoom}_${hash}.${ext}`;
    const fullPath = path.join(MEDIA_DIR, filename);
    if (!fs.existsSync(fullPath)) {
        fs.writeFileSync(fullPath, buffer);
    }
    return { filename, url: `/api/exam-media/${filename}` };
}

/**
 * Chuyển mọi ảnh dạng data-URI trong 1 khối HTML thành file thật + URL tĩnh.
 * Giữ nguyên thẻ <img> nên hình vẽ/hình học trong đề không bị mất hay mờ.
 */
function extractDataUriImages(html, roomCode) {
    let saved = 0;
    const output = String(html || '').replace(
        /<img\b[^>]*src\s*=\s*["']data:image\/([a-zA-Z+]+);base64,([A-Za-z0-9+/=\s]+)["'][^>]*>/gi,
        (match, subtype, b64) => {
            try {
                const buffer = Buffer.from(b64.replace(/\s+/g, ''), 'base64');
                const media = saveExamMedia(buffer, subtype, roomCode);
                if (!media) return match;
                saved += 1;
                const attrs = match.replace(/src\s*=\s*["']data:[^"']*["']/i, `src="${media.url}"`);
                return attrs;
            } catch {
                return match;
            }
        }
    );
    return { html: output, saved };
}

function getExamMediaFilePath(filename) {
    const cleanName = path.basename(String(filename || ''));
    if (!/^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|gif|svg|bmp)$/i.test(cleanName)) return null;
    const fullPath = path.resolve(MEDIA_DIR, cleanName);
    return fs.existsSync(fullPath) ? fullPath : null;
}

module.exports = {
    ensureMediaDir,
    saveExamMedia,
    extractDataUriImages,
    getExamMediaFilePath,
    MEDIA_DIR
};
