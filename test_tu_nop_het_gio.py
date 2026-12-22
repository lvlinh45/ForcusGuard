"""Hết giờ: máy chủ tự nộp mọi thí sinh còn phiên, dùng bài làm tạm (autosave).

Chạy: FG_BASE=http://127.0.0.1:5000 python test_tu_nop_het_gio.py
"""
import base64, datetime, json, os, subprocess, sys, time, urllib.error, urllib.request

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
        with urllib.request.urlopen(req, timeout=60) as r:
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

def vn(delta_minutes=0):
    t = datetime.datetime.utcnow() + datetime.timedelta(hours=7, minutes=delta_minutes)
    return t.strftime('%Y-%m-%d %H:%M')

admin = call('/api/admin/login', {'username': cfg['ADMIN_USER'], 'password': cfg['ADMIN_PASS']})[1]['token']
ROOM = 'PHONGTEST_DEADLINE'
call('/api/rooms', {'room_code': ROOM, 'venue_name': 'Địa điểm Test Hết Giờ', 'room_number': 100}, admin)
call('/api/admin/accounts', {'username': 'gv_deadline', 'password': 'Tmp@2026', 'display_name': 'GV Test',
                             'role': 'proctor', 'room_code': ROOM}, admin)
gv = call('/api/admin/login', {'username': 'gv_deadline', 'password': 'Tmp@2026'})[1]['token']

try:
    paper = [
        {'question': '2 + 3 = ?', 'type': 'single_choice', 'options': ['4', '5', '6', '7'], 'correct_index': 1},
        {'question': 'Thủ đô Việt Nam là?', 'type': 'single_choice', 'options': ['Huế', 'Đà Nẵng', 'Hà Nội', 'TP.HCM'], 'correct_index': 2},
    ]
    raw = base64.b64encode(json.dumps(paper, ensure_ascii=False).encode()).decode()
    st, r = call('/api/questions/import', {'file_base64': raw, 'filename': 'mini.json', 'save': True,
                                          'mode': 'replace', 'code_count': 1, 'shuffle_options': False}, gv)
    check(st == 200 and r.get('total') == 2, 'Nạp 2 câu nhỏ', str(r.get('total')))

    call('/api/accounts', {'student_id': 'DL-01', 'password': '111', 'student_name': 'HS Hết Giờ',
                           'student_class': '11A1', 'student_school': 'THPT Hải Lăng'}, gv)
    call('/api/accounts', {'student_id': 'DL-02', 'password': '111', 'student_name': 'HS Không Làm',
                           'student_class': '11A1', 'student_school': 'THPT Hải Lăng'}, gv)
    tok1 = call('/api/student/auth', {'student_id': 'DL-01', 'password': '111'})[1]['token']
    tok2 = call('/api/student/auth', {'student_id': 'DL-02', 'password': '111'})[1]['token']

    call('/api/exam/schedule', {'start_at': vn(), 'duration_minutes': 1}, gv)
    st, ex = call('/api/get-exam/DL-01', token=tok1)
    qs = ex.get('exam') or []
    check(st == 200 and len(qs) == 2, 'Thí sinh 1 nhận đề trong giờ', f'n={len(qs)}')
    # Thí sinh 1 lưu tạm đúng cả 2 câu
    draft = []
    for q in qs:
        # Chọn đúng đáp án theo khoá cục bộ, không phụ thuộc thứ tự xáo của thí sinh.
        correct = paper[q['source_index']]['correct_index']
        draft.append({'source_index': q['source_index'], 'type': 'single_choice',
                      'selected_answer': q['options'][correct]})
    st, d = call('/api/exam/draft', {'answers': draft, 'exam_code': ex.get('exam_code')}, tok1)
    check(st == 200 and d.get('saved') == 2, 'Lưu tạm 2 đáp án', str(d))
    # Thí sinh 2 lưu tạm 1 câu
    st, ex2 = call('/api/get-exam/DL-02', token=tok2)
    q2 = (ex2.get('exam') or [])[0]
    call('/api/exam/draft', {'answers': [{'source_index': q2['source_index'], 'type': 'single_choice',
                                           'selected_answer': q2['options'][1 if q2['source_index'] == 0 else 2]}],
                             'exam_code': ex2.get('exam_code')}, tok2)

    # Đẩy lịch về quá khứ -> hết giờ
    call('/api/exam/schedule', {'start_at': vn(-10), 'duration_minutes': 1}, gv)
    deadline = time.time() + 20
    s1 = s2 = None
    while time.time() < deadline:
        time.sleep(2)
        s1 = call('/api/student/session', token=tok1)[1]
        s2 = call('/api/student/session', token=tok2)[1]
        if s1.get('has_submitted') and s2.get('has_submitted'):
            break
    check(s1.get('has_submitted') is True, 'Thí sinh 1 được tự nộp', str(s1.get('status')))
    check(s2.get('has_submitted') is True, 'Thí sinh 2 được tự nộp dù không bấm nộp', str(s2.get('status')))
    check((s1.get('exam_result') or {}).get('correct_count') == 2, 'Chấm đúng bài lưu tạm của thí sinh 1',
          str((s1.get('exam_result') or {}).get('correct_count')) + ' ' + json.dumps((s1.get('exam_result') or {}).get('answers'), ensure_ascii=False)[:400])
    check((s2.get('exam_result') or {}).get('answered_count') == 1, 'Giữ bài dở của thí sinh 2',
          str((s2.get('exam_result') or {}).get('answered_count')))
finally:
    if os.environ.get('KEEP_TEST_DATA') == '1':
        print('KEEP_TEST_DATA=1: giữ dữ liệu để kiểm tra')
    else:
        subprocess.run(['docker', 'cp', os.path.join(ROOT, 'tests', 'cleanup_test_rooms.js'),
                        'focusguard-da-phong-backend:/tmp/cleanup_test_rooms.js'], check=False)
        subprocess.run(['docker', 'exec', '-e', 'NODE_PATH=/app/node_modules', 'focusguard-da-phong-backend',
                        'node', '/tmp/cleanup_test_rooms.js'], check=False)

print(f'\n== {ok} PASS / {fail} FAIL ==')
sys.exit(1 if fail else 0)
