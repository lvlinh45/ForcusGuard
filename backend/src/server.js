const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');

const env = require('./config/env');
const { connectDatabase } = require('./config/db');
const { ensureUploadDir } = require('./utils/snapshotStorage');
const { seedInitialData } = require('./services/seedService');
const { registerSocketHandlers } = require('./socket/socketHandler');
const { startDeadlineWatcher } = require('./services/examGradingService');

const roomRoutes = require('./routes/roomRoutes');
const authRoutes = require('./routes/authRoutes');
const examRoutes = require('./routes/examRoutes');
const adminRoutes = require('./routes/adminRoutes');
const aiRoutes = require('./routes/aiRoutes');

async function bootstrap() {
    ensureUploadDir();
    await connectDatabase();
    await seedInitialData();

    const app = express();
    const server = http.createServer(app);
    const io = new Server(server, {
        cors: { origin: '*' }
    });

    app.set('io', io);
    app.use(cors());
    app.use(express.json({ limit: '10mb' }));

    app.use('/api', roomRoutes);
    app.use('/api', authRoutes);
    app.use('/api', examRoutes);
    app.use('/api', adminRoutes);
    app.use('/api', aiRoutes);

    registerSocketHandlers(io);
    startDeadlineWatcher(io);

    server.listen(env.PORT, '0.0.0.0', () => {
        console.log(`🚀 [${env.ROOM_CODE}] FocusGuard Backend chạy tại cổng ${env.PORT}`);
    });
}

bootstrap().catch((err) => {
    console.error('❌ Lỗi khởi động FocusGuard Backend:', err);
    process.exit(1);
});
