"""Điều hành 1 kì thi thật qua API: 2 phòng song song, giám thị + thí sinh, nộp và chấm bài."""
import json, os, sys, urllib.request, urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.environ.get('FG_BASE', 'http://127.0.0.1:5000')
cfg = {}
for l in open(os.path.join(ROOT, '.env'), encoding='utf8'):
    l = l.strip()
    if l and not l.startswith('#') and '=' in l:
        k, v = l.split('=', 1); cfg[k] = v.strip('"')

def call(path, body=None, token=None, method=None):
    h = {'Content-Type': 'application/json'}
    if token: h['Authorization'] = 'Bearer ' + token
    r = urllib.request.Request(BASE + path, data=json.dumps(body).encode() if body is not None else None,
                               headers=h, method=method or ('POST' if body is not None else 'GET'))
    try:
        with urllib.request.urlopen(r, timeout=60) as x:
            raw = x.read().decode('utf8', 'replace')
            return x.status, json.loads(raw) if raw.strip().startswith(('{', '[')) else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf8', 'replace')
        return e.code, json.loads(raw) if raw.strip().startswith(('{', '[')) else {'raw': raw[:200]}

ok = fail = 0
def check(cond, name, extra=''):
    global ok, fail
    print(('PASS' if cond else 'FAIL'), name, extra)
    ok += bool(cond); fail += (not cond)

def P(user, pw): return call('/api/admin/login', {'username': user, 'password': pw})[1].get('token')
def S(sid, pw): return call('/api/student/auth', {'student_id': sid, 'password': pw})[1].get('token')

# ===== Nhân sự đăng nhập =====
admin = P(cfg['ADMIN_USER'], cfg['ADMIN_PASS'])
gv1, gv2 = P('gv1', 'proctor@2026'), P('gv2', 'proctor@2026')
check(all([admin, gv1, gv2]), 'Admin, gv1, gv2 đăng nhập được')

# ===== Mở lịch thi (giám thị đặt cho phòng) =====
check(call('/api/exam/schedule', {'start_at': '', 'duration_minutes': 45}, gv1)[0] == 200, 'gv1 đặt lịch mở đề phòng 1')
check(call('/api/exam/schedule', {'start_at': '', 'duration_minutes': 45}, gv2)[0] == 200, 'gv2 đặt lịch mở đề phòng 2')

# ===== Đảm bảo các SBD dùng thử không bị khóa/vướng phiên cũ =====
for sid, tok in (('P1-02', gv1), ('P1-03', gv1), ('P2-02', gv2), ('P2-03', gv2)):
    call(f'/api/students/{sid}/lock', {'room_code': 'PHONG1' if sid.startswith('P1') else 'PHONG2', 'release': True}, tok)
    call(f'/api/students/{sid}/lock', {'room_code': 'PHONG1' if sid.startswith('P1') else 'PHONG2', 'locked': False}, tok)

# ===== Thí sinh 2 phòng đăng nhập + nhận đề =====
exams = {}
for sid, pw in [('P1-02', '111'), ('P1-03', '111'), ('P2-02', '222'), ('P2-03', '222')]:
    tok = S(sid, pw)
    st, ex = call(f'/api/get-exam/{sid}', token=tok)
    check(st == 200 and ex.get('exam'), f'{sid} nhận đề', f"code={ex.get('exam_code')} {len(ex.get('exam') or [])} câu")
    exams[sid] = (tok, ex)

# ===== Giám thị thấy đúng thí sinh phòng mình =====
st, l1 = call('/api/students', token=gv1)
ids1 = {s.get('student_id') for s in (l1 if isinstance(l1, list) else l1.get('students', []))}
check(ids1 and all(i.startswith('P1-') for i in ids1), 'gv1 chỉ thấy thí sinh phòng 1', str(sorted(ids1))[:80])
st, l2 = call('/api/students', token=gv2)
ids2 = {s.get('student_id') for s in (l2 if isinstance(l2, list) else l2.get('students', []))}
check(ids2 and all(i.startswith('P2-') for i in ids2), 'gv2 chỉ thấy thí sinh phòng 2', str(sorted(ids2))[:80])
check(not (ids1 & ids2), 'Hai phòng không lẫn thí sinh')

# ===== Nộp bài + chấm =====
for sid, (tok, ex) in exams.items():
    ans = []
    for q in ex.get('exam', []):
        t = q.get('type')
        if t == 'single_choice':
            ans.append({'source_index': q['source_index'], 'type': t, 'selected_answer': (q.get('options') or [''])[0]})
        elif t == 'true_false':
            ans.append({'source_index': q['source_index'], 'type': t, 'statement_answers': [True, False]})
        elif t == 'short_answer':
            ans.append({'source_index': q['source_index'], 'type': t, 'answer_text': 'v = s/t'})
        else:
            ans.append({'source_index': q['source_index'], 'type': 'essay', 'answer_text': 'Bài làm thử'})
    st, sub = call('/api/exam/submit', {'exam_code': ex.get('exam_code'), 'answers': ans}, tok)
    check(st == 200 and sub.get('success'), f'{sid} nộp bài', f"score={(sub.get('result') or {}).get('score')}")
    st, rev = call(f'/api/exam/review/{sid}', token=tok)
    check(st == 200 and rev.get('review'), f'{sid} xem lại bài')

# ===== Nhật ký vi phạm tách phòng =====
st, v1 = call('/api/logs', token=gv1)
st, v2 = call('/api/logs', token=gv2)
check(st == 200, 'Giám thị đọc nhật ký vi phạm')

# ===== Admin tạo/xóa phòng giữa kì thi: phòng khác không bị ảnh hưởng =====
check(call('/api/rooms', {'room_code': 'PHONG4', 'venue_name': 'THPT Hải Lăng', 'room_number': 4}, admin)[0] == 200, 'Admin tạo phòng 4 giữa kì thi')
gv4 = None
st, c4 = call('/api/admin/accounts', {'username': 'gv4x', 'password': 'test1234', 'display_name': 'GT P4', 'role': 'proctor', 'room_code': 'PHONG4'}, admin)
gv4 = P('gv4x', 'test1234')
check(bool(gv4), 'Giám thị phòng 4 đăng nhập')
check(call('/api/rooms/PHONG4', token=admin, method='DELETE')[0] == 200, 'Admin xóa phòng 4')
check(not P('gv4x', 'test1234'), 'Giám thị phòng 4 bị chặn ngay')
check(bool(S('P1-02', '111')), 'Thí sinh phòng 1 vẫn đăng nhập bình thường')
check(bool(P('gv1', 'proctor@2026')), 'Giám thị phòng 1 vẫn đăng nhập bình thường')
call('/api/admin/accounts/gv4x', token=admin, method='DELETE')

print(f'\n== {ok} PASS / {fail} FAIL ==')
sys.exit(1 if fail else 0)
