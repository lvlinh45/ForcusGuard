const express = require('express');
const crypto = require('crypto');
const env = require('../config/env');
const QuestionBank = require('../models/QuestionBank');
const ExamVariant = require('../models/ExamVariant');
const ExamAssignment = require('../models/ExamAssignment');
const Account = require('../models/Account');
const { assignExamCodes } = require('../utils/variantAssign');
const StudentSession = require('../models/StudentSession');
const { requireAuth } = require('../middleware/authMiddleware');
const { resolveRoom } = require('../utils/roomContext');
const { getVietnamTimeString, vnStringToEpoch } = require('../utils/time');
const {
    buildQuestionTemplateWorkbook,
    parseQuestionsFromExcelBuffer
} = require('../services/excelService');
const { parseExamFile } = require('../services/examDocService');
const { buildExamDocx } = require('../services/examExportService');
const { buildConfirmationPdf } = require('../services/confirmationPdfService');
const { getExamMediaFilePath } = require('../utils/examMediaStorage');
const { shuffleArraySeeded, pickExamCode, hashSeed } = require('../utils/shuffle');
const { gradeAnswerList, finalizeStudent, finalizeExpiredRoom } = require('../services/examGradingService');

// Cache tạm câu hỏi đã đọc từ tệp: giám thị chỉ nhận token + thống kê,
// nội dung đề không bao giờ được gửi xuống trình duyệt.
const importCache = new Map();
const IMPORT_CACHE_TTL_MS = 10 * 60 * 1000;

function pruneImportCache() {
    const now = Date.now();
    for (const [key, value] of importCache) {
        if (now - value.at > IMPORT_CACHE_TTL_MS) importCache.delete(key);
    }
}

// Thống kê số câu theo loại — dùng để báo cho giám thị mà không lộ nội dung đề
function questionTypeSummary(list = []) {
    const count = { single_choice: 0, true_false: 0, short_answer: 0, essay: 0 };
    for (const q of list) {
        const key = ['single_choice', 'true_false', 'short_answer', 'essay'].includes(q.type) ? q.type : 'single_choice';
        count[key] += 1;
    }
    return count;
}

const router = express.Router();

// Tải file Excel mẫu để nhập bộ đề
router.get('/questions/template', requireAuth(['proctor']), async (_req, res) => {
    try {
        const buffer = await buildQuestionTemplateWorkbook();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="FocusGuard_Mau_Bo_De.xlsx"');
        res.send(Buffer.from(buffer));
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Phân tích file Excel (.xlsx) gửi dạng base64 để xem trước trước khi lưu
router.post('/questions/parse-excel', requireAuth(['proctor']), async (req, res) => {
    try {
        const { file_base64 } = req.body;
        if (!file_base64 || typeof file_base64 !== 'string') {
            return res.status(400).json({ success: false, message: 'Không tìm thấy dữ liệu file Excel!' });
        }
        const cleanBase64 = file_base64.includes(',') ? file_base64.split(',')[1] : file_base64;
        const buffer = Buffer.from(cleanBase64, 'base64');
        const result = await parseQuestionsFromExcelBuffer(buffer);
        if (result.questions.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Không đọc được câu hỏi hợp lệ nào từ file Excel!',
                warnings: result.warnings
            });
        }
        res.json({ success: true, ...result });
    } catch (err) {
        res.status(400).json({ success: false, message: 'Lỗi đọc file Excel: ' + err.message });
    }
});

// Lấy bộ câu hỏi gốc (chỉ Admin)
router.get('/questions', requireAuth(['proctor']), async (req, res) => {
    try {
        const room = resolveRoom(req); // server này chỉ phục vụ đúng 1 phòng, bỏ qua room do client gửi
        const bank = await QuestionBank.findOne({ room_code: room }).lean();
        const questions = bank ? bank.questions : [];
        // Không trả nội dung câu hỏi/đáp án cho trình duyệt giám thị
        res.json({
            success: true,
            room_code: room,
            count: questions.length,
            summary: questionTypeSummary(questions),
            code_count: Number(bank?.code_count || 1),
            shuffle_options: bank?.shuffle_options !== false,
            start_at: bank?.start_at || '',
            duration_minutes: Number(bank?.duration_minutes || 0)
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Tải lên / cập nhật / nối thêm ngân hàng câu hỏi (chỉ Admin)
router.post('/upload-questions', requireAuth(['proctor']), async (req, res) => {
    try {
        const { questions, room_code, mode = 'replace' } = req.body;
        const room = resolveRoom(req);

        if (!Array.isArray(questions) || questions.length === 0) {
            return res.status(400).json({ success: false, message: 'Danh sách câu hỏi không hợp lệ!' });
        }

        const sanitized = questions
            .map((q) => {
                const type = ['single_choice', 'short_answer', 'true_false', 'essay'].includes(q.type) ? q.type : 'single_choice';
                const options = Array.isArray(q.options) ? q.options.map((o) => String(o).trim()).filter(Boolean) : [];
                const rawIndexes = Array.isArray(q.correct_indexes) && q.correct_indexes.length
                    ? q.correct_indexes.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < options.length)
                    : [];
                const correctIndexes = rawIndexes.length ? rawIndexes : [Number.isFinite(Number(q.correct_index)) ? Number(q.correct_index) : 0];
                return {
                    question: String(q.question || '').trim(),
                    type,
                    options,
                    correct_index: correctIndexes[0] || 0,
                    correct_indexes: correctIndexes,
                    answer: String(q.answer || '').trim(),
                    statements: Array.isArray(q.statements)
                        ? q.statements.map((s) => ({ text: String(s.text || '').trim(), correct: Boolean(s.correct) })).filter((s) => s.text)
                        : [],
                    explanation: String(q.explanation || '').trim()
                };
            })
            .filter((q) => q.question && (q.options.length >= 2 || q.type === 'short_answer' || q.type === 'essay' || q.statements.length >= 2));

        if (sanitized.length === 0) {
            return res.status(400).json({ success: false, message: 'Không có câu hỏi hợp lệ để lưu!' });
        }

        let finalQuestions = sanitized;
        if (mode === 'append') {
            const existing = await QuestionBank.findOne({ room_code: room }).lean();
            finalQuestions = [...(existing?.questions || []), ...sanitized];
        }

        const codeCount = Math.max(1, Number(req.body.code_count || 1));
        const shuffleOptions = req.body.shuffle_options !== false;

        await QuestionBank.findOneAndUpdate(
            { room_code: room },
            { room_code: room, questions: finalQuestions, code_count: codeCount, shuffle_options: shuffleOptions, updated_at: getVietnamTimeString() },
            { upsert: true, new: true }
        );

        res.json({
            success: true,
            total: finalQuestions.length,
            message:
                mode === 'append'
                    ? `Đã thêm ${sanitized.length} câu hỏi (tổng ${finalQuestions.length} câu) cho phòng ${room}!`
                    : `Đã cập nhật bộ đề gồm ${finalQuestions.length} câu hỏi cho phòng ${room}!`
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Lấy đề thi đã xáo trộn cho thí sinh (không gửi correct_index về client để chống gian lận F12)
router.get('/get-exam/:student_id', requireAuth(['student']), async (req, res) => {
    try {
        const room = resolveRoom(req); // server này chỉ phục vụ đúng 1 phòng, bỏ qua room do client gửi
        const bank = await QuestionBank.findOne({ room_code: room }).lean();

        if (!bank || !bank.questions.length) {
            return res.status(404).json({ success: false, message: `Phòng ${room} chưa có bộ đề nào!` });
        }

        // Chưa tới giờ phát đề thì tuyệt đối không trả câu hỏi
        const startMs = bank.start_at ? vnStringToEpoch(bank.start_at) : null;
        const durationMin = Number(bank.duration_minutes || 0);
        const endMs = startMs && durationMin > 0 ? startMs + durationMin * 60_000 : null;
        if (startMs && Date.now() < startMs) {
            return res.status(403).json({
                success: false,
                message: 'Chưa đến giờ bắt đầu làm bài.',
                start_at: bank.start_at,
                starts_in_seconds: Math.ceil((startMs - Date.now()) / 1000)
            });
        }
        if (endMs && Date.now() >= endMs) {
            return res.status(403).json({
                success: false,
                message: 'Đã hết thời gian làm bài. Bài thi đang được tự động nộp.',
                expired: true,
                ends_at: endMs
            });
        }

        const studentId = String(req.params.student_id || req.user.student_id || '').trim().toUpperCase();

        // Nếu đã nạp nhiều mã đề thủ công: dùng đúng mã đã gán cho thí sinh.
        const variants = await ExamVariant.find({ room_code: room }).sort({ code: 1 }).lean();
        let questionSource = bank.questions;
        let shuffleOptions = bank.shuffle_options !== false;
        let examCode;

        if (variants.length) {
            let assign = await ExamAssignment.findOne({ room_code: room, student_id: studentId }).lean();
            if (!assign || !variants.some((v) => v.code === assign.exam_code)) {
                await assignAllVariants(room);
                assign = await ExamAssignment.findOne({ room_code: room, student_id: studentId }).lean();
            }
            examCode = assign?.exam_code || variants[0].code;
            const variant = variants.find((v) => v.code === examCode) || variants[0];
            questionSource = variant.questions || [];
            shuffleOptions = variant.shuffle_options !== false;
            if (!questionSource.length) {
                return res.status(404).json({ success: false, message: `Mã đề ${examCode} chưa có câu hỏi.` });
            }
        } else {
            // Hành vi cũ khi chưa nạp mã đề thủ công — giữ nguyên 100%.
            const codeCount = Math.max(1, Number(bank.code_count || 1));
            examCode = pickExamCode(`${room}:${studentId}`, codeCount);
        }
        const seed = `${room}:${examCode}:${studentId}`;

        const randomizedExam = shuffleArraySeeded(
            questionSource.map((q, idx) => ({ q, idx })),
            seed
        ).map(({ q, idx }, displayIdx) => ({
            id: displayIdx + 1,
            source_index: idx,
            type: q.type || 'single_choice',
            question: q.question,
            options: (q.type === 'short_answer' || q.type === 'essay')
                ? []
                : (shuffleOptions ? shuffleArraySeeded(q.options, `${seed}:${idx}`) : q.options),
            // Báo cho client biết câu này chọn nhiều đáp án, KHÔNG tiết lộ đáp án nào
            multi_select: (q.correct_indexes || []).length > 1,
            statements: (q.statements || []).map((s) => ({ text: s.text }))
        }));

        res.json({ success: true, exam_code: String(examCode), exam: randomizedExam });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Lưu tạm bài làm (autosave) để khi hết giờ máy chủ tự nộp đúng phần đã làm.
router.post('/exam/draft', requireAuth(['student']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const studentId = req.user.student_id;
        const answers = Array.isArray(req.body.answers) ? req.body.answers.slice(0, 1000) : [];
        const examCode = String(req.body.exam_code || '').trim().toUpperCase();
        await StudentSession.findOneAndUpdate(
            { room_code: room, student_id: studentId },
            {
                $set: {
                    draft_answers: answers,
                    draft_exam_code: examCode,
                    draft_saved_at: getVietnamTimeString()
                },
                $setOnInsert: {
                    student_name: req.user.student_name || studentId,
                    student_class: req.user.student_class || '',
                    student_school: req.user.student_school || '',
                    login_time: getVietnamTimeString()
                }
            },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );
        res.json({ success: true, saved: answers.length });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Nộp bài và chấm điểm ở phía máy chủ
router.post('/exam/submit', requireAuth(['student']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const studentId = req.user.student_id;
        const { answers } = req.body;

        const session = await StudentSession.findOne({ room_code: room, student_id: studentId });
        if (session && session.is_locked) {
            return res.status(403).json({
                success: false,
                message: 'Bài thi đang bị khóa bởi hệ thống/giám thị, không thể nộp bài!'
            });
        }
        if (session && session.status === 'submitted') {
            return res.json({
                success: true,
                message: 'Bài thi đã được nộp trước đó!',
                result: session.exam_result
            });
        }

        const bank = await QuestionBank.findOne({ room_code: room }).lean();
        const variants = await ExamVariant.find({ room_code: room }).lean();
        let incomingCode = String(req.body.exam_code || '').trim().toUpperCase();
        if (!incomingCode && variants.length) {
            const assign = await ExamAssignment.findOne({ room_code: room, student_id: studentId }).lean();
            incomingCode = assign?.exam_code || '';
        }
        const variant = variants.find((v) => v.code === incomingCode) || null;
        const questions = variant ? (variant.questions || []) : (bank ? bank.questions : []);
        const examCodeToSave = variant ? variant.code : incomingCode;
        const startMs = bank?.start_at ? vnStringToEpoch(bank.start_at) : null;
        if (startMs && Date.now() < startMs) {
            return res.status(403).json({
                success: false,
                message: 'Chưa đến giờ bắt đầu làm bài nên chưa thể nộp.',
                start_at: bank.start_at
            });
        }
        const answerList = Array.isArray(answers) ? answers : [];
        const graded = gradeAnswerList(questions, answerList);
        const { answeredCount, correctCount, storedAnswers } = graded;

        const totalQuestions = questions.length;
        const score = totalQuestions > 0 ? Number(((correctCount / totalQuestions) * 10).toFixed(2)) : 0;
        const submittedAt = getVietnamTimeString();

        const updatedSession = await StudentSession.findOneAndUpdate(
            { room_code: room, student_id: studentId },
            {
                $set: {
                    status: 'submitted',
                    exam_result: {
                        answered_count: answeredCount,
                        total_questions: totalQuestions,
                        correct_count: correctCount,
                        score,
                        submitted_at: submittedAt,
                        exam_code: examCodeToSave,
                        answers: storedAnswers
                    }
                },
                // Thí sinh có thể nộp trước khi socket kịp tạo session -> tạo luôn để không mất bài
                $setOnInsert: {
                    student_name: req.user.student_name || studentId,
                    student_class: req.user.student_class || '',
                    student_school: req.user.student_school || '',
                    login_time: submittedAt
                }
            },
            { new: true, upsert: true, setDefaultsOnInsert: true }
        );

        const io = req.app.get('io');
        if (io) {
            io.to(`room:${room}:admins`).emit('update_students_list');
        }

        res.json({
            success: true,
            message: 'Nộp bài thành công!',
            result: updatedSession ? updatedSession.exam_result : {
                answered_count: answeredCount,
                total_questions: totalQuestions,
                correct_count: correctCount,
                score,
                submitted_at: submittedAt
            }
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// ===== Nhập đề từ DOCX / PDF / TXT / XLSX =====
function normalizeQuestionList(list) {
    return (Array.isArray(list) ? list : [])
        .map((q) => {
            const type = ['single_choice', 'short_answer', 'true_false', 'essay'].includes(q.type) ? q.type : 'single_choice';
            const options = Array.isArray(q.options) ? q.options.map((o) => String(o).trim()).filter(Boolean) : [];
            const rawIndexes = Array.isArray(q.correct_indexes) && q.correct_indexes.length
                ? q.correct_indexes.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < options.length)
                : [];
            const correctIndexes = rawIndexes.length ? rawIndexes : [Number.isFinite(Number(q.correct_index)) ? Number(q.correct_index) : 0];
            return {
                question: String(q.question || '').trim(),
                type,
                options,
                correct_index: correctIndexes[0] || 0,
                correct_indexes: correctIndexes,
                answer: String(q.answer || '').trim(),
                statements: Array.isArray(q.statements)
                    ? q.statements.map((s) => ({ text: String(s.text || '').trim(), correct: Boolean(s.correct) })).filter((s) => s.text)
                    : [],
                explanation: String(q.explanation || '').trim()
            };
        })
        .filter((q) => q.question && (q.options.length >= 2 || q.type === 'short_answer' || q.type === 'essay' || q.statements.length >= 2));
}

/* ================= Nhiều mã đề nạp thủ công ================= */
function variantMeta(v) {
    const stats = {};
    for (const q of v.questions || []) stats[q.type] = (stats[q.type] || 0) + 1;
    return {
        code: v.code, title: v.title || '', filename: v.filename || '', format: v.format || '',
        count: (v.questions || []).length, stats, created_at: v.created_at || ''
    };
}

// Danh sách mã đề (chỉ siêu dữ liệu — không trả nội dung câu hỏi)
router.get('/questions/variants', requireAuth(['proctor']), async (req, res) => {
    try {
        const rows = await ExamVariant.find({ room_code: resolveRoom(req) }).sort({ code: 1 }).lean();
        res.json({ success: true, variants: rows.map(variantMeta) });
    } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Nạp một mã đề từ file (mỗi lần một mã, có thể khác số câu và khác đáp án)
router.post('/questions/variants/import', requireAuth(['proctor']), async (req, res) => {
    try {
        const { file_base64, filename, code, title = '', room_code } = req.body || {};
        const room = resolveRoom(req);
        const cleaned = String(code || '').trim().toUpperCase();
        if (!/^[A-Z0-9_-]{1,12}$/.test(cleaned)) {
            return res.status(400).json({ success: false, message: 'Mã đề phải là 1–12 ký tự A-Z, 0-9, _ hoặc - (VD: 101, DE_A).' });
        }
        if (!file_base64 || typeof file_base64 !== 'string') {
            return res.status(400).json({ success: false, message: 'Không có dữ liệu tệp đề!' });
        }
        const pure = file_base64.includes(',') ? file_base64.split(',')[1] : file_base64;
        const buffer = Buffer.from(pure, 'base64');
        if (!buffer.length || buffer.length > 20 * 1024 * 1024) {
            return res.status(400).json({ success: false, message: 'File rỗng hoặc quá 20MB.' });
        }
        const parsed = await parseExamFile({ buffer, filename, roomCode: room });
        const questions = normalizeQuestionList(parsed.questions);
        if (!questions.length) {
            return res.status(400).json({ success: false, message: 'Không đọc được câu hỏi nào từ file này.', warnings: parsed.warnings });
        }
        await ExamVariant.findOneAndUpdate(
            { room_code: room, code: cleaned },
            {
                room_code: room, code: cleaned, title: String(title || '').trim(),
                filename: String(filename || '').trim(), format: parsed.format,
                questions, shuffle_options: true,
                created_at: getVietnamTimeString()
            },
            { upsert: true, new: true }
        );
        // Mã đề mới nạp/xóa → gán lại toàn bộ để giữ quy tắc SBD sát nhau khác mã.
        await assignAllVariants(room);
        res.json({ success: true, code: cleaned, ...variantMeta({ code: cleaned, title, filename, format: parsed.format, questions, created_at: '' }), warnings: parsed.warnings });
    } catch (err) {
        res.status(400).json({ success: false, message: 'Lỗi nạp mã đề: ' + err.message });
    }
});

// Xóa một mã đề
router.delete('/questions/variants/:code', requireAuth(['proctor']), async (req, res) => {
    try {
        const code = String(req.params.code || '').trim().toUpperCase();
        const r = await ExamVariant.deleteOne({ room_code: resolveRoom(req), code });
        await ExamAssignment.deleteMany({ room_code: resolveRoom(req), exam_code: code });
        await assignAllVariants(resolveRoom(req));
        res.json({ success: true, removed: r.deletedCount });
    } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

/** Gán lại mã cho mọi thí sinh trong phòng; trả về số liệu + danh sách xung đột (nếu có). */
async function assignAllVariants(room) {
    const variants = await ExamVariant.find({ room_code: room }).sort({ code: 1 }).lean();
    const codes = variants.map((v) => v.code);
    if (!codes.length) {
        await ExamAssignment.deleteMany({ room_code: room });
        return { assigned: 0, window: 0, conflicts: [], codes: [] };
    }
    const accounts = await Account.find({ room_code: room, role: 'student' }).select('student_id').lean();
    const ids = accounts.map((a) => a.student_id).filter(Boolean);
    const { map, window, conflicts } = assignExamCodes(ids, codes);
    const now = getVietnamTimeString();
    await Promise.all([...map].map(([student_id, exam_code]) =>
        ExamAssignment.findOneAndUpdate(
            { room_code: room, student_id },
            { room_code: room, student_id, exam_code, assigned_at: now },
            { upsert: true, new: true }
        )
    ));
    // Dọn bản ghi của tài khoản đã xóa
    await ExamAssignment.deleteMany({ room_code: room, student_id: { $nin: ids } });
    return { assigned: map.size, window, conflicts, codes };
}

router.post('/questions/variants/assign', requireAuth(['proctor']), async (req, res) => {
    try {
        const result = await assignAllVariants(resolveRoom(req));
        res.json({ success: true, ...result, message: `Đã gán mã đề cho ${result.assigned} thí sinh.` });
    } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

router.get('/questions/variants/assignments', requireAuth(['proctor']), async (req, res) => {
    try {
        const rows = await ExamAssignment.find({ room_code: resolveRoom(req) })
            .select('student_id exam_code assigned_at').sort({ student_id: 1 }).lean();
        res.json({ success: true, assignments: rows });
    } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

router.post('/questions/import', requireAuth(['proctor']), async (req, res) => {
    try {
        const {
            file_base64, filename, mode = 'replace', room_code,
            code_count = 1, shuffle_options = true, save = false
        } = req.body || {};

        const room = resolveRoom(req);
        const useToken = Boolean(save && req.body?.token);

        // Đọc tệp mới (preview hoặc lưu trực tiếp). Xác nhận bằng token thì bỏ qua bước đọc tệp.
        let parsed = { format: '', questions: [], warnings: [] };
        let normalized = [];
        if (!useToken) {
            if (!file_base64 || typeof file_base64 !== 'string') {
                return res.status(400).json({ success: false, message: 'Không tìm thấy dữ liệu file đề thi!' });
            }
            const cleanBase64 = file_base64.includes(',') ? file_base64.split(',')[1] : file_base64;
            const buffer = Buffer.from(cleanBase64, 'base64');
            if (buffer.length > 20 * 1024 * 1024) {
                return res.status(400).json({ success: false, message: 'File quá lớn (tối đa 20MB).' });
            }
            parsed = await parseExamFile({ buffer, filename, roomCode: room });
            normalized = normalizeQuestionList(parsed.questions);
        }

        const cachedEntry = useToken ? importCache.get(String(req.body.token)) : null;
        if (useToken && !cachedEntry) {
            return res.status(410).json({ success: false, message: 'Phiên nhập đề đã hết hạn, vui lòng chọn lại tệp.' });
        }

        const pendingList = useToken ? cachedEntry.questions : normalized;

        if (pendingList.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Không đọc được câu hỏi hợp lệ nào từ file này.',
                warnings: parsed.warnings
            });
        }

        const summary = questionTypeSummary(pendingList);

        if (!save) {
            // Giữ câu hỏi ở phía máy chủ, chỉ trả token + thống kê để giám thị xác nhận
            const token = crypto.randomUUID();
            importCache.set(token, { questions: pendingList, filename: String(filename || ''), at: Date.now() });
            pruneImportCache();
            return res.json({
                success: true, preview: true, format: parsed.format, token,
                total: pendingList.length, summary, warnings: parsed.warnings
            });
        }

        // Xác nhận lưu: câu hỏi lấy từ cache phía máy chủ (client không giữ nội dung đề)
        const pending = pendingList;
        if (useToken) importCache.delete(String(req.body.token));

        let finalQuestions = pending;
        if (mode === 'append') {
            const existing = await QuestionBank.findOne({ room_code: room }).lean();
            finalQuestions = [...(existing?.questions || []), ...pending];
        }

        await QuestionBank.findOneAndUpdate(
            { room_code: room },
            {
                room_code: room,
                questions: finalQuestions,
                code_count: Math.max(1, Number(code_count) || 1),
                shuffle_options: shuffle_options !== false,
                updated_at: getVietnamTimeString()
            },
            { upsert: true, new: true }
        );

        return res.json({
            success: true, format: parsed.format, total: finalQuestions.length,
            imported: pending.length, summary, warnings: parsed.warnings,
            message: `Đã nhập ${pending.length} câu từ ${(useToken && cachedEntry?.filename) || filename || 'file'} (tổng ${finalQuestions.length} câu).`
        });
    } catch (err) {
        return res.status(400).json({ success: false, message: 'Lỗi đọc file đề: ' + err.message });
    }
});

// Cấu hình mã đề / xáo phương án
router.post('/questions/settings', requireAuth(['proctor']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const codeCount = Math.max(1, Math.min(50, Number(req.body.code_count) || 1));
        const shuffleOptions = req.body.shuffle_options !== false;
        await QuestionBank.findOneAndUpdate(
            { room_code: room },
            { code_count: codeCount, shuffle_options: shuffleOptions, updated_at: getVietnamTimeString() },
            { upsert: true, new: true }
        );
        res.json({ success: true, code_count: codeCount, shuffle_options: shuffleOptions });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Ảnh/hình vẽ tách từ đề (tên file có hash nên không đoán được, mở công khai để <img> tải được)
router.get('/exam-media/:filename', (req, res) => {
    const filePath = getExamMediaFilePath(req.params.filename);
    if (!filePath) return res.status(404).json({ success: false, message: 'Không tìm thấy hình ảnh đề thi!' });
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(filePath);
});

// Tải đề gốc + đáp án dạng DOCX (admin)
router.get('/exam/export-paper', requireAuth(['proctor']), async (req, res) => {
    try {
        const room = resolveRoom(req); // server này chỉ phục vụ đúng 1 phòng, bỏ qua room do client gửi
        const bank = await QuestionBank.findOne({ room_code: room }).lean();
        if (!bank || !bank.questions.length) {
            return res.status(404).json({ success: false, message: 'Phòng chưa có bộ đề!' });
        }
        const showKey = String(req.query.show_key ?? 'true') !== 'false';
        const buffer = await buildExamDocx({ bank, showKey, title: `ĐỀ THI PHÒNG ${room}` });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        res.setHeader('Content-Disposition', `attachment; filename="FocusGuard_De_${room}.docx"`);
        res.send(buffer);
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Tải bài làm của thí sinh dạng DOCX (admin xem mọi thí sinh, thí sinh chỉ xem bài mình)
router.get('/exam/export-result/:student_id', requireAuth(['admin', 'student']), async (req, res) => {
    try {
        const room = resolveRoom(req); // server này chỉ phục vụ đúng 1 phòng, bỏ qua room do client gửi
        const studentId = String(req.params.student_id || '').trim().toUpperCase();
        if (req.user.role === 'student' && req.user.student_id !== studentId) {
            return res.status(403).json({ success: false, message: 'Chỉ được tải bài làm của chính mình!' });
        }
        const [bank, session] = await Promise.all([
            QuestionBank.findOne({ room_code: room }).lean(),
            StudentSession.findOne({ room_code: room, student_id: studentId }).lean()
        ]);
        if (!bank) return res.status(404).json({ success: false, message: 'Phòng chưa có bộ đề!' });
        if (!session || session.status !== 'submitted') {
            return res.status(400).json({ success: false, message: 'Thí sinh chưa nộp bài!' });
        }

        const variants = await ExamVariant.find({ room_code: room }).lean();
        const usedVariant = variants.find((v) => v.code === session.exam_result?.exam_code);
        const questions = usedVariant ? (usedVariant.questions || []) : (bank.questions || []);
        const examCode = usedVariant ? usedVariant.code
            : pickExamCode(`${room}:${studentId}`, Math.max(1, Number(bank.code_count || 1)));
        const seed = `${room}:${examCode}:${studentId}`;
        const order = shuffleArraySeeded(questions.map((_, idx) => idx), seed);

        const buffer = await buildExamDocx({
            bank: { ...bank, questions },
            session,
            order,
            showKey: false,
            title: `BÀI LÀM - ${session.student_name}`
        });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        res.setHeader('Content-Disposition', `attachment; filename="FocusGuard_BaiLam_${studentId}.docx"`);
        res.send(buffer);
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// ===== Lịch thi: thời điểm phát đề + thời gian làm bài (admin) =====
router.post('/exam/schedule', requireAuth(['proctor']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const startAt = String(req.body.start_at || '').trim().replace('T', ' ').slice(0, 16);
        const duration = Math.max(0, Math.min(600, Number(req.body.duration_minutes) || 0));
        if (startAt && vnStringToEpoch(startAt) === null) {
            return res.status(400).json({ success: false, message: 'Thời gian bắt đầu không hợp lệ (định dạng YYYY-MM-DD HH:mm).' });
        }
        await QuestionBank.findOneAndUpdate(
            { room_code: room },
            { start_at: startAt, duration_minutes: duration, updated_at: getVietnamTimeString() },
            { upsert: true, new: true }
        );
        res.json({ success: true, room_code: room, start_at: startAt, duration_minutes: duration });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

router.get('/exam/schedule', requireAuth(['admin', 'proctor', 'student']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const bank = await QuestionBank.findOne({ room_code: room }).lean();
        const startAt = bank?.start_at || '';
        const duration = Number(bank?.duration_minutes || 0);
        const startMs = startAt ? vnStringToEpoch(startAt) : null;
        const now = Date.now();
        const isOpen = !startMs || now >= startMs;
        const endMs = startMs && duration > 0 ? startMs + duration * 60_000 : null;
        res.json({
            success: true,
            room_code: room,
            start_at: startAt,
            duration_minutes: duration,
            server_time: getVietnamTimeString(),
            server_now: now,
            starts_in_seconds: startMs && !isOpen ? Math.ceil((startMs - now) / 1000) : 0,
            ends_at: endMs,
            expired: Boolean(endMs && now > endMs),
            is_open: isOpen
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Xem lại bài làm sau khi nộp (thí sinh chỉ xem bài của mình)
router.get('/exam/review/:student_id', requireAuth(['admin', 'student']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const studentId = String(req.params.student_id || '').trim().toUpperCase();
        if (req.user.role === 'student' && req.user.student_id !== studentId) {
            return res.status(403).json({ success: false, message: 'Chỉ được xem lại bài làm của chính mình!' });
        }
        const [bank, session] = await Promise.all([
            QuestionBank.findOne({ room_code: room }).lean(),
            StudentSession.findOne({ room_code: room, student_id: studentId }).lean()
        ]);
        if (!session || session.status !== 'submitted') {
            return res.status(400).json({ success: false, message: 'Thí sinh chưa nộp bài!' });
        }
        const variants = await ExamVariant.find({ room_code: room }).lean();
        const usedVariant = variants.find((v) => v.code === session.exam_result?.exam_code);
        const questions = usedVariant ? (usedVariant.questions || []) : (bank?.questions || []);
        const answers = session.exam_result?.answers || [];
        const letters = (idxList) => (idxList || []).map((i) => String.fromCharCode(65 + i)).join(' và ');
        const review = answers.map((a, idx) => {
            const q = questions[a.source_index] || {};
            const type = a.type || q.type || 'single_choice';
            let studentAnswer;
            let correctAnswer;
            if (type === 'short_answer' || type === 'essay') {
                studentAnswer = a.text || '';
                correctAnswer = q.answer || '';
            } else if (type === 'true_false') {
                studentAnswer = a.statements || [];
                correctAnswer = (q.statements || []).map((s) => Boolean(s.correct));
            } else if ((a.selected_list || []).length || (q.correct_indexes || []).length > 1) {
                studentAnswer = a.selected_list || [];
                correctAnswer = letters(q.correct_indexes?.length ? q.correct_indexes : [q.correct_index]);
            } else {
                studentAnswer = a.selected || '';
                correctAnswer = q.options?.[q.correct_index] || '';
            }
            const lettersOfChoices = (idxList) => (idxList || [])
                .filter((i) => Number.isInteger(i))
                .map((i) => String.fromCharCode(65 + i)).join(' ');
            const chosenLetters = type === 'true_false'
                ? lettersOfChoices((a.statements || []).map((v, i) => (v ? i : -1)).filter((i) => i >= 0))
                : (Array.isArray(a.selected_list) && a.selected_list.length)
                    ? lettersOfChoices(a.selected_list.map((v) => (q.options || []).indexOf(v)).filter((i) => i >= 0))
                    : a.selected
                        ? lettersOfChoices([(q.options || []).indexOf(a.selected)])
                        : '';
            const correctLetters = type === 'true_false'
                ? lettersOfChoices((q.statements || []).map((st, i) => (st.correct ? i : -1)).filter((i) => i >= 0))
                : (Array.isArray(correctAnswer)
                    ? lettersOfChoices(correctAnswer.map((v) => (q.options || []).indexOf(v)))
                    : lettersOfChoices((q.correct_indexes?.length ? q.correct_indexes : [q.correct_index]).filter(Number.isInteger)));
            return {
                id: idx + 1,
                source_index: a.source_index,
                question: q.question || '',
                type,
                student_answer: studentAnswer,
                correct_answer: correctAnswer,
                chosen_letters: chosenLetters,
                correct_letters: correctLetters,
                is_correct: Boolean(a.is_correct),
                needs_manual_grading: Boolean(a.needs_manual_grading)
            };
        });
        res.json({ success: true, exam_code: session.exam_result?.exam_code || '', score: session.exam_result?.score || 0, review });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Phiếu xác nhận bài làm dạng PDF (bố cục ngang: thông tin thí sinh, chi tiết phương án, 3 cột chữ ký)
// Chỉ giám thị/quản trị tải phiếu xác nhận; thí sinh không được tải.
router.get('/exam/export-confirmation-pdf/:student_id', requireAuth(['admin', 'proctor']), async (req, res) => {
    try {
        const room = resolveRoom(req);
        const studentId = String(req.params.student_id || '').trim().toUpperCase();
        const [bank, session] = await Promise.all([
            QuestionBank.findOne({ room_code: room }).lean(),
            StudentSession.findOne({ room_code: room, student_id: studentId }).lean()
        ]);
        if (req.user.role === 'student' && req.user.student_id !== studentId) {
            return res.status(403).json({ success: false, message: 'Chỉ được tải phiếu của chính mình!' });
        }
        if (!bank) return res.status(404).json({ success: false, message: 'Phòng chưa có bộ đề!' });
        if (!session || session.status !== 'submitted') {
            return res.status(400).json({ success: false, message: 'Thí sinh chưa nộp bài!' });
        }
        const usedCode = session.exam_result?.exam_code;
        const variant = usedCode ? (await ExamVariant.findOne({ room_code: room, code: usedCode }).lean()) : null;
        const source = variant?.questions || bank.questions;
        const answerOrder = (session.exam_result?.answers || []).map((a) => a.source_index).filter((i) => Number.isInteger(i));
        const order = answerOrder.length === source.length
            ? answerOrder
            : shuffleArraySeeded(source.map((_, idx) => idx), `${room}:${usedCode}:${studentId}`);
        const buffer = await buildConfirmationPdf({ bank: { ...bank, questions: source }, session, order });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="Phieu_Xac_Nhan_${studentId}.pdf"`);
        res.send(buffer);
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

module.exports = router;
