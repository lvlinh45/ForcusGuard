const env = require('../config/env');
const StudentSession = require('../models/StudentSession');
const ViolationLog = require('../models/ViolationLog');
const { verifyToken } = require('../utils/auth');
const { getVietnamTimeString } = require('../utils/time');
const { saveSnapshotFromDataUrl } = require('../utils/snapshotStorage');

/**
 * Tracks live student sockets for heartbeat monitoring (5s interval).
 * Key: `${room_code}:${student_id}` -> { room_code, student_id, student_name, lastHeartbeatAt, lastFrameCount, staleTicks, alerted }
 */
const liveMonitors = new Map();

function monitorKey(roomCode, studentId) {
    return `${roomCode}:${studentId}`;
}

async function recordViolationAndNotify(io, payload) {
    const room = (payload.room_code || env.ROOM_CODE).trim().toUpperCase();
    const studentId = String(payload.student_id || '').trim().toUpperCase();
    const vnTimestamp = getVietnamTimeString();

    const { filename, snapshotUrl } = saveSnapshotFromDataUrl(payload.snapshot, room, studentId);

    const logDoc = await ViolationLog.create({
        room_code: room,
        student_id: studentId,
        student_name: payload.student_name || studentId,
        violation_type: payload.violation_type,
        details: payload.details || '',
        snapshot_filename: filename,
        snapshot_url: snapshotUrl,
        metrics: payload.metrics || {},
        timestamp: vnTimestamp
    });

    const logEntry = logDoc.toObject();
    io.to(`room:${room}:admins`).emit('new_violation_alert', logEntry);
    io.to(`student:${room}:${studentId}:watchers`).emit('personal_violation_alert', logEntry);

    const updatedSession = await StudentSession.findOneAndUpdate(
        { room_code: room, student_id: studentId },
        { $inc: { violation_count: 1 } },
        { new: true }
    );

    const lockThreshold = updatedSession?.next_lock_threshold || env.AUTO_LOCK_THRESHOLD;
    if (
        updatedSession &&
        !updatedSession.is_locked &&
        updatedSession.status !== 'submitted' &&
        updatedSession.violation_count >= lockThreshold
    ) {
        updatedSession.is_locked = true;
        updatedSession.status = 'locked';
        updatedSession.lock_reason = `Tự động khóa do đạt ${updatedSession.violation_count} lần vi phạm.`;
        await updatedSession.save();

        io.to(`student:${room}:${studentId}`).emit('force_lock_screen', {
            reason: updatedSession.lock_reason
        });
    }

    io.to(`room:${room}:admins`).emit('update_students_list');
    return logEntry;
}

function registerSocketHandlers(io) {
    // Socket authentication middleware
    io.use((socket, next) => {
        const token = socket.handshake.auth?.token || socket.handshake.query?.token;
        const decoded = verifyToken(token);
        if (!decoded) {
            return next(new Error('Unauthorized socket connection'));
        }
        socket.user = decoded;
        return next();
    });

    io.on('connection', (socket) => {
        const user = socket.user;

        socket.on('join_session', async (data = {}) => {
            const room = (data.room_code || user.room_code || env.ROOM_CODE).trim().toUpperCase();

            if (user.role === 'admin') {
                socket.join(`room:${room}:admins`);
                if (data.watch_student_id) {
                    const targetId = String(data.watch_student_id).trim().toUpperCase();
                    socket.join(`student:${room}:${targetId}:watchers`);
                }
                return;
            }

            if (user.role === 'student' && user.student_id) {
                const studentId = user.student_id;
                socket.join(`student:${room}:${studentId}`);
                const vnNow = getVietnamTimeString();

                const existing = await StudentSession.findOne({ room_code: room, student_id: studentId });
                const session = await StudentSession.findOneAndUpdate(
                    { room_code: room, student_id: studentId },
                    {
                        room_code: room,
                        student_id: studentId,
                        student_name: user.student_name,
                        student_class: user.student_class,
                        student_school: user.student_school,
                        login_time: vnNow,
                        last_heartbeat_at: new Date(),
                        ai_active: true,
                        camera_active: true,
                        status: existing?.is_locked ? 'locked' : (existing?.status === 'submitted' ? 'submitted' : 'active')
                    },
                    { upsert: true, new: true }
                );

                liveMonitors.set(monitorKey(room, studentId), {
                    room_code: room,
                    student_id: studentId,
                    student_name: `${user.student_name} (${user.student_class || ''})`.trim(),
                    lastHeartbeatAt: Date.now(),
                    lastFrameCount: session.frame_count || 0,
                    staleTicks: 0,
                    alerted: false
                });

                if (session.is_locked) {
                    socket.emit('force_lock_screen', { reason: session.lock_reason });
                }

                io.to(`room:${room}:admins`).emit('update_students_list');
            }
        });

        // Tín hiệu Heartbeat mỗi 5 giây để chống đóng băng JS qua DevTools (F12) hoặc tắt camera
        socket.on('student_heartbeat', async (data = {}) => {
            if (user.role !== 'student' || !user.student_id) return;
            const room = (user.room_code || env.ROOM_CODE).trim().toUpperCase();
            const studentId = user.student_id;
            const key = monitorKey(room, studentId);
            const currentFrameCount = Number(data.frame_count || 0);
            const cameraActive = Boolean(data.camera_active);
            const aiActive = Boolean(data.ai_active);

            const entry = liveMonitors.get(key) || {
                room_code: room,
                student_id: studentId,
                student_name: `${user.student_name} (${user.student_class || ''})`.trim(),
                lastHeartbeatAt: Date.now(),
                lastFrameCount: 0,
                staleTicks: 0,
                alerted: false
            };

            const framesAdvanced = currentFrameCount > entry.lastFrameCount;
            entry.lastHeartbeatAt = Date.now();
            entry.lastFrameCount = currentFrameCount;
            entry.staleTicks = (cameraActive && aiActive && framesAdvanced) ? 0 : entry.staleTicks + 1;

            if (cameraActive && aiActive && framesAdvanced) {
                if (entry.alerted) {
                    entry.alerted = false;
                    await StudentSession.updateOne(
                        { room_code: room, student_id: studentId, status: 'heartbeat_lost' },
                        { $set: { status: 'active' } }
                    );
                    io.to(`room:${room}:admins`).emit('update_students_list');
                }
            }

            liveMonitors.set(key, entry);

            await StudentSession.updateOne(
                { room_code: room, student_id: studentId },
                {
                    $set: {
                        last_heartbeat_at: new Date(),
                        ai_active: aiActive,
                        camera_active: cameraActive,
                        frame_count: currentFrameCount
                    }
                }
            );
        });

        // Tiếp nhận cảnh báo vi phạm từ trình duyệt thí sinh
        socket.on('send_violation', async (data = {}) => {
            if (user.role !== 'student' || !user.student_id) return;
            try {
                const room = (user.room_code || env.ROOM_CODE).trim().toUpperCase();
                const session = await StudentSession.findOne({ room_code: room, student_id: user.student_id }).lean();
                if (session && session.status === 'submitted') return;

                await recordViolationAndNotify(io, {
                    room_code: room,
                    student_id: user.student_id,
                    student_name: `${user.student_name} (${user.student_class || ''})`.trim(),
                    violation_type: data.violation_type,
                    details: data.details,
                    snapshot: data.snapshot,
                    metrics: data.metrics
                });
            } catch (err) {
                console.error('❌ Lỗi xử lý send_violation:', err.message);
            }
        });

        socket.on('disconnect', () => {
            // Keep monitor entry briefly so heartbeat watchdog detects abrupt reload/kill if not submitted
        });
    });

    // Server-side watchdog mỗi 5 giây: phát hiện mất heartbeat hoặc đóng băng vòng lặp AI/camera
    setInterval(async () => {
        try {
            const now = Date.now();
            for (const [key, entry] of liveMonitors.entries()) {
                const session = await StudentSession.findOne({
                    room_code: entry.room_code,
                    student_id: entry.student_id
                }).lean();

                if (!session || session.status === 'submitted' || session.is_locked) {
                    liveMonitors.delete(key);
                    continue;
                }

                const timedOut = now - entry.lastHeartbeatAt > env.HEARTBEAT_TIMEOUT_MS;
                const frozenAi = entry.staleTicks >= 3; // ~15s không tăng frame hoặc camera tắt

                if ((timedOut || frozenAi) && !entry.alerted) {
                    entry.alerted = true;
                    await StudentSession.updateOne(
                        { room_code: entry.room_code, student_id: entry.student_id },
                        { $set: { status: 'heartbeat_lost' } }
                    );
                    await recordViolationAndNotify(io, {
                        room_code: entry.room_code,
                        student_id: entry.student_id,
                        student_name: entry.student_name,
                        violation_type: 'GIÁN ĐOẠN GIÁM SÁT (HEARTBEAT)',
                        details: timedOut
                            ? 'Mất tín hiệu Heartbeat quá 15 giây (nghi ngờ tắt tab, mất mạng hoặc đóng băng JS).'
                            : 'Camera hoặc vòng lặp AI MediaPipe không phản hồi trong 15 giây.'
                    });
                }
            }
        } catch (err) {
            console.error('❌ Lỗi heartbeat watchdog:', err.message);
        }
    }, 5000);
}

module.exports = { registerSocketHandlers };
