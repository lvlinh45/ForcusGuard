const express = require('express');
const env = require('../config/env');
const QuestionBank = require('../models/QuestionBank');
const StudentSession = require('../models/StudentSession');
const { requireAuth } = require('../middleware/authMiddleware');
const { shuffleArray } = require('../utils/shuffle');
const { getVietnamTimeString } = require('../utils/time');
const {
    buildQuestionTemplateWorkbook,
    parseQuestionsFromExcelBuffer
} = require('../services/excelService');

const router = express.Router();

// Tải file Excel mẫu để nhập bộ đề
router.get('/questions/template', requireAuth(['admin']), async (_req, res) => {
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
router.post('/questions/parse-excel', requireAuth(['admin']), async (req, res) => {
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
router.get('/questions', requireAuth(['admin']), async (req, res) => {
    try {
        const room = (req.query.room || req.user.room_code || env.ROOM_CODE).trim().toUpperCase();
        const bank = await QuestionBank.findOne({ room_code: room }).lean();
        res.json({
            success: true,
            room_code: room,
            questions: bank ? bank.questions : []
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Tải lên / cập nhật / nối thêm ngân hàng câu hỏi (chỉ Admin)
router.post('/upload-questions', requireAuth(['admin']), async (req, res) => {
    try {
        const { questions, room_code, mode = 'replace' } = req.body;
        const room = (room_code || req.user.room_code || env.ROOM_CODE).trim().toUpperCase();

        if (!Array.isArray(questions) || questions.length === 0) {
            return res.status(400).json({ success: false, message: 'Danh sách câu hỏi không hợp lệ!' });
        }

        const sanitized = questions
            .map((q) => ({
                question: String(q.question || '').trim(),
                options: Array.isArray(q.options) ? q.options.map((o) => String(o).trim()).filter(Boolean) : [],
                correct_index: Number(q.correct_index || 0)
            }))
            .filter((q) => q.question && q.options.length >= 2);

        if (sanitized.length === 0) {
            return res.status(400).json({ success: false, message: 'Không có câu hỏi hợp lệ để lưu!' });
        }

        let finalQuestions = sanitized;
        if (mode === 'append') {
            const existing = await QuestionBank.findOne({ room_code: room }).lean();
            finalQuestions = [...(existing?.questions || []), ...sanitized];
        }

        await QuestionBank.findOneAndUpdate(
            { room_code: room },
            { room_code: room, questions: finalQuestions, updated_at: getVietnamTimeString() },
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
        const room = (req.query.room || req.user.room_code || env.ROOM_CODE).trim().toUpperCase();
        const bank = await QuestionBank.findOne({ room_code: room }).lean();

        if (!bank || !bank.questions.length) {
            return res.status(404).json({ success: false, message: `Phòng ${room} chưa có bộ đề nào!` });
        }

        const indexedQuestions = bank.questions.map((q, idx) => ({
            source_index: idx,
            question: q.question,
            options: shuffleArray(q.options)
        }));

        const randomizedExam = shuffleArray(indexedQuestions).map((q, displayIdx) => ({
            id: displayIdx + 1,
            source_index: q.source_index,
            question: q.question,
            options: q.options
        }));

        res.json({ success: true, exam: randomizedExam });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Nộp bài và chấm điểm ở phía máy chủ
router.post('/exam/submit', requireAuth(['student']), async (req, res) => {
    try {
        const room = (req.user.room_code || env.ROOM_CODE).trim().toUpperCase();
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
        const questions = bank ? bank.questions : [];
        const answerList = Array.isArray(answers) ? answers : [];

        let answeredCount = 0;
        let correctCount = 0;

        for (const item of answerList) {
            const q = questions[item.source_index];
            if (!q) continue;
            if (item.selected_answer) {
                answeredCount++;
                const expectedText = q.options[q.correct_index];
                if (item.selected_answer === expectedText) {
                    correctCount++;
                }
            }
        }

        const totalQuestions = questions.length;
        const score = totalQuestions > 0 ? Number(((correctCount / totalQuestions) * 10).toFixed(2)) : 0;
        const submittedAt = getVietnamTimeString();

        const updatedSession = await StudentSession.findOneAndUpdate(
            { room_code: room, student_id: studentId },
            {
                status: 'submitted',
                exam_result: {
                    answered_count: answeredCount,
                    total_questions: totalQuestions,
                    correct_count: correctCount,
                    score,
                    submitted_at: submittedAt
                }
            },
            { new: true }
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

module.exports = router;
