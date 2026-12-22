const express = require('express');
const env = require('../config/env');
const { requireAuth } = require('../middleware/authMiddleware');
const { gradeShortAnswer, explainShortAnswer, isConfigured, maskedBaseUrl } = require('../services/llmService');

const router = express.Router();

// Trạng thái AI để giao diện/admin biết đã sẵn sàng chấm bằng AI hay chưa
router.get('/ai/status', requireAuth(['admin']), (_req, res) => {
    res.json({
        success: true,
        enabled: isConfigured(),
        model: isConfigured() ? env.AI_MODEL : '',
        base_url: maskedBaseUrl(),
        provider: isConfigured() && env.AI_BASE_URL.includes('openai') ? 'OpenAI-compatible' : 'OpenAI-compatible / Ollama'
    });
});

// Chấm 1 câu trả lời ngắn bằng AI (không tự động đổi điểm tổng; admin quyết định áp dụng)
router.post('/ai/grade-short', requireAuth(['admin']), async (req, res) => {
    try {
        const { question, answer_key, student_answer } = req.body || {};
        if (!String(question || '').trim() || !String(student_answer || '').trim()) {
            return res.status(400).json({ success: false, message: 'Cần cung cấp câu hỏi và trả lời của thí sinh.' });
        }
        const result = await gradeShortAnswer({ question, answerKey: answer_key, studentAnswer: student_answer });
        res.json({ success: true, ...result });
    } catch (err) {
        res.status(isConfigured() ? 502 : 503).json({ success: false, message: err.message });
    }
});

// Giải thích thêm để giám thị đối chiếu
router.post('/ai/explain', requireAuth(['admin']), async (req, res) => {
    try {
        const { question, answer_key, student_answer } = req.body || {};
        const text = await explainShortAnswer({ question, answerKey: answer_key, studentAnswer: student_answer });
        res.json({ success: true, explanation: text });
    } catch (err) {
        res.status(isConfigured() ? 502 : 503).json({ success: false, message: err.message });
    }
});

module.exports = router;