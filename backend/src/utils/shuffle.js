/**
 * Fisher-Yates unbiased in-place array shuffle (returns a new shuffled copy).
 */
function shuffleArray(source) {
    const array = [...source];
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

module.exports = { shuffleArray, shuffleArraySeeded, hashSeed, pickExamCode };

function hashSeed(text) {
    let h = 2166136261;
    const str = String(text || '');
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function mulberry32(seed) {
    let a = seed >>> 0;
    return function next() {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Xáo mảng có hạt giống (deterministic): cùng student + cùng mã đề luôn ra cùng thứ tự,
 * nên thí sinh tải lại trang không bị đổi đề giữa chừng.
 */
function shuffleArraySeeded(source, seed) {
    const array = [...source];
    const random = mulberry32(hashSeed(seed));
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

/**
 * Mã đề dạng 101, 102, ... Gán cho thí sinh theo student_id nên cố định suốt kỳ thi.
 */
function pickExamCode(seedText, codeCount) {
    const total = Math.max(1, Number(codeCount) || 1);
    const index = hashSeed(seedText) % total;
    return 101 + index;
}
