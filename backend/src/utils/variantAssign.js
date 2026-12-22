const { hashSeed } = require('./shuffle');

function naturalCompare(a, b) {
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Gán mã đề cho danh sách SBD đã sắp xếp.
 * Mã lặp theo hash của SBD (ổn định), nhưng nếu rơi vào 2 SBD sát nhau thì đổi sang mã khác.
 * @returns {{map: Map<string,string>, window:number, conflicts:Array}}
 */
function assignExamCodes(studentIds, codes) {
    const list = [...new Set((studentIds || []).map((s) => String(s).trim().toUpperCase()).filter(Boolean))].sort(naturalCompare);
    const allCodes = [...new Set((codes || []).map((c) => String(c).trim()).filter(Boolean))].sort(naturalCompare);
    const map = new Map();
    if (!allCodes.length) return { map, window: 0, conflicts: [] };

    // Cửa sổ tối đa = số mã - 1; với 2 mã chỉ đảm bảo 2 SBD liên tiếp khác nhau.
    const window = Math.min(2, allCodes.length - 1);

    for (let i = 0; i < list.length; i++) {
        const sid = list[i];
        const used = new Set();
        for (let d = 1; d <= window; d++) {
            for (const j of [i - d, i + d]) {
                if (j >= 0 && j < list.length && map.has(list[j])) used.add(map.get(list[j]));
            }
        }
        const offset = hashSeed(sid) % allCodes.length;
        const rotated = allCodes.slice(offset).concat(allCodes.slice(0, offset));
        const chosen = rotated.find((c) => !used.has(c)) || rotated[0];
        map.set(sid, chosen);
    }

    const conflicts = [];
    for (let i = 0; i < list.length; i++) {
        for (let d = 1; d <= window; d++) {
            const j = i + d;
            if (j < list.length && map.get(list[i]) === map.get(list[j])) {
                conflicts.push(`${list[i]}=${list[j]} (${map.get(list[i])})`);
            }
        }
    }
    return { map, window, conflicts };
}

module.exports = { assignExamCodes, naturalCompare };
