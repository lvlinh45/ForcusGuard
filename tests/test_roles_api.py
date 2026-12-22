"""Test tách vai trò: Quản trị viên (phòng + tài khoản giám thị) vs Giám thị (nghiệp vụ phòng)."""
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
        with urllib.request.urlopen(r, timeout=30) as x:
            raw = x.read().decode('utf8', 'replace')
            return x.status, json.loads(raw) if raw.strip().startswith(('{', '[')) else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf8', 'replace')
        return e.code, json.loads(raw) if raw.strip().startswith(('{', '[')) else {}

ok = fail = 0
def check(cond, name, extra=''):
    global ok, fail
    print(('PASS' if cond else 'FAIL'), name, extra)
    ok += bool(cond); fail += (not cond)

def login(user, pw):
    return call('/api/admin/login', {'username': user, 'password': pw})

# ===== Quản trị viên =====
st, a = login(cfg['ADMIN_USER'], cfg['ADMIN_PASS'])
admin = a.get('token')
check(st == 200 and a.get('role') == 'admin', 'Admin đăng nhập, role=admin')
check(a.get('room_label') == 'Quản trị viên', 'Admin có nhãn Quản trị viên', a.get('room_label'))
check(call('/api/rooms', token=admin)[0] == 200, 'Admin xem/tạo phòng')
check(call('/api/admin/accounts', token=admin)[0] == 200, 'Admin xem tài khoản giám thị')
st, c = call('/api/admin/accounts', {'username': 'a_test_admin', 'password': 'test1234', 'display_name': 'AT', 'role': 'admin'}, admin)
check(st == 200, 'Admin tạo được tài khoản quản trị phụ')
call('/api/admin/accounts/a_test_admin', token=admin, method='DELETE')

# Admin KHÔNG thấy chức năng của giám thị
check(call('/api/logs', token=admin)[0] == 403, 'Admin KHÔNG xem nhật ký (chức năng giám thị)')
check(call('/api/students', token=admin)[0] == 403, 'Admin KHÔNG xem danh sách thí sinh')
check(call('/api/accounts', token=admin)[0] == 403, 'Admin KHÔNG xem tài khoản thí sinh')
check(call('/api/questions', token=admin)[0] == 403, 'Admin KHÔNG xem/import bộ đề')
check(call('/api/questions/variants', token=admin)[0] == 403, 'Admin KHÔNG xem mã đề')

# ===== Giám thị =====
st, g1 = login('gv1', 'proctor@2026')
gv1 = g1.get('token')
check(st == 200 and g1.get('role') == 'proctor', 'gv1 đăng nhập, role=proctor')
check(g1.get('room_code') == 'PHONG1', 'gv1 gắn phòng 1', g1.get('room_code'))
check('THPT Hải Lăng' in (g1.get('room_label') or '') and 'Phòng 1' in (g1.get('room_label') or ''), 'gv1 nhãn trường + phòng 1', g1.get('room_label'))
st, g2 = login('gv2', 'proctor@2026')
gv2 = g2.get('token')
check(g2.get('room_code') == 'PHONG2', 'gv2 gắn phòng 2', g2.get('room_code'))
check('Phòng 2' in (g2.get('room_label') or ''), 'gv2 nhãn phòng 2', g2.get('room_label'))

if gv1:
    check(call('/api/logs', token=gv1)[0] == 200, 'Giám thị xem nhật ký phòng mình')
    check(call('/api/students', token=gv1)[0] == 200, 'Giám thị xem thí sinh phòng mình')
    check(call('/api/accounts', token=gv1)[0] == 200, 'Giám thị xem tài khoản thí sinh phòng mình')
    check(call('/api/questions', token=gv1)[0] == 200, 'Giám thị xem bộ đề phòng mình')
    check(call('/api/questions/variants', token=gv1)[0] == 200, 'Giám thị xem mã đề phòng mình')
    # Giám thị KHÔNG thấy chức năng của quản trị viên
    check(call('/api/rooms', token=gv1)[0] == 403, 'Giám thị KHÔNG xem/tạo phòng')
    check(call('/api/rooms', {'room_code': 'PHONG9', 'venue_name': 'X', 'room_number': 9}, gv1)[0] == 403, 'Giám thị KHÔNG tạo phòng')
    check(call('/api/admin/accounts', token=gv1)[0] == 403, 'Giám thị KHÔNG xem tài khoản giám thị')
    check(call('/api/admin/accounts', {'username': 'x', 'password': '1234', 'role': 'admin'}, gv1)[0] == 403, 'Giám thị KHÔNG tạo tài khoản giám thị')
    # Cách ly phòng: gửi room khác vẫn chỉ thấy phòng mình
    st, p2 = call('/api/students?room=PHONG2', token=gv1)
    raw = p2 if isinstance(p2, list) else p2.get('students', [])
    ids = [s.get('student_id') for s in raw]
    check(st == 200 and ids and all(str(i).startswith('P1-') for i in ids), 'gv1 chỉ thấy thí sinh phòng 1 dù gửi room=PHONG2', f'{len(ids)} hs')
    st, acc2 = call('/api/accounts?room=PHONG2', token=gv1)
    rows2 = acc2.get('accounts', []) if isinstance(acc2, dict) else []
    check(all(str(r.get('student_id', '')).startswith('P1-') for r in rows2), 'gv1 chỉ thấy tài khoản phòng 1 dù gửi room=PHONG2', f'{len(rows2)} tk')

# ===== Thí sinh =====
st, s1 = call('/api/student/auth', {'student_id': 'P1-01', 'password': '111'})
student = s1.get('token')
check(st == 200 and s1.get('student', {}).get('room_code') == 'PHONG1', 'P1-01 tự vào phòng 1')
check(call('/api/logs', token=student)[0] == 403, 'Thí sinh KHÔNG xem nhật ký')
check(call('/api/admin/accounts', token=student)[0] == 403, 'Thí sinh KHÔNG xem tài khoản giám thị')

# Token sai / thiếu
check(call('/api/logs')[0] == 401, 'Không token bị 401')
check(call('/api/logs', token='x.y.z')[0] == 401, 'Token rác bị 401')

print(f'\n== {ok} PASS / {fail} FAIL ==')
sys.exit(1 if fail else 0)
