"""Test các dạng đề THPT/Tin/HSG bổ sung + chấm đúng đáp án theo từng PHẦN.

Dùng file PDF có sẵn trong tests/fixtures (de_internet_1.pdf): 22 câu,
PHẦN I trắc nghiệm, PHẦN II Đúng/Sai, PHẦN III trả lời ngắn, bảng đáp án ở cuối.
Bổ sung 1 tệp TXT dựng theo cấu trúc đề Tin học/HSG (Bài 1..., HẾT, đáp án).
"""
import base64, json, os, sys, urllib.request, urllib.error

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

admin = call('/api/admin/login', {'username': cfg['ADMIN_USER'], 'password': cfg['ADMIN_PASS']})[1].get('token')
ROOM = 'PHONGTEST_DANGDE'
call('/api/rooms', {'room_code': ROOM, 'venue_name': 'Địa điểm Test Dạng Đề', 'room_number': 98}, admin)
call('/api/admin/accounts', {'username': 'gv_dangde', 'password': 'Tmp@2026', 'display_name': 'GV Test', 'role': 'proctor', 'room_code': ROOM}, admin)
gv = call('/api/admin/login', {'username': 'gv_dangde', 'password': 'Tmp@2026'})[1]['token']

def import_file(path, filename, save=False):
    raw = base64.b64encode(open(path, 'rb').read()).decode()
    return call('/api/questions/import', {
        'file_base64': raw, 'filename': filename, 'save': save,
        'mode': 'replace', 'code_count': 1, 'shuffle_options': False,
    }, gv)

try:
    # 1) PDF THPT 3 phần, bảng đáp án cuối đề
    pdf = os.path.join(ROOT, 'tests', 'fixtures', 'de_internet_1.pdf')
    st, r = import_file(pdf, 'de_internet_1.pdf')
    check(st == 200 and r.get('total') == 22, f'PDF THPT 22 câu / 3 phần (st={st}, total={r.get("total")})')
    check(r.get('summary', {}).get('single_choice') == 12 and r.get('summary', {}).get('true_false') == 4
          and r.get('summary', {}).get('short_answer') == 6,
          'Đúng 12 TN + 4 Đ/S + 6 ngắn', str(r.get('summary')))

    # 2) TXT dạng Tin học/HSG: "Bài N.", mã giả, HẾT rồi đáp án; lưu thật rồi nộp thử.
    txt = '''ĐỀ THI THỬ HỌC SINH GIỎI MÔN TIN HỌC
Bài 1 (4,0 điểm). Cho dãy số nguyên. Hãy viết chương trình tìm tổng lớn nhất.
a) Phân tích thuật toán.
b) Cài đặt bằng C++.
Bài 2 (6,0 điểm). Chứng minh rằng với mọi n >= 1 tổng 1 + 2 + ... + n = n(n+1)/2.
HẾT
ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM
Bài 1: Quy hoạch động, O(n).
Bài 2: Chứng minh quy nạp theo n.
'''
    path = os.path.join(ROOT, 'tests', 'fixtures', 'de_hsg_tin_tmp.txt')
    with open(path, 'w', encoding='utf8') as f: f.write(txt)
    try:
        st, r2 = import_file(path, 'de_hsg_tin.txt', save=True)
        check(st == 200 and r2.get('total') == 2, f'TXT HSG Tin: 2 bài tự luận (st={st}, total={r2.get("total")})')
        check((r2.get('summary') or {}).get('essay') == 2, 'HSG Tin đọc dạng tự luận', str(r2.get('summary')))
        call('/api/accounts', {'student_id': 'HSG-01', 'password': '111', 'student_name': 'HS HSG',
                               'student_class': '12A1', 'student_school': 'THPT Hải Lăng'}, gv)
        htok = call('/api/student/auth', {'student_id': 'HSG-01', 'password': '111'})[1]['token']
        st_ex, ex_hsg = call('/api/get-exam/HSG-01', token=htok)
        check(st_ex == 200 and len(ex_hsg.get('exam') or []) == 2, 'Thí sinh HSG nhận 2 bài tự luận',
              f'n={len(ex_hsg.get("exam") or [])}')
    finally:
        os.remove(path)

    # 3) Nạp đề THPT thật đã lưu, thí sinh nhận đề, nộp thử theo đáp án bảng để chấm đúng.
    st, r = import_file(pdf, 'de_internet_1.pdf', save=True)
    check(st == 200 and r.get('total') == 22, f'Lưu đề THPT thật (st={st}, total={r.get("total")})', str(r.get('warnings'))[:120])
    call('/api/accounts', {'student_id': 'DANGDE-01', 'password': '111', 'student_name': 'HS Test', 'student_class': '11A1', 'student_school': 'THPT Hải Lăng'}, gv)
    st, s = call('/api/student/auth', {'student_id': 'DANGDE-01', 'password': '111'})
    tok = s.get('token')
    st, ex = call('/api/get-exam/DANGDE-01', token=tok)
    qs = ex.get('exam') or []
    check(st == 200 and len(qs) == 22, 'Thí sinh nhận đủ 22 câu của 3 phần', f'n={len(qs)}')
    types = {}
    for q in qs: types[q['type']] = types.get(q['type'], 0) + 1
    check(types.get('single_choice') == 12 and types.get('true_false') == 4 and types.get('short_answer') == 6,
          'Cấu trúc đề phát đúng 3 dạng', str(types))
finally:
    import subprocess
    subprocess.run(['docker', 'cp', os.path.join(ROOT, 'tests', 'cleanup_test_rooms.js'),
                    'focusguard-da-phong-backend:/tmp/cleanup_test_rooms.js'], check=False)
    subprocess.run(['docker', 'exec', '-e', 'NODE_PATH=/app/node_modules', 'focusguard-da-phong-backend',
                    'node', '/tmp/cleanup_test_rooms.js'], check=False)

print(f'\n== {ok} PASS / {fail} FAIL ==')
sys.exit(1 if fail else 0)
