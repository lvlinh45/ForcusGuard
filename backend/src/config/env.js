const path = require('path');
const dotenv = require('dotenv');

// Load .env from project root if running locally outside Docker
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

function parseCliArgs(argv) {
    const args = {};
    for (let i = 0; i < argv.length; i++) {
        if (argv[i].startsWith('--')) {
            const key = argv[i].slice(2);
            const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : 'true';
            args[key] = val;
        }
    }
    return args;
}

const cli = parseCliArgs(process.argv.slice(2));
const PORT = Number(cli.port || process.env.PORT || 5000);
const ROOM_CODE = (cli.room || process.env.ROOM_CODE || 'PHONG1').trim().toUpperCase();

const env = {
    PORT,
    ROOM_CODE,
    MONGODB_URI: process.env.MONGODB_URI || '',
    MONGODB_DB_NAME: process.env.MONGODB_DB_NAME || 'focusguard',
    ADMIN_USER: process.env.ADMIN_USER || 'admin',
    ADMIN_PASS: process.env.ADMIN_PASS || 'focusguard@2026',
    AUTH_SECRET: process.env.AUTH_SECRET || 'focusguard_dev_secret_change_me',
    AUTO_LOCK_THRESHOLD: Number(process.env.AUTO_LOCK_THRESHOLD || 5),
    HEARTBEAT_TIMEOUT_MS: Number(process.env.HEARTBEAT_TIMEOUT_MS || 15000),
    UPLOAD_DIR: path.resolve(
        __dirname,
        '../..',
        process.env.UPLOAD_DIR || './uploads/snapshots'
    )
};

if (!env.MONGODB_URI) {
    console.error('❌ Thiếu biến môi trường MONGODB_URI! Vui lòng cấu hình trong .env');
    process.exit(1);
}

module.exports = env;
