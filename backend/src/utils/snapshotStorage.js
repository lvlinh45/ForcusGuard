const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');

function ensureUploadDir() {
    if (!fs.existsSync(env.UPLOAD_DIR)) {
        fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });
    }
}

/**
 * Decodes a data:image/jpeg;base64 payload and stores it as a compact .jpg file on disk.
 * Keeps database documents lightweight (< 1KB) as recommended in the independent review.
 */
function saveSnapshotFromDataUrl(dataUrl, roomCode, studentId) {
    if (!dataUrl || typeof dataUrl !== 'string') return { filename: '', snapshotUrl: '' };

    const match = dataUrl.match(/^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) return { filename: '', snapshotUrl: '' };

    const buffer = Buffer.from(match[2], 'base64');
    // Guard against oversized payloads (max 600 KB)
    if (buffer.length === 0 || buffer.length > 600 * 1024) {
        return { filename: '', snapshotUrl: '' };
    }

    ensureUploadDir();
    const safeRoom = String(roomCode || 'ROOM').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeStudent = String(studentId || 'STU').replace(/[^a-zA-Z0-9_-]/g, '_');
    const uniqueSuffix = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const filename = `${safeRoom}_${safeStudent}_${uniqueSuffix}.jpg`;
    const filePath = path.join(env.UPLOAD_DIR, filename);

    fs.writeFileSync(filePath, buffer);
    return {
        filename,
        snapshotUrl: `/api/snapshots/${filename}`
    };
}

function getSnapshotFilePath(filename) {
    const cleanName = path.basename(String(filename || ''));
    if (!/^[a-zA-Z0-9_-]+\.jpg$/i.test(cleanName)) return null;
    const fullPath = path.resolve(env.UPLOAD_DIR, cleanName);
    return fs.existsSync(fullPath) ? fullPath : null;
}

function deleteRoomSnapshots(roomCode) {
    ensureUploadDir();
    const safeRoom = String(roomCode || 'ROOM').replace(/[^a-zA-Z0-9_-]/g, '_');
    const prefix = `${safeRoom}_`;
    const files = fs.readdirSync(env.UPLOAD_DIR);
    for (const file of files) {
        if (file.startsWith(prefix)) {
            try {
                fs.unlinkSync(path.join(env.UPLOAD_DIR, file));
            } catch {
                // ignore unlink race
            }
        }
    }
}

module.exports = {
    ensureUploadDir,
    saveSnapshotFromDataUrl,
    getSnapshotFilePath,
    deleteRoomSnapshots
};
