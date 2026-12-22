/**
 * FocusGuard — bổ sung định dạng đề thi cho parseExamFile.
 * Không thay đổi luồng DOCX/PDF/XLSX cũ; chỉ nhận thêm:
 * CSV, JSON, XLS, HTML, ODT, PPTX, ảnh (OCR cục bộ Tesseract).
 */
const XLSX = require('xlsx');
const JSZip = require('jszip');

const EXTRA_EXT = ['csv', 'json', 'xls', 'html', 'htm', 'odt', 'pptx', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];

function decode(text) {
    return String(text || '')
        .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
        .replace(/\s+/g, ' ').trim();
}
function esc(text) {
    return decode(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function detectType(raw, statements) {
    const s = String(raw || '').toLowerCase();
    if (statements >= 2 || /đúng|sai|true|false/.test(s) && /ý|a\)|b\)/.test(s)) return 'true_false';
    if (/tự luận|essay|xlk|bài làm/.test(s)) return 'essay';
    if (/trả lời ngắn|short|điền khuyết/.test(s)) return 'short_answer';
    if (/nhiều đáp án|multiple/.test(s)) return 'multiple_choice';
    return 'single_choice';
}
function optionList(raw) {
    if (Array.isArray(raw)) return raw.map((o) => (typeof o === 'string' ? esc(o) : esc(o?.text || o?.label || ''))).filter(Boolean);
    if (raw && typeof raw === 'object') return Object.keys(raw).sort().map((k) => esc(raw[k])).filter(Boolean);
    return String(raw || '').split(/[|;]/).map(esc).filter(Boolean);
}
function answerToIndex(answer, options) {
    if (typeof answer === 'number' && Number.isInteger(answer)) return answer >= 0 && answer < options.length ? answer : 0;
    const s = String(answer || '').trim().toUpperCase();
    const m = s.match(/^([A-D])\b/);
    if (m) { const i = options.findIndex((_, k) => 'ABCD'[k] === m[1]); if (i >= 0) return i; }
    const norm = (x) => decode(x).toLowerCase().replace(/[.)\s]/g, '');
    const i = options.findIndex((o) => norm(o) === norm(s));
    return i >= 0 ? i : 0;
}
/** Chuẩn hoá một câu từ JSON/CSV/Excel về đúng shape mà examRoutes.normalizeQuestionList mong đợi. */
function normalizeRaw(raw, idx) {
    const stem = raw.stem || raw.question || raw.Cau || raw['Câu hỏi'] || raw['Câu'] || '';
    const typeRaw = raw.type || raw.Loai || raw.Loại || raw.loai || '';
    const options = optionList(raw.options || raw['Đáp án A'] || raw.A || raw['A']);
    // Excel/CSV: gom A..D hoặc Đáp án A..D
    const more = [];
    for (const key of ['B', 'C', 'D', 'Đáp án B', 'Đáp án C', 'Đáp án D', 'option_b', 'option_c', 'option_d']) {
        if (raw[key] !== undefined && raw[key] !== null && String(raw[key]).trim()) more.push(esc(raw[key]));
    }
    const allOptions = options.concat(more);
    const statementsRaw = raw.statements || raw['Ý'] || [];
    const statements = Array.isArray(statementsRaw)
        ? statementsRaw.map((st) => ({ text: typeof st === 'string' ? esc(st) : esc(st?.text || st?.statement || ''), correct: Boolean(st?.correct) })).filter((s) => s.text)
        : [];
    const type = detectType(typeRaw, statements.length);
    const answer = raw.answer !== undefined ? raw.answer
        : (raw.correct_answer !== undefined ? raw.correct_answer
            : (raw['Đáp án đúng'] ?? raw['Đáp án'] ?? raw.answer_text ?? (raw.correct_index !== undefined ? raw.correct_index : '')));
    const correct_index = type === 'single_choice' || type === 'multiple_choice' ? answerToIndex(answer, allOptions) : 0;
    const correct_indexes = type === 'multiple_choice' && Array.isArray(answer)
        ? answer.map((v) => typeof v === 'number' ? v : 'ABCD'.indexOf(String(v).trim().toUpperCase())).filter((n) => n >= 0)
        : (type === 'multiple_choice' ? [correct_index] : undefined);
    return {
        number: Number(raw.number || raw.stt || raw['STT']) || idx + 1,
        source_number: Number(raw.number || raw.stt || raw['STT']) || idx + 1,
        part: raw.part || '',
        question: esc(stem), type, options: allOptions, correct_index,
        ...(correct_indexes ? { correct_indexes } : {}),
        answer: type === 'short_answer' || type === 'essay' ? esc(answer) : '',
        statements,
        explanation: esc(raw.explanation || raw['Giải thích'] || '')
    };
}

function fromStructured(data) {
    const list = Array.isArray(data) ? data
        : (Array.isArray(data?.questions) ? data.questions
            : (data?.questions && typeof data.questions === 'object' ? Object.values(data.questions) : []));
    return list.map(normalizeRaw);
}

/** CSV có header tiếng Việt hoặc tiếng Anh; không có header thì dùng cột 1..7. */
function optIdx(head, n) {
    const exact = ['đáp án ' + n, 'option ' + n, n + ')', n];
    for (const key of exact) {
        const i = head.indexOf(key);
        if (i >= 0) return i;
    }
    return -1;
}

function parseCsv(buffer) {
    let text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], field = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
            else field += c;
        } else if (c === '"') quoted = true;
        else if (c === ',') { row.push(field); field = ''; }
        else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
        else if (c !== '\r') field += c;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    const clean = rows.map((r) => r.map((c) => String(c).trim())).filter((r) => r.some(Boolean));
    if (!clean.length) return [];
    const head = clean[0].map((h) => h.toLowerCase());
    const hasHeader = /câu|question|stt|type|loại/.test(head.join(' '));
    if (!hasHeader) {
        return clean.map((r, i) => normalizeRaw({
            number: r[0], question: r[1], type: r[2], options: [r[3], r[4], r[5], r[6]], answer: r[7]
        }, i));
    }
    const idx = (...names) => head.findIndex((h) => names.some((n) => h.includes(n)));
    const iNum = idx('stt', 'câu', 'number'), iStem = idx('câu hỏi', 'question', 'nội dung');
    const iType = head.indexOf('loại') >= 0 ? head.indexOf('loại') : idx('type');
    const iAns = head.indexOf('đáp án đúng') >= 0 ? head.indexOf('đáp án đúng') : idx('answer', 'correct', 'đáp án');
    const iOpts = ['a', 'b', 'c', 'd'].map((n) => optIdx(head, n));
    return clean.slice(1).map((r, i) => normalizeRaw({
        number: r[iNum] || i + 1,
        question: r[iStem] ?? r[iNum + 1],
        type: iType >= 0 ? r[iType] : '',
        options: iOpts.map((k) => k >= 0 ? r[k] : '').filter(Boolean),
        answer: iAns >= 0 ? r[iAns] : ''
    }, i));
}

/** XLS/XLSX qua SheetJS — cùng form chuẩn với CSV/JSON. */
function parseSpreadsheet(buffer) {
    const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
    const out = [];
    for (const name of wb.SheetNames) {
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' });
        const clean = rows.map((r) => r.map((c) => String(c).trim())).filter((r) => r.some(Boolean));
        if (!clean.length) continue;
        const head = clean[0].map((h) => h.toLowerCase());
        const hasHeader = /câu|question|stt|type|loại/.test(head.join(' '));
        const data = hasHeader ? clean.slice(1) : clean;
        for (let i = 0; i < data.length; i++) {
            const r = data[i];
            if (hasHeader) {
                const idx = (...names) => head.findIndex((h) => names.some((n) => h.includes(n)));
                const iNum = idx('stt', 'câu', 'number'), iStem = idx('câu hỏi', 'question', 'nội dung');
                out.push(normalizeRaw({
                    number: r[iNum] || i + 1, question: r[iStem] ?? r[iNum + 1],
                    type: r[idx('loại', 'type')] || '',
                    options: ['a','b','c','d'].map((n) => optIdx(head, n)).map((k) => k >= 0 ? r[k] : '').filter(Boolean),
                    answer: r[(head.indexOf('đáp án đúng') >= 0 ? head.indexOf('đáp án đúng') : idx('answer', 'correct', 'đáp án'))] || ''
                }, out.length));
            } else {
                out.push(normalizeRaw({ number: r[0], question: r[1], type: r[2], options: [r[3], r[4], r[5], r[6]], answer: r[7] }, out.length));
            }
        }
    }
    return out;
}

function xmlToParagraphs(xml, tagRe) {
    return String(xml || '')
        .replace(/<\?[\s\S]*?\?>/g, '')
        .split(tagRe)
        .map((p) => decode(p.replace(/<[^>]+>/g, ' ')))
        .filter(Boolean)
        .map((t) => `<p>${esc(t)}</p>`);
}

async function parseOdt(buffer) {
    const zip = await JSZip.loadAsync(buffer);
    const xml = await zip.file('content.xml').async('string');
    return xmlToParagraphs(xml, /<\/(?:text:p|text:h)>/i);
}
async function parsePptx(buffer) {
    const zip = await JSZip.loadAsync(buffer);
    const blocks = [];
    for (const name of Object.keys(zip.files)) {
        if (/^ppt\/slides\/slide\d+\.xml$/.test(name)) {
            const xml = await zip.files[name].async('string');
            blocks.push(...xmlToParagraphs(xml, /<\/a:p>/i));
        }
    }
    return blocks;
}

/** OCR ảnh đề bằng Tesseract chạy cục bộ — không gửi ảnh lên dịch vụ bên ngoài. */
async function parseImage(buffer) {
    const { createWorker } = require('tesseract.js');
    const worker = await createWorker('vie+eng', 1, { logger: () => {} });
    try {
        const { data } = await worker.recognize(buffer);
        return String(data.text || '').split(/\n{1,}/).map((l) => decode(l)).filter(Boolean).map((t) => `<p>${esc(t)}</p>`);
    } finally { await worker.terminate(); }
}

async function parseUniversal({ buffer, ext, roomCode, warnings }) {
    if (ext === 'json') {
        const data = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
        return { questions: fromStructured(data), blocks: [] };
    }
    if (ext === 'csv') return { questions: parseCsv(buffer), blocks: [] };
    if (ext === 'xls' || ext === 'xlsx') return { questions: parseSpreadsheet(buffer), blocks: [] };
    if (ext === 'html' || ext === 'htm') {
        return { questions: [], blocks: String(buffer.toString('utf8').replace(/^\uFEFF/, ''))
            .replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
            .split(/<\/(?:p|div|li|tr|h[1-6])>/i).map((b) => `<p>${esc(b.replace(/<[^>]+>/g, ' '))}</p>`).filter((b) => decode(b)) };
    }
    if (ext === 'odt') return { questions: [], blocks: await parseOdt(buffer) };
    if (ext === 'pptx') return { questions: [], blocks: await parsePptx(buffer) };
    if (IMAGE_EXT.includes(ext)) {
        warnings.push('Ảnh được đọc bằng OCR cục bộ — hãy kiểm tra lại ký tự toán học và số liệu.');
        const blocks = await parseImage(buffer);
        const text = (blocks || []).join(' ');
        // Ảnh chụp chỉ có đề bài (không có phương án/đáp án) → giữ lại dạng tự luận.
        if (blocks.length && !/(?:Câu|câu)\s*\d|[A-D][.)]\s/.test(text)) {
            return { questions: [normalizeRaw({ question: text, type: 'essay' }, 0)], blocks: [] };
        }
        return { questions: [], blocks };
    }
    return { questions: [], blocks: [] };
}

module.exports = { EXTRA_EXT, IMAGE_EXT, parseUniversal, normalizeRaw, fromStructured };
