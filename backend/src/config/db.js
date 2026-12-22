const mongoose = require('mongoose');
const env = require('./env');

// Atlas free tier (M0) có thể Paused/đang Resume: node primary mất bản ghi DNS trong vài phút.
// Thay vì crash để Docker restart liên tục, ta thử lại có backoff và tự kết nối khi Atlas trở lại.
const RETRY_DELAY_MS = Number(process.env.DB_RETRY_DELAY_MS || 5000);
const MAX_ATTEMPTS = Number(process.env.DB_MAX_ATTEMPTS || 0); // 0 = thử mãi

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function connectDatabase() {
    mongoose.set('strictQuery', true);
    const options = {
        dbName: env.MONGODB_DB_NAME,
        // Chọn server nhanh: nếu Atlas không phản hồi thì báo lỗi sớm thay vì treo request 20s
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 10000,
        socketTimeoutMS: 20000,
        // Giữ sẵn kết nối ấm trong pool: Atlas (nhất là M0 dùng chung) sẽ mất 0.5-3s
        // nếu phải bắt tay TLS lại từ đầu cho mỗi lần ghi vi phạm
        minPoolSize: 5,
        maxPoolSize: 50,
        waitQueueTimeoutMS: 10000,
        heartbeatFrequencyMS: 10000,
        retryWrites: true,
        // Ép IPv4: nhiều mạng Việt Nam bị treo vài giây khi thử IPv6 trước khi fallback
        family: 4
    };

    for (let attempt = 1; ; attempt += 1) {
        try {
            await mongoose.connect(env.MONGODB_URI, options);
            console.log(`✅ [${env.ROOM_CODE}] Đã kết nối MongoDB (database: ${env.MONGODB_DB_NAME}) - lần thử ${attempt}`);
            return;
        } catch (err) {
            const reason = String(err.message || err).split('\n')[0];
            console.error(`⚠️  [${env.ROOM_CODE}] Kết nối MongoDB thất bại (lần ${attempt}): ${reason}`);
            if (MAX_ATTEMPTS > 0 && attempt >= MAX_ATTEMPTS) throw err;
            console.error(`   → Atlas có thể đang Paused/Resume hoặc IP chưa whitelist. Thử lại sau ${RETRY_DELAY_MS / 1000}s...`);
            await mongoose.disconnect().catch(() => {});
            await sleep(RETRY_DELAY_MS);
        }
    }
}

module.exports = { connectDatabase };
