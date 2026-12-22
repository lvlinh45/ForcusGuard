function getVietnamDateParts(dateInput = new Date()) {
    const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(date.getTime())) return null;

    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    }).formatToParts(date);

    const map = {};
    for (const p of parts) {
        if (p.type !== 'literal') map[p.type] = p.value;
    }
    return map;
}

function getVietnamTimeString(dateInput = new Date()) {
    const map = getVietnamDateParts(dateInput);
    if (!map) return '';
    return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second}`;
}

function getVietnamIsoString(dateInput = new Date()) {
    const map = getVietnamDateParts(dateInput);
    if (!map) return '';
    return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}:${map.second}+07:00`;
}

module.exports = {
    getVietnamTimeString,
    getVietnamIsoString,
    vnStringToEpoch
};

/** Chuyển "YYYY-MM-DD HH:mm[:ss]" (giờ Việt Nam) sang epoch ms. */
function vnStringToEpoch(text) {
    const m = String(text || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return null;
    const epoch = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) - 7, Number(m[5]), Number(m[6] || 0));
    return Number.isNaN(epoch) ? null : epoch;
}
