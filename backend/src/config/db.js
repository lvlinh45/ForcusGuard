const mongoose = require('mongoose');
const env = require('./env');

async function connectDatabase() {
    mongoose.set('strictQuery', true);
    await mongoose.connect(env.MONGODB_URI, {
        dbName: env.MONGODB_DB_NAME,
        serverSelectionTimeoutMS: 20000,
        family: 4
    });
    console.log(`✅ [${env.ROOM_CODE}] Đã kết nối MongoDB (database: ${env.MONGODB_DB_NAME})`);
}

module.exports = { connectDatabase };
