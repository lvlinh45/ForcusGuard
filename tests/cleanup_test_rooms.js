// Dọn dữ liệu phòng test và media không còn được đề nào tham chiếu.
const fs = require('fs');
const path = require('path');
const env = require('/app/src/config/env');
const mongoose = require('mongoose');
const QuestionBank = require('/app/src/models/QuestionBank');
const ExamVariant = require('/app/src/models/ExamVariant');
const StudentSession = require('/app/src/models/StudentSession');
const ExamAssignment = require('/app/src/models/ExamAssignment');
const Account = require('/app/src/models/Account');
const ViolationLog = require('/app/src/models/ViolationLog');
const Room = require('/app/src/models/Room');
const { MEDIA_DIR } = require('/app/src/utils/examMediaStorage');
(async () => {
  await mongoose.connect(env.MONGODB_URI, { dbName: env.MONGODB_DB_NAME });
  const tmpRooms = ['PHONGTEST_DEMAU', 'PHONGTEST_TMP', 'TMRUN_TMP', 'PHONGTEST_DANGDE', 'PHONGTEST_DAPAN', 'PHONGTEST_DEADLINE', 'PHONGTEST_UI', 'PHONGTEST_LOGIN_A', 'PHONGTEST_LOGIN_B', 'PHONGTEST_POST', 'PHONGTEST_UI2'];
  for (const room of tmpRooms) {
    await Promise.all([
      QuestionBank.deleteMany({ room_code: room }), ExamVariant.deleteMany({ room_code: room }),
      StudentSession.deleteMany({ room_code: room }), ExamAssignment.deleteMany({ room_code: room }),
      Account.deleteMany({ room_code: room }), ViolationLog.deleteMany({ room_code: room }),
      Room.deleteMany({ room_code: room }),
    ]);
  }
  const banks = await QuestionBank.find({}).lean();
  const variants = await ExamVariant.find({}).lean();
  const referenced = new Set();
  for (const doc of [...banks, ...variants]) {
    for (const q of doc.questions || []) {
      const chunks = [q.question, ...(q.options || []), ...(q.statements || []).map((s) => s.text)];
      for (const chunk of chunks) for (const m of String(chunk || '').matchAll(/\/api\/exam-media\/([^"'\s>]+)/g)) referenced.add(m[1]);
    }
  }
  let removed = 0, kept = 0;
  if (fs.existsSync(MEDIA_DIR)) {
    for (const name of fs.readdirSync(MEDIA_DIR)) {
      if (referenced.has(name)) { kept++; continue; }
      try { fs.unlinkSync(path.join(MEDIA_DIR, name)); removed++; } catch { /* ignore */ }
    }
  }
  // Dọn các phòng test đã ngừng hoạt động (không đụng phòng thật đang dùng)
  const removedRooms = await Room.deleteMany({
    active: false,
    $or: [
      { room_code: /^PHONGTEST/ },
      { room_code: /^PHONG2[12]-THPTDIADIE/ },
      { venue_name: /THPT Địa Điểm/ },
      { venue_name: /^THPT Test Login/ },
      { venue_name: /^Địa điểm Test Sau Nộp/ }
    ]
  });
  console.log(JSON.stringify({
    cleanedRooms: tmpRooms, removedMedia: removed, keptMedia: kept,
    removedInactiveTestRooms: removedRooms.deletedCount
  }));
  await mongoose.disconnect();
})();
