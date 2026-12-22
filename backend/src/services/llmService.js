/**
 * AI chấm bài trả lời ngắn.
 *
 * Dùng API tương thích OpenAI (`/v1/chat/completions`) nên chạy được với:
 * - OpenAI / Azure OpenAI (chỉ cần đổi AI_BASE_URL)
 * - Ollama local (AI_BASE_URL=http://localhost:11434/v1, AI_API_KEY=ollama) -> không cần internet
 *
 * Khi chưa cấu hình (AI_ENABLED=false) thì mọi hàm ném lỗi rõ ràng, luồng chấm thường vẫn chạy bình thường.
 */
const env = require('../config/env');

function isConfigured() {
    return Boolean(env.AI_ENABLED && env.AI_API_KEY && env.AI_BASE_URL);
}

function maskedBaseUrl() {
    return isConfigured() ? env.AI_BASE_URL : '';
}

async function chatCompletion({ system, user, maxTokens = 300, json = false }) {
    if (!isConfigured()) {
        throw new Error('AI chưa được cấu hình. Hãy đặt AI_ENABLED=true và AI_API_KEY (xem .env.example).');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.AI_TIMEOUT_MS);
    try {
        const payload = {
            model: env.AI_MODEL,
            messages: [
                { role: 'system', content: system },
                { role: 'user', content: user }
            ],
            temperature: 0,
            max_tokens: maxTokens
        };
        if (json) payload.response_format = { type: 'json_object' };

        const res = await fetch(`${env.AI_BASE_URL}/chat/completions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${env.AI_API_KEY}`
            },
            body: JSON.stringify(payload),
            signal: controller.signal
        });

        const raw = await res.text();
        if (!res.ok) {
            throw new Error(`AI trả về HTTP ${res.status}: ${String(raw).slice(0, 200)}`);
        }

        let data;
        try {
            data = JSON.parse(raw);
        } catch {
            throw new Error('AI trả về phản hồi không phải JSON hợp lệ.');
        }
        const content = data?.choices?.[0]?.message?.content;
        if (!content) throw new Error('AI không trả về nội dung (choices[0].message.content rỗng).');
        return String(content).trim();
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Chấm 1 câu trả lời ngắn.
 * @returns {Promise<{verdict: 'correct'|'partial'|'incorrect', score: number, reason: string}>}
 */
async function gradeShortAnswer({ question, answerKey, studentAnswer }) {
    const system = [
        'Bạn là giám thị chấm bài thi. Chỉ trả về JSON hợp lệ dạng',
        '{"verdict":"correct|partial|incorrect","score":0..1,"reason":"giải thích ngắn tiếng Việt"}.',
        'Điểm 1 = đúng hoàn toàn, 0.5 = thiếu một phần, 0 = sai. Chấp nhận cách viết tương đương về hoá học/toán học.'
    ].join(' ');

    const user = [
        `Câu hỏi: ${String(question || '').slice(0, 1500)}`,
        `Đáp án chuẩn: ${String(answerKey || '').slice(0, 400)}`,
        `Trả lời của thí sinh: ${String(studentAnswer || '').slice(0, 400)}`
    ].join('\n');

    const text = await chatCompletion({ system, user, maxTokens: 300, json: true });

    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch {
        throw new Error('AI trả về JSON không đúng định dạng yêu cầu.');
    }

    const score = Math.max(0, Math.min(1, Number(parsed.score) || 0));
    const verdict = parsed.verdict === 'correct' || parsed.verdict === 'partial'
        ? parsed.verdict
        : (score >= 0.9 ? 'correct' : score > 0 ? 'partial' : 'incorrect');

    return {
        verdict,
        score: Number(score.toFixed(2)),
        reason: String(parsed.reason || '').slice(0, 300)
    };
}

/**
 * Gợi ý giải thích ngắn cho giám thị (tuỳ chọn, không bắt buộc).
 */
async function explainShortAnswer({ question, answerKey, studentAnswer }) {
    const system = 'Bạn là trợ lý giảng dạy. Trả về tối đa 2 câu tiếng Việt, rõ ràng, không dùng markdown.';
    const user = [
        `Câu hỏi: ${String(question || '').slice(0, 1200)}`,
        `Đáp án: ${String(answerKey || '').slice(0, 400)}`,
        `Thí sinh trả lời: ${String(studentAnswer || '').slice(0, 400)}`
    ].join('\n');
    return chatCompletion({ system, user, maxTokens: 200 });
}

module.exports = { isConfigured, maskedBaseUrl, chatCompletion, gradeShortAnswer, explainShortAnswer };