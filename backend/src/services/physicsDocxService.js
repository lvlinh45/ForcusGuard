/**
 * Đọc đề Word theo cấu trúc đề THPT (4 phần: trắc nghiệm / đúng-sai / trả lời ngắn / tự luận).
 * - Đáp án lấy từ các bảng "Đáp án" ở cuối tệp.
 * - Ảnh trong câu được tách thành file thật, giữ nguyên và nhúng lại đúng câu.
 * - Ký tự toán học (π, λ, ω, S₁, 10⁸, ⇒...) đổi sang LaTeX $...$ để không lỗi font.
 */
const mammoth = require('mammoth');
const { extractDataUriImages } = require('../utils/examMediaStorage');

const SECTION_RE = /^PHẦN\s*([IVX]+)\s*[.:\-]/i;
const QUESTION_RE = /^Câu\s*(\d{1,3})\s*(?:\(|[.):-])?/i;

function decode(text) {
    return String(text || '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
        .replace(/\s+/g, ' ')
        .trim();
}

function stripTags(html) {
    return decode(String(html || '').replace(/<img\b[^>]*>/gi, ' [ảnh] ').replace(/<[^>]+>/g, ' '));
}

function sanitize(html) {
    return String(html || '')
        .replace(/<\s*(script|iframe|object|embed|link|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
        .replace(/<\s*(script|iframe|object|embed|link|style)[^>]*\/?>/gi, '')
        .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, '')
        .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, '')
        .replace(/javascript:/gi, '');
}

/* ---------- Đổi ký tự đặc biệt sang LaTeX ---------- */
const MATH_SYMBOLS = [
    [/⇔/g, '$\\Leftrightarrow$'], [/⇒/g, '$\\Rightarrow$'], [/→/g, '$\\to$'],
    [/∈/g, '$\\in$'], [/∉/g, '$\\notin$'], [/√/g, '$\\sqrt{\\ }$'],
    [/×/g, '$\\times$'], [/±/g, '$\\pm$'], [/≠/g, '$\\ne$'], [/≤/g, '$\\le$'], [/≥/g, '$\\ge$'],
    [/Δ/g, '$\\Delta$'], [/Ω/g, '$\\Omega$'], [/φ/g, '$\\varphi$'], [/λ/g, '$\\lambda$'],
    [/ω/g, '$\\omega$'], [/π/g, '$\\pi$'], [/α/g, '$\\alpha$'], [/β/g, '$\\beta$'],
    [/γ/g, '$\\gamma$'], [/θ/g, '$\\theta$'], [/μ/g, '$\\mu$'], [/σ/g, '$\\sigma$'],
    [/½/g, '$\\frac{1}{2}$'], [/¼/g, '$\\frac{1}{4}$'], [/¾/g, '$\\frac{3}{4}$'],
    [/⁰/g, '$^{0}$'], [/¹/g, '$^{1}$'], [/²/g, '$^{2}$'], [/³/g, '$^{3}$'],
    [/⁴/g, '$^{4}$'], [/⁵/g, '$^{5}$'], [/⁶/g, '$^{6}$'], [/⁷/g, '$^{7}$'],
    [/⁸/g, '$^{8}$'], [/⁹/g, '$^{9}$'], [/⁺/g, '$^{+}$'], [/⁻/g, '$^{-}$'],
    [/₀/g, '$_{0}$'], [/₁/g, '$_{1}$'], [/₂/g, '$_{2}$'], [/₃/g, '$_{3}$'],
    [/₄/g, '$_{4}$'], [/₅/g, '$_{5}$'], [/₆/g, '$_{6}$'], [/₇/g, '$_{7}$'],
    [/₈/g, '$_{8}$'], [/₉/g, '$_{9}$'],
];

function latexifyText(text) {
    let s = String(text || '');
    for (const [re, value] of MATH_SYMBOLS) s = s.replace(re, value);
    // Hàm toán viết thẳng (đẹp hơn trong KaTeX)
    s = s.replace(/\b(cos|sin|tan|cot|ln|log|exp)\b/g, (m) => `$\\${m}$`);
    return s;
}

/** Chuyển ký tự đặc biệt trong một đoạn HTML, không đụng vào thẻ <img>, <br> ... */
function latexifyHtml(html) {
    return String(html || '')
        .split(/(<[^>]+>)/g)
        .map((part) => (part.startsWith('<') ? part : latexifyText(part)))
        .join('');
}

/* ---------- Đọc bảng đáp án ---------- */
function tableRows(tableHtml) {
    const rows = [];
    const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let r;
    while ((r = rowRe.exec(tableHtml))) {
        const cells = [];
        const cellRe = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
        let c;
        while ((c = cellRe.exec(r[1]))) cells.push(stripTags(c[1]));
        if (cells.length) rows.push(cells);
    }
    return rows;
}

function readAnswerTables(answerHtml) {
    const answers = { single: {}, short: {}, tf: {} };
    const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
    let t;
    while ((t = tableRe.exec(answerHtml))) {
        const rows = tableRows(t[0]);
        if (rows.length < 2) continue;
        const head = rows[0];
        const second = rows[1];

        // Đúng/Sai: Câu | Ý a) | Ý b) | Ý c) | Ý d)
        if (/^Câu$/i.test(head[0]) && /Ý\s*a/i.test(head[1] || '')) {
            for (let i = 1; i < rows.length; i++) {
                const m = String(rows[i][0] || '').match(/Câu\s*(\d{1,3})/i);
                if (!m) continue;
                answers.tf[Number(m[1])] = [1, 2, 3, 4].map((j) => {
                    const v = String(rows[i][j] || '').toLowerCase();
                    return v.startsWith('đúng') || v === 'đ' || v === 'd' || v === 'true';
                });
            }
            continue;
        }

        if (!/^Câu$/i.test(head[0]) || !/^(?:ĐA|Đáp án|ĐÁP ÁN)$/i.test(second[0] || '')) continue;
        const values = second.slice(1);
        const isLetters = values.length >= 2 && values.every((v) => /^[A-D]$/i.test(v));
        for (let i = 1; i < head.length && i - 1 < values.length; i++) {
            const n = String(head[i]).match(/(\d{1,3})/);
            if (!n) continue;
            const num = Number(n[1]);
            if (isLetters) answers.single[num] = values[i - 1].toUpperCase();
            else answers.short[num] = values[i - 1];
        }
        // Các bảng tiếp theo (Câu 9..16, Câu 1..4) nằm trong cùng <table>
        for (let r = 2; r + 1 < rows.length; r += 2) {
            const nums = rows[r];
            const vals = rows[r + 1];
            if (!/^Câu$/i.test(nums[0] || '') || !/^(?:ĐA|Đáp án|ĐÁP ÁN)$/i.test(vals[0] || '')) continue;
            const letters = vals.slice(1);
            const lettersMode = letters.length >= 2 && letters.every((v) => /^[A-D]$/i.test(v));
            for (let i = 1; i < nums.length && i - 1 < letters.length; i++) {
                const n = String(nums[i]).match(/(\d{1,3})/);
                if (!n) continue;
                const num = Number(n[1]);
                if (lettersMode) answers.single[num] = letters[i - 1].toUpperCase();
                else answers.short[num] = letters[i - 1];
            }
        }
    }
    return answers;
}

/* ---------- Đọc bảng/văn bản đáp án ở cuối đề ---------- */
/**
 * Mẫu bố cục mới: nội dung đề đến chữ HẾT, bên dưới là phần đáp án dạng chữ:
 *   PHẦN II ... • Câu 1: a) Đúng | b) Sai (...) | c) Đúng ...
 *   PHẦN III ... • Câu 2: 510  (giải thích)
 *   PHẦN IV ... Câu 1 (1,5 điểm): • các bước chấm
 */
function readAnswerText(answerHtml) {
    const out = { single: {}, tf: {}, short: {}, essay: {} };
    const blocks = String(answerHtml || '')
        .replace(/\r/g, '')
        .split(/<\/(?:p|div|li|h[1-6]|tr|table)>|<br\s*\/?>/i)
        .map((b) => stripTags(b))
        .filter(Boolean);

    let part = '';
    let essayNumber = null;
    for (const text of blocks) {
        const sec = text.match(/^PHẦN\s*([IVX]+)/i);
        if (sec) {
            part = sec[1].toUpperCase();
            essayNumber = null;
            continue;
        }
        if (/^ĐÁP ÁN/i.test(text) || /HƯỚNG DẪN CHẤM/i.test(text)) continue;

        if (part === 'II') {
            const segments = text.split(/(?:^|\s*[•|]\s*)Câu\s*(\d{1,3})\s*:/i);
            for (let i = 1; i < segments.length; i += 2) {
                const num = Number(segments[i]);
                const body = segments[i + 1] || '';
                // Có đề ghi mỗi ý một dòng: giữ các ý đã đọc được từ dòng trước.
                const flags = out.tf[num] || [false, false, false, false];
                const re = /([a-d])\s*\)\s*(Đúng|Sai|Đ|S)\b/gi;
                let m;
                while ((m = re.exec(body))) {
                    const idx = m[1].toLowerCase().charCodeAt(0) - 97;
                    if (idx >= 0 && idx < 4) flags[idx] = /^(đúng|đ)$/i.test(m[2]);
                }
                out.tf[num] = flags;
            }
            continue;
        }

        if (part === 'III') {
            const re = /(?:^|\s*[•|]\s*)Câu\s*(\d{1,3})\s*:\s*(.+)$/i;
            const m = text.match(re);
            if (m) {
                const value = m[2].split(/\s{2,}|\(/)[0].trim().replace(/[.;]+$/, '');
                if (value) out.short[Number(m[1])] = value;
            }
            continue;
        }

        if (part === 'IV') {
            const head = text.match(/^Câu\s*(\d{1,3})\b/i);
            if (head) {
                essayNumber = Number(head[1]);
                out.essay[essayNumber] = out.essay[essayNumber] || '';
                continue;
            }
            if (essayNumber) {
                out.essay[essayNumber] += (out.essay[essayNumber] ? ' ' : '') + text.replace(/^[•\-]\s*/, '');
            }
            continue;
        }

        // PHẦN I in dạng chữ: "• Câu 1: C"
        if (part === 'I') {
            const m = text.match(/(?:^|\s*[•|]\s*)Câu\s*(\d{1,3})\s*:\s*([A-D])\b/i);
            if (m) out.single[Number(m[1])] = m[2].toUpperCase();
        }
    }
    return out;
}

/* ---------- Tách phương án nằm cùng một dòng ---------- */
function splitInlineOptions(text) {
    const re = /(?:^|\s+)([A-D])[.)\-:]\s+/g;
    const marks = [];
    let m;
    while ((m = re.exec(text))) marks.push({ letter: m[1], start: re.lastIndex });
    if (marks.length < 2) return null;
    return marks.map((mark, idx) => ({
        letter: mark.letter,
        text: text.slice(mark.start, idx + 1 < marks.length ? marks[idx + 1].start - 3 : undefined).trim()
    }));
}

/**
 * @returns {Promise<{questions: Array, warnings: string[], format: string}>}
 */
async function parseStructuredDocx(buffer, roomCode) {
    const warnings = [];
    const result = await mammoth.convertToHtml({ buffer }, { styleMap: ['u => u'] });
    const html = String(result.value || '');

    // Cắt đề đúng tại chữ HẾT ngay trước phần đáp án (không cắt nhầm ở HẾT của lời giải).
    const answerIdx = html.search(/ĐÁP\s*ÁN|HƯỚNG\s*DẪN\s*CHẤM/i);
    let splitIdx = -1;
    if (answerIdx >= 0) {
        const before = html.slice(0, answerIdx).toLowerCase();
        const lastHet = Math.max(before.lastIndexOf('hết'), before.lastIndexOf('het'));
        splitIdx = lastHet >= 0 ? lastHet : answerIdx;
    } else {
        splitIdx = html.search(/HẾT/i);
    }
    const examHtml = splitIdx >= 0 ? html.slice(0, splitIdx) : html;
    const answerHtml = splitIdx >= 0 ? html.slice(splitIdx) : '';
    const answers = readAnswerTables(answerHtml);
    const textAnswers = readAnswerText(answerHtml);
    for (const key of ['single', 'tf', 'short']) Object.assign(answers[key], textAnswers[key]);
    answers.essay = textAnswers.essay;

    // Tách block, lưu ảnh thành file thật ngay từ đầu
    const blocks = String(examHtml)
        .replace(/\r/g, '')
        .split(/<\/(?:p|div|li|h[1-6]|tr|table)>|<br\s*\/?>/i)
        .map((b) => extractDataUriImages(b, roomCode).html.trim())
        .filter((b) => stripTags(b) || /<img/i.test(b));

    const questions = [];
    let current = null;
    let part = '';
    let localNumber = 0;

    const flush = () => {
        if (!current) return;
        const q = current;
        current = null;
        const htmlBody = sanitize(latexifyHtml(q.html))
            .replace(/^(?:<\/[a-z][a-z0-9]*>\s*)+/i, '')
            .replace(/^(?:<br\s*\/?>\s*)+/i, '')
            .trim();

        if (q.type === 'single_choice' && q.options.length >= 2) {
            const correctLetter = answers.single[q.number] || '';
            let correctIndex = q.options.findIndex((o) => o.letter === correctLetter);
            if (correctIndex < 0) {
                warnings.push(`Câu ${q.number}: không có đáp án trong bảng, tạm lấy phương án đầu.`);
                correctIndex = 0;
            }
            questions.push({
                number: questions.length + 1, source_number: q.number, part,
                question: htmlBody, type: 'single_choice',
                options: q.options.map((o) => sanitize(latexifyHtml(o.text))),
                correct_index: correctIndex, answer: '', statements: []
            });
            return;
        }

        if (q.type === 'true_false' && q.statements.length >= 2) {
            const flags = answers.tf[q.number] || [];
            questions.push({
                number: questions.length + 1, source_number: q.number, part,
                question: htmlBody, type: 'true_false', options: [], correct_index: 0, answer: '',
                statements: q.statements.map((s, i) => ({
                    text: sanitize(latexifyHtml(s.text)), correct: Boolean(flags[i])
                }))
            });
            return;
        }

        if (q.type === 'short_answer') {
            questions.push({
                number: questions.length + 1, source_number: q.number, part,
                question: htmlBody, type: 'short_answer', options: [], correct_index: 0,
                answer: decode(answers.short[q.number] || ''), statements: []
            });
            return;
        }

        questions.push({
            number: questions.length + 1, source_number: q.number, part,
            question: htmlBody, type: 'essay', options: [], correct_index: 0,
            answer: decode(answers.essay[q.number] || ''), statements: []
        });
    };

    for (const block of blocks) {
        const text = stripTags(block);

        const sec = text.match(SECTION_RE);
        if (sec) {
            flush();
            const roman = sec[1].toUpperCase();
            part = roman === 'I' ? 'I' : roman === 'II' ? 'II' : roman === 'III' ? 'III' : 'IV';
            continue;
        }

        const qMatch = text.match(QUESTION_RE);
        if (qMatch && part) {
            flush();
            localNumber = Number(qMatch[1]);
            const cleanBlock = sanitize(block).replace(/^(?:<[^>]+>\s*)*Câu\s*\d{1,3}\s*(?:\([^)]*\))?\s*[.):-]?\s*/i, '');
            current = {
                number: localNumber,
                type: part === 'I' ? 'single_choice' : part === 'II' ? 'true_false' : part === 'III' ? 'short_answer' : 'essay',
                html: cleanBlock, options: [], statements: []
            };
            // Phần đầu dòng có thể đã chứa các phương án
            const inline = splitInlineOptions(stripTags(cleanBlock));
            if (inline && current.type === 'single_choice') {
                const first = inline[0].start;
                const prefixHtml = stripTags(cleanBlock).slice(0, first - 3).trim();
                if (prefixHtml && !current.html.includes(prefixHtml.slice(0, 20))) {
                    // Giữ nguyên HTML của phần câu hỏi (bỏ phần phương án)
                    const plainNeeded = prefixHtml.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    current.html = current.html.split(plainNeeded)[0] || current.html;
                }
                current.options = inline;
            }
            continue;
        }

        if (!current) continue;

        // Phương án: một dòng hoặc nhiều phương án trên cùng dòng
        if (current.type === 'single_choice') {
            const inline = splitInlineOptions(text);
            if (inline) {
                current.options.push(...inline);
                continue;
            }
            const one = text.match(/^([A-D])[.):-]\s*(.*)$/i);
            if (one) {
                current.options.push({ letter: one[1].toUpperCase(), text: one[2] });
                const img = sanitize(block).match(/<img\b[^>]*>/i);
                if (img) current.options[current.options.length - 1].text += ` ${img[0]}`;
                continue;
            }
        }

        // Ý đúng/sai a) b) c) d)
        if (current.type === 'true_false') {
            const tf = text.match(/^([a-d])[.):-]\s*(.+)$/i);
            if (tf) {
                current.statements.push({ text: tf[2].trim(), correct: false });
                continue;
            }
        }

        // Ảnh và dòng nối tiếp của câu hỏi
        current.html += `<br>${sanitize(block)}`;
    }
    flush();

    return {
        format: 'docx',
        warnings,
        questions: questions.filter((q) => stripTags(q.question).length > 3 || /<img/i.test(q.question))
    };
}

module.exports = { parseStructuredDocx, latexifyHtml, latexifyText };
