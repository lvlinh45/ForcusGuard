"""Test 3 đề mẫu của người dùng: nội dung đề ... HẾT ... đáp án phía dưới.

Kiểm tra thật qua API nhập đề (save=True) trong phòng tạm, đối chiếu:
- đủ số câu (20 câu: 12 TN + 2 Đ/S + 4 trả lời ngắn + 2 tự luận)
- đáp án từng câu trắc nghiệm đúng theo bảng đáp án trong DOCX
- đáp án Đúng/Sai đúng từng ý
- đáp án trả lời ngắn đúng từng câu
- đủ 3 hình và hình nào vào đúng câu nào (so MD5 với word/media của DOCX)
Sau khi chạy, xóa phòng tạm và dữ liệu test.
"""
import base64, hashlib, json, os, urllib.request, urllib.error, sys, zipfile
ROOT = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get('FG_BASE', 'http://192.168.1.3:5000')
D = os.path.join(ROOT, 'tests', 'fixtures')
cfg = {}
for line in open(os.path.join(ROOT, '.env'), encoding='utf8'):
    line = line.strip()
    if line and not line.startswith('#') and '=' in line:
        k, v = line.split('=', 1); cfg[k] = v.strip('"')

def call(path, body=None, token=None, method=None):
    h = {'Content-Type': 'application/json'}
    if token: h['Authorization'] = 'Bearer ' + token
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode() if body is not None else None,
                                 headers=h, method=method or ('POST' if body is not None else 'GET'))
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            raw = r.read().decode('utf8', 'replace')
            return r.status, json.loads(raw) if raw.strip().startswith(('{', '[')) else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf8', 'replace')
        return e.code, json.loads(raw) if raw.strip().startswith(('{', '[')) else {'raw': raw[:200]}

CASES = [
    ('De_Toan_11_HK1_Ma_101-v2.docx', 'BABBCCDCDA BD'.replace(' ', '')),
    ('De_Toan_11_HK1_Ma_102-v2.docx', 'CABDAB CCBACD'.replace(' ', '')),
]
# Đáp án đúng đọc từ chính bảng trong đề mẫu (chỉ số 0-based theo A..D)
KEYS = {
    'De_Toan_11_HK1_Ma_101-v2.docx': {
        'single': [1, 0, 1, 2, 3, 2, 0, 1, 2, 3, 0, 1],
        'tf': [['1101', '1011']],
        'short': ['3', '510', '5', '159,3'],
    },
    'De_Toan_11_HK1_Ma_102-v2.docx': {
        'single': [2, 0, 1, 3, 0, 1, 2, 2, 1, 0, 2, 3],
        'tf': [['1101', '1111']],
        'short': ['2', '558', '2,5', '51,8'],
    },
}

ok = fail = 0
def check(cond, label):
    global ok, fail
    print(('PASS' if cond else 'FAIL'), label)
    ok += bool(cond); fail += (not cond)

st, login = call('/api/admin/login', {'username': cfg['ADMIN_USER'], 'password': cfg['ADMIN_PASS']})
admin = login.get('token')
ROOM = 'PHONGTEST_DEMAU'
call('/api/rooms', {'room_code': ROOM, 'venue_name': 'Phòng Test Đề Mẫu', 'room_number': 97}, admin)
call('/api/admin/accounts', {'username': 'gvtmp_demau', 'password': 'Tmp@2026', 'display_name': 'GV Test', 'role': 'proctor', 'room_code': ROOM}, admin)
st, g = call('/api/admin/login', {'username': 'gvtmp_demau', 'password': 'Tmp@2026'})
gv = g['token']

try:
    for filename, _ in CASES:
        path = os.path.join(D, filename)
        raw = base64.b64encode(open(path, 'rb').read()).decode()
        st, r = call('/api/questions/import', {
            'file_base64': raw, 'filename': filename, 'save': True,
            'mode': 'replace', 'code_count': 1, 'shuffle_options': False,
        }, gv)
        check(st == 200 and r.get('total') == 20, f'{filename}: nhập đủ 20 câu (st={st}, total={r.get("total")})')
        if st != 200: continue
        with zipfile.ZipFile(path) as z:
            media = {hashlib.md5(z.read(n)).hexdigest(): os.path.basename(n) for n in z.namelist() if n.startswith('word/media/')}
        # Lấy lại bộ đề đã lưu qua đúng mã đề của thí sinh
        call('/api/accounts', {'student_id': 'TMP-01', 'password': '111', 'student_name': 'HS Test', 'student_class': '11A1', 'student_school': 'THPT Hải Lăng'}, gv)
        st, s = call('/api/student/auth', {'student_id': 'TMP-01', 'password': '111'})
        tok = s['token']
        st, ex = call('/api/get-exam/TMP-01', token=tok)
        qs = ex.get('exam', [])
        check(st == 200 and len(qs) == 20, f'{filename}: thí sinh nhận đủ 20 câu (st={st}, n={len(qs)})')
        # Đề được xáo thứ tự khi phát cho thí sinh: sắp lại theo source_index (thứ tự gốc trong đề).
        by_source = lambda t: sorted([q for q in qs if q['type'] == t], key=lambda q: q['source_index'])
        single = by_source('single_choice')
        tf = by_source('true_false')
        short = by_source('short_answer')
        essay = by_source('essay')
        check(len(single) == 12 and len(tf) == 2 and len(short) == 4 and len(essay) == 2,
              f'{filename}: cấu trúc 12 TN + 2 Đ/S + 4 ngắn + 2 tự luận')
        # Đáp án đúng của thí sinh nằm ở server, kiểm qua nộp bài từng đáp án đã biết
        key = KEYS[filename]
        answers = []
        for q, ci in zip(single, key['single']):
            answers.append({'source_index': q['source_index'], 'type': 'single_choice', 'selected_answer': q['options'][ci]})
        for q, flags in zip(tf, key['tf'][0]):
            answers.append({'source_index': q['source_index'], 'type': 'true_false', 'statement_answers': [c == '1' for c in flags]})
        for q, value in zip(short, key['short']):
            answers.append({'source_index': q['source_index'], 'type': 'short_answer', 'answer_text': value})
        st, sub = call('/api/exam/submit', {'answers': answers, 'exam_code': ex.get('exam_code')}, tok)
        result = sub.get('result') or {}
        check(st == 200 and result.get('correct_count') == 18 and result.get('answered_count') == 18,
              f'{filename}: chấm đúng 18/18 câu đã trả lời (st={st}, correct={result.get("correct_count")}, answered={result.get("answered_count")})')
        # Hình: đủ 3 hình, đúng thứ tự Hình 1/3/2 theo câu 1, 6, 13 và đúng byte gốc
        import re
        saved = []
        for q in qs:
            for url in re.findall(r'/api/exam-media/([^"\'\s>]+)', str(q.get('question', ''))):
                saved.append((q.get('source_index'), url))
        check(len(saved) == 3, f'{filename}: đủ 3 hình trong đề (n={len(saved)})')
        # Tải từng hình và so MD5 với thứ tự media trong DOCX (image1 -> câu 1, image2 -> câu 6, image3 -> câu 13)
        saved.sort(key=lambda item: item[0])
        expected_order = list(media.keys())  # word/media/image1, image2, image3 theo đúng thứ tự DOCX
        for idx, (src, url) in enumerate(saved):
            st2, _ = 200, None
            req = urllib.request.Request(BASE + '/api/exam-media/' + url)
            data = urllib.request.urlopen(req, timeout=30).read()
            md5 = hashlib.md5(data).hexdigest()
            check(md5 == expected_order[idx], f'{filename}: hình {idx + 1} khớp byte gốc ({media.get(md5, md5[:8])})')
        # Câu 1, 6 (TN) và câu 13 (Đ/S đầu tiên) mang hình
        check([s[0] for s in saved] == [by_source('single_choice')[0]['source_index'],
                                        by_source('single_choice')[5]['source_index'],
                                        by_source('true_false')[0]['source_index']],
              f'{filename}: hình gắn đúng câu 1, 6, 13 trong đề gốc')
    # Tệp ma trận/đặc tả không phải đề thi phải bị từ chối
    mt = os.path.join(D, 'MA-TRẬN-BẢN-ĐẶC-TẢ-CUỐI-KỲ-I-LỊCH-SỬ-11-2026-2027-.-for-merge.docx')
    if os.path.exists(mt):
        raw = base64.b64encode(open(mt, 'rb').read()).decode()
        st, r = call('/api/questions/import', {'file_base64': raw, 'filename': os.path.basename(mt), 'save': False}, gv)
        check(st == 400 and 'không phải đề thi' in (r.get('message') or ''), f'từ chối tệp ma trận (st={st})')
finally:
    import subprocess
    subprocess.run(['docker', 'cp', os.path.join(ROOT, 'tests', 'cleanup_test_rooms.js'),
                    'focusguard-da-phong-backend:/tmp/cleanup_test_rooms.js'], check=False)
    subprocess.run(['docker', 'exec', '-e', 'NODE_PATH=/app/node_modules', 'focusguard-da-phong-backend',
                    'node', '/tmp/cleanup_test_rooms.js'], check=False)

print(f'\n== {ok} PASS / {fail} FAIL ==')
sys.exit(1 if fail else 0)
