"""Kiểm tra đáp án PHẦN I/II/III của đề PDF THPT thật đã import: 5+4+6 đúng.

Chạy: FG_BASE=http://127.0.0.1:5000 python test_dap_an_thpt.py
"""
import base64, json, os, sys, urllib.request, urllib.error, subprocess

ROOT = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get('FG_BASE', 'http://127.0.0.1:5000')
cfg = {}
for line in open(os.path.join(ROOT, '.env'), encoding='utf8'):
    line = line.strip()
    if line and not line.startswith('#') and '=' in line:
        k, v = line.split('=', 1); cfg[k] = v.strip('"')

def call(path, body=None, token=None, method=None):
    headers = {'Content-Type': 'application/json'}
    if token: headers['Authorization'] = 'Bearer ' + token
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode() if body is not None else None,
                                 headers=headers, method=method or ('POST' if body is not None else 'GET'))
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            raw = r.read().decode('utf8', 'replace')
            return r.status, json.loads(raw) if raw.strip().startswith(('{', '[')) else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf8', 'replace')
        return e.code, json.loads(raw) if raw.strip().startswith(('{', '[')) else {'raw': raw[:200]}

ok = fail = 0
def check(cond, name, extra=''):
    global ok, fail
    print('PASS' if cond else 'FAIL', name, extra)
    ok += bool(cond); fail += (not cond)

admin = call('/api/admin/login', {'username': cfg['ADMIN_USER'], 'password': cfg['ADMIN_PASS']})[1]['token']
ROOM = 'PHONGTEST_DAPAN'
call('/api/rooms', {'room_code': ROOM, 'venue_name': 'Địa điểm Test Đáp Án', 'room_number': 99}, admin)
call('/api/admin/accounts', {'username': 'gv_dapan', 'password': 'Tmp@2026', 'display_name': 'GV Test',
                             'role': 'proctor', 'room_code': ROOM}, admin)
gv = call('/api/admin/login', {'username': 'gv_dapan', 'password': 'Tmp@2026'})[1]['token']

# Đáp án đọc từ bảng ĐÁP ÁN + PHẦN III cuối đề de_internet_1.pdf
SINGLE = ['C','A','C','D','B','C','D','D','A','D','C','A']
TF = [[1,1,0,1], [1,0,0,1], [1,1,0,1], [1,1,0,1]]
SHORT = ['0,91','0,62','54,2','33','2,43','2025']

try:
    path = os.path.join(ROOT, 'tests', 'fixtures', 'de_internet_1.pdf')
    raw = base64.b64encode(open(path, 'rb').read()).decode()
    st, r = call('/api/questions/import', {'file_base64': raw, 'filename': 'de_internet_1.pdf',
        'save': True, 'mode': 'replace', 'code_count': 1, 'shuffle_options': False}, gv)
    check(st == 200 and r.get('total') == 22, 'Import 22 câu', str(r.get('total')))

    call('/api/accounts', {'student_id': 'DA-01', 'password': '111', 'student_name': 'HS Test',
                           'student_class': '11A1', 'student_school': 'THPT Hải Lăng'}, gv)
    tok = call('/api/student/auth', {'student_id': 'DA-01', 'password': '111'})[1]['token']
    st, ex = call('/api/get-exam/DA-01', token=tok)
    qs = ex.get('exam') or []
    singles = sorted([q for q in qs if q['type'] == 'single_choice'], key=lambda q: q['source_index'])
    tfs = sorted([q for q in qs if q['type'] == 'true_false'], key=lambda q: q['source_index'])
    shorts = sorted([q for q in qs if q['type'] == 'short_answer'], key=lambda q: q['source_index'])
    check(len(singles) == 12 and len(tfs) == 4 and len(shorts) == 6,
          'Đủ 12 TN / 4 ĐS / 6 ngắn', f'{len(singles)}/{len(tfs)}/{len(shorts)}')

    answers = []
    for q, letter in zip(singles, SINGLE):
        idx = 'ABCD'.index(letter)
        answers.append({'source_index': q['source_index'], 'type': 'single_choice',
                        'selected_answer': q['options'][idx]})
    for q, flags in zip(tfs, TF):
        answers.append({'source_index': q['source_index'], 'type': 'true_false',
                        'statement_answers': [bool(x) for x in flags]})
    for q, value in zip(shorts, SHORT):
        answers.append({'source_index': q['source_index'], 'type': 'short_answer', 'answer_text': value})

    st, sub = call('/api/exam/submit', {'answers': answers, 'exam_code': ex.get('exam_code')}, tok)
    result = sub.get('result') or {}
    st_rv, rv = call('/api/exam/review/DA-01', token=tok)
    wrong = [(x['id'], x['type'], x['student_answer'], x['correct_answer']) for x in rv.get('review', []) if not x['is_correct']]
    print('SAI:', json.dumps(wrong, ensure_ascii=False)[:800])
    check(st == 200 and result.get('answered_count') == 22 and result.get('correct_count') == 22,
          'Chấm đúng 22/22 câu (12 TN + 4 Đ/S + 6 ngắn)',
          f"st={st} answered={result.get('answered_count')} correct={result.get('correct_count')}")

    # Thí sinh KHÔNG được tải phiếu xác nhận; giám thị vẫn tải được.
    st_s, _ = call('/api/exam/export-confirmation-pdf/DA-01', token=tok)
    check(st_s == 403, 'Thí sinh KHÔNG được tải phiếu xác nhận', f'st={st_s}')
    st_g, _ = call('/api/exam/export-confirmation-pdf/DA-01', token=gv)
    check(st_g == 200, 'Giám thị vẫn tải được phiếu xác nhận', f'st={st_g}')
finally:
    subprocess.run(['docker', 'cp', os.path.join(ROOT, 'tests', 'cleanup_test_rooms.js'),
                    'focusguard-da-phong-backend:/tmp/cleanup_test_rooms.js'], check=False)
    subprocess.run(['docker', 'exec', '-e', 'NODE_PATH=/app/node_modules', 'focusguard-da-phong-backend',
                    'node', '/tmp/cleanup_test_rooms.js'], check=False)

print(f'\n== {ok} PASS / {fail} FAIL ==')
sys.exit(1 if fail else 0)
