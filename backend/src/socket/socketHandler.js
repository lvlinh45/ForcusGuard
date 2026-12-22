const mongoose = require('mongoose');
const env = require('../config/env');
const StudentSession = require('../models/StudentSession');
const ViolationLog = require('../models/ViolationLog');
const { verifyToken } = require('../utils/auth');
const QuestionBank = require('../models/QuestionBank');
const { getVietnamTimeString, vnStringToEpoch } = require('../utils/time');
const { saveSnapshotFromDataUrl } = require('../utils/snapshotStorage');

/**
 * Tracks live student sockets for heartbeat monitoring (5s interval).
 * Key: `${room_code}:${student_id}` -> { room_code, student_id, student_name, lastHeartbeatAt, lastFrameCount, staleTicks, alerted }
 */
const liveMonitors = new Map();

// Chưa tới giờ phát đề thì không ghi/gửi bất cứ vi phạm hay cảnh báo nào.
// Mỗi phòng có lịch riêng: cache theo phòng 1 giây để không truy cơ sở dữ liệu ở mỗi sự kiện.
const examOpenCache = new Map();
async function isExamOpenNow(roomCode) {
    const room = String(roomCode || '').trim().toUpperCase();
    const now = Date.now();
    const cached = examOpenCache.get(room);
    if (cached && now - cached.at < 1000) return cached.open;
    try {
        const bank = await QuestionBank.findOne({ room_code: room }).select('start_at').lean();
        const startMs = bank?.start_at ? vnStringToEpoch(bank.start_at) : null;
        const open = !startMs || now >= startMs;
        examOpenCache.set(room, { at: now, open });
        return open;
    } catch {
        return cached ? cached.open : true;
    }
}

function monitorKey(roomCode, studentId) {
    return `${roomCode}:${studentId}`;
}

async function recordViolationAndNotify(io, payload) {
    const room = String(payload.room_code || '').trim().toUpperCase();
    // Trước giờ phát đề: hoàn toàn không ghi nhật ký, không gửi cảnh báo
    if (!(await isExamOpenNow(room))) return;
    const studentId = String(payload.student_id || '').trim().toUpperCase();
    const vnTimestamp = getVietnamTimeString();

    const { filename, snapshotUrl } = saveSnapshotFromDataUrl(payload.snapshot, room, studentId);

    // Chuẩn hóa metrics đúng khuôn mẫu của schema để alert phát trước vẫn hiển thị đủ
    const metrics = {
        head_x: payload.metrics?.head_x ?? null,
        head_y: payload.metrics?.head_y ?? null,
        ear: payload.metrics?.ear ?? null,
        mar: payload.metrics?.mar ?? null,
        face_count: payload.metrics?.face_count ?? null
    };

    const fields = {
        room_code: room,
        student_id: studentId,
        student_name: payload.student_name || studentId,
        violation_type: payload.violation_type,
        details: payload.details || '',
        snapshot_filename: filename,
        snapshot_url: snapshotUrl,
        metrics,
        timestamp: vnTimestamp
    };
    const logId = new mongoose.Types.ObjectId();

    // Phát alert cho admin NGAY, không chờ vòng ghi MongoDB Atlas (thường tốn 100-300ms)
    const logEntry = { _id: logId, ...fields, createdAt: new Date(), updatedAt: new Date() };
    io.to(`room:${room}:admins`).emit('new_violation_alert', logEntry);
    io.to(`student:${room}:${studentId}:watchers`).emit('personal_violation_alert', logEntry);

    try {
        await ViolationLog.create({ _id: logId, ...fields });
    } catch (err) {
        console.error('❌ Lỗi ghi ViolationLog:', err.message);
    }

    const updatedSession = await StudentSession.findOneAndUpdate(
        { room_code: room, student_id: studentId },
        { $inc: { violation_count: 1 } },
        { new: true }
    );

    const lockThreshold = updatedSession?.next_lock_threshold || env.AUTO_LOCK_THRESHOLD;
    // Thoát toàn màn hình: khoá ngay lập tức, không chờ đủ ngưỡng vi phạm.
    // Giám thị phải mở khoá thủ công thì thí sinh mới làm bài tiếp được.
    const isFullscreenExit = String(payload.violation_type || '').toUpperCase().includes('TOÀN MÀN HÌNH');
    const mustLockNow = Boolean(
        updatedSession &&
        !updatedSession.is_locked &&
        updatedSession.status !== 'submitted' &&
        (isFullscreenExit || updatedSession.violation_count >= lockThreshold)
    );

    if (mustLockNow) {
        updatedSession.is_locked = true;
        updatedSession.status = 'locked';
        updatedSession.lock_reason = isFullscreenExit
            ? 'Thoát chế độ toàn màn hình. Giám thị cần mở khoá để tiếp tục thi.'
            : `Tự động khóa do đạt ${updatedSession.violation_count} lần vi phạm.`;
        await updatedSession.save();

        io.to(`student:${room}:${studentId}`).emit('force_lock_screen', {
            reason: updatedSession.lock_reason
        });
    }

    io.to(`room:${room}:admins`).emit('update_students_list');
    return logEntry;
}

function registerSocketHandlers(io) {
    // Bản đồ phiên làm bài: mỗi (phòng, SBD) chỉ có 1 socket hợp lệ.
    const studentSockets = new Map();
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

        // Mỗi tài khoản chỉ có đúng 1 kết nối: kết nối mới thay thế kết nối cũ.
        if (user.role === 'student' && user.student_id) {
            const key = `${String(user.room_code || '').trim().toUpperCase()}:${user.student_id}`;
            const old = studentSockets.get(key);
            if (old && old.id !== socket.id) {
                try {
                    old.emit('session_released', { message: 'Phiên thi của bạn đã được mở ở một thiết bị khác.' });
                    old.disconnect(true);
                } catch { /* ignore */ }
            }
            studentSockets.set(key, socket);
            socket.on('disconnect', () => {
                if (studentSockets.get(key)?.id === socket.id) studentSockets.delete(key);
            });
        }

        socket.on('join_session', async (data = {}) => {
            const room = String(user.room_code || '').trim().toUpperCase();

            if (user.role === 'admin' || user.role === 'proctor') {
                socket.join(`room:${room}:admins`);
                if (data.watch_student_id) {
                    const targetId = String(data.watch_student_id).trim().toUpperCase();
                    socket.join(`student:${room}:${targetId}:watchers`);
                }
                return;
            }

            if (user.role === 'student' && user.student_id) {
                const studentId = user.student_id;

                // Chống đăng nhập trùng: 1 tài khoản chỉ được 1 phiên làm bài
                const existingSockets = await io.in(`student:${room}:${studentId}`).fetchSockets();
                const otherSockets = existingSockets.filter((s) => s.id !== socket.id);
                if (otherSockets.length > 0) {
                    await recordViolationAndNotify(io, {
                        room_code: room,
                        student_id: studentId,
                        student_name: user.student_name || studentId,
                        violation_type: 'ĐĂNG NHẬP TRÙNG TÀI KHOẢN',
                        details: `Phát hiện ${otherSockets.length + 1} phiên đăng nhập cùng lúc cho tài khoản ${studentId}.`,
                        metrics: {}
                    }).catch(() => {});
                    // Phiên mới thay thế phiên cũ (mỗi SBD chỉ 1 phiên).
                    for (const oldSocket of otherSockets) {
                        try { oldSocket.disconnect(true); } catch { /* ignore */ }
                    }
                }

                socket.join(`student:${room}:${studentId}`);
                const vnNow = getVietnamTimeString();

                const existing = await StudentSession.findOne({ room_code: room, student_id: studentId });
                // Tải lại trang (F5): giữ nguyên khóa/trạng thái cũ, nhưng camera/AI kết nối lại là đang hoạt động.
                const keepLocked = Boolean(existing?.is_locked) || existing?.status === 'locked';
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
                        // Chỉ coi là "đã nộp" khi thực sự có giờ nộp; dữ liệu cũ thiếu mốc này -> active
                        status: existing?.is_locked
                            ? 'locked'
                            : (existing?.status === 'submitted' && existing?.exam_result?.submitted_at ? 'submitted' : 'active')
                    },
                    { upsert: true, new: true }
                );

                socket.data.studentSession = { room_code: room, student_id: studentId };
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
                    io.to(`room:${room}:admins`).emit('student_status', {
                        student_id: studentId, status: 'locked', is_locked: true,
                        camera_active: true, ai_active: true
                    });
                }

                io.to(`room:${room}:admins`).emit('update_students_list');
            }
        });

        // Nhận Heartbeat mỗi 2 giây để phát hiện nhanh trạng thái trình duyệt thí sinh
        socket.on('student_heartbeat', async (data = {}) => {
            if (user.role !== 'student' || !user.student_id) return;
            const room = String(user.room_code || '').trim().toUpperCase();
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
            const changed = entry.cameraActive !== cameraActive || entry.aiActive !== aiActive;
            entry.cameraActive = cameraActive;
            entry.aiActive = aiActive;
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

            if (changed) {
                io.to(`room:${room}:admins`).emit('student_status', {
                    student_id: studentId,
                    camera_active: cameraActive,
                    ai_active: aiActive
                });
            }

            const heartbeatUpdate = await StudentSession.updateOne(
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
            // Phiên bị xóa (reset/giải phóng) nhưng thí sinh vẫn đang ở trong phòng thi:
            // tự tạo lại phiên để không biến mất khỏi danh sách giám thị.
            if (!heartbeatUpdate.matchedCount) {
                try {
                    await StudentSession.create({
                        room_code: room,
                        student_id: studentId,
                        student_name: user.student_name || studentId,
                        student_class: user.student_class || '',
                        student_school: user.student_school || '',
                        login_time: getVietnamTimeString(),
                        status: 'active',
                        violation_count: 0,
                        is_locked: false,
                        ai_active: aiActive,
                        camera_active: cameraActive,
                        frame_count: currentFrameCount,
                        last_heartbeat_at: new Date()
                    });
                    io.to(`room:${room}:admins`).emit('update_students_list');
                } catch { /* trùng khóa do 2 tab: bỏ qua */ }
            }
        });

        // Tiếp nhận cảnh báo vi phạm từ trình duyệt thí sinh
        socket.on('send_violation', async (data = {}) => {
            if (user.role !== 'student' || !user.student_id) return;
            const room = String(user.room_code || '').trim().toUpperCase();
            // Không chờ MongoDB Atlas đọc session trước khi phát alert (đây là nguyên nhân trễ 1-3s).
            // Alert được phát ngay trong recordViolationAndNotify, sau đó mới ghi DB.
            recordViolationAndNotify(io, {
                room_code: room,
                student_id: user.student_id,
                student_name: `${user.student_name} (${user.student_class || ''})`.trim(),
                violation_type: data.violation_type,
                details: data.details,
                snapshot: data.snapshot,
                metrics: data.metrics
            }).catch((err) => {
                console.error('❌ Lỗi xử lý send_violation:', err.message);
            });
        });

        const markStudentDisconnected = async () => {
            const joinedSession = socket.data.studentSession;
            if (!joinedSession || user.role !== 'student') return;
            const { room_code: room, student_id: studentId } = joinedSession;
            const studentRoom = `student:${room}:${studentId}`;

            try {
                // Nếu cùng một thí sinh còn socket khác đang hoạt động thì không đánh dấu rời phòng.
                const remainingSockets = await io.in(studentRoom).fetchSockets();
                if (remainingSockets.length > 0) return;

                const result = await StudentSession.updateOne(
                    { room_code: room, student_id: studentId, status: { $nin: ['submitted', 'locked'] } },
                    { $set: { status: 'disconnected', ai_active: false, camera_active: false } }
                );
                liveMonitors.delete(monitorKey(room, studentId));
                if (result.modifiedCount > 0) {
                    io.to(`room:${room}:admins`).emit('student_status', {
                        student_id: studentId,
                        status: 'disconnected',
                        camera_active: false,
                        ai_active: false
                    });
                    io.to(`room:${room}:admins`).emit('update_students_list');
                }
            } catch (err) {
                console.error('❌ Lỗi cập nhật thí sinh rời phòng:', err.message);
            }
        };

        socket.on('leave_session', async () => {
            const joinedSession = socket.data.studentSession;
            if (joinedSession) {
                socket.leave(`student:${joinedSession.room_code}:${joinedSession.student_id}`);
            }
            await markStudentDisconnected();
            socket.data.studentSession = null;
        });

        socket.on('disconnect', () => {
            // Cập nhật ngay trạng thái rời phòng; nếu reconnect, join_session sẽ chuyển lại active.
            markStudentDisconnected();
        });
    });

    // Server-side watchdog mỗi 5 giây: phát hiện mất heartbeat hoặc đóng băng vòng lặp AI/camera
    setInterval(async () => {
        try {
            const now = Date.now();

            // Chưa phát đề (tính riêng từng phòng): làm mới mốc để không báo nhầm "mất heartbeat".
            const openByRoom = new Map();
            for (const entry of liveMonitors.values()) {
                if (!openByRoom.has(entry.room_code)) openByRoom.set(entry.room_code, await isExamOpenNow(entry.room_code));
                if (!openByRoom.get(entry.room_code)) {
                    entry.lastHeartbeatAt = now;
                    entry.staleTicks = 0;
                    entry.alerted = false;
                }
            }

            for (const [key, entry] of liveMonitors.entries()) {
                const session = await StudentSession.findOne({
                    room_code: entry.room_code,
                    student_id: entry.student_id
                }).lean();

                // Đã nộp bài trước giờ kết thúc vẫn phải tiếp tục giám sát (camera/AI/heartbeat).
                if (!session || session.is_locked) {
                    liveMonitors.delete(key);
                    continue;
                }

                const timedOut = now - entry.lastHeartbeatAt > env.HEARTBEAT_TIMEOUT_MS;
                const frozenAi = entry.staleTicks >= 4; // ~8s không tăng frame hoặc camera tắt với heartbeat 2s

                if ((timedOut || frozenAi) && !entry.alerted) {
                    entry.alerted = true;
                    await StudentSession.updateOne(
                        { room_code: entry.room_code, student_id: entry.student_id },
                        { $set: { status: 'heartbeat_lost' } }
                    );
                    io.to(`room:${entry.room_code}:admins`).emit('student_status', {
                        student_id: entry.student_id,
                        status: 'heartbeat_lost',
                        camera_active: false
                    });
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

// Danh sách thí sinh đang thực sự kết nối trong phòng (heartbeat còn mới).
function getLiveStudentIds(roomCode) {
    const room = String(roomCode || '').trim().toUpperCase();
    const now = Date.now();
    const ids = new Set();
    for (const entry of liveMonitors.values()) {
        if (entry.room_code === room && now - entry.lastHeartbeatAt < 30000) ids.add(entry.student_id);
    }
    return ids;
}

module.exports = { registerSocketHandlers, getLiveStudentIds };
