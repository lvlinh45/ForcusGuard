"""Test đa phòng: nhãn đúng, role cách ly, xóa phòng dừng ngay."""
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

# --- Quản trị viên ---
st, a = login(cfg['ADMIN_USER'], cfg['ADMIN_PASS'])
admin = a.get('token')
check(st == 200 and a.get('role') == 'admin', 'Admin đăng nhập, role=admin')
check(a.get('room_label') == 'Quản trị viên', 'Admin có nhãn Quản trị viên', a.get('room_label'))
st, rooms = call('/api/rooms', token=admin)
codes = [r['room_code'] for r in rooms.get('rooms', [])]
check(st == 200 and 'PHONG1' in codes and 'PHONG2' in codes, 'Admin thấy phòng 1 và 2', str(codes))
# (kiểm tra 10 thí sinh/phòng nằm sau phần đăng nhập giám thị bên dưới)

# --- Giám thị ---
st, g1 = login('gv1', 'proctor@2026')
gv1 = g1.get('token')
check(st == 200 and g1.get('role') == 'proctor', 'gv1 đăng nhập, role=proctor')
check(g1.get('room_code') == 'PHONG1', 'gv1 gắn phòng 1', g1.get('room_code'))
check('THPT Hải Lăng' in (g1.get('room_label') or '') and 'Phòng 1' in (g1.get('room_label') or ''), 'gv1 nhãn trường + phòng 1', g1.get('room_label'))
st, g2 = login('gv2', 'proctor@2026')
gv2 = g2.get('token')
check(g2.get('room_code') == 'PHONG2', 'gv2 gắn phòng 2', g2.get('room_code'))
check(gv1 and gv2 and gv1 != gv2, 'Hai giám thị 2 phòng khác nhau')

if gv1:
    check(call('/api/logs', token=gv1)[0] == 200, 'Giám thị xem nhật ký phòng mình')
    check(call('/api/students', token=gv1)[0] == 200, 'Giám thị xem thí sinh phòng mình')
    check(call('/api/accounts', token=gv1)[0] == 200, 'Giám thị xem tài khoản thí sinh phòng mình')
    check(call('/api/admin/accounts', token=gv1)[0] == 403, 'Giám thị KHÔNG xem tài khoản giám thị')
    for rc, prefix, tok in (('PHONG1', 'P1-', gv1), ('PHONG2', 'P2-', gv2)):
        st, acc = call(f'/api/accounts?room={rc}', token=tok)
        rows = acc.get('accounts', []) if isinstance(acc, dict) else acc
        check(st == 200 and len(rows) == 10 and all(str(r.get('student_id', '')).startswith(prefix) for r in rows),
              f'Phòng {rc} có đúng 10 thí sinh {prefix}*', f'{len(rows)}')
    check(call('/api/rooms', token=gv1)[0] == 403, 'Giám thị KHÔNG xem/tạo phòng')
    check(call('/api/rooms', {'room_code': 'PHONG9', 'venue_name': 'X', 'room_number': 9}, gv1)[0] == 403, 'Giám thị KHÔNG tạo phòng')
    # token khóa phòng: thử đọc dữ liệu phòng 2 bằng tham số
    st, p2 = call('/api/students?room=PHONG2', token=gv1)
    raw = p2 if isinstance(p2, list) else p2.get('students', [])
    ids = [s.get('student_id') for s in (raw if isinstance(raw, list) else [])]
    check(st == 200 and ids and all(str(i).startswith('P1-') for i in ids), 'gv1 chỉ thấy thí sinh phòng 1 dù gửi room=PHONG2', f'{len(ids)} hs')

# --- Thí sinh tự vào phòng ---
st, s1 = call('/api/student/auth', {'student_id': 'P1-01', 'password': '111'})
check(st == 200 and s1.get('student', {}).get('room_code') == 'PHONG1', 'P1-01 tự vào phòng 1')
check('Phòng 1' in (s1.get('student', {}).get('room_label') or ''), 'P1-01 có nhãn trường + phòng', s1.get('student', {}).get('room_label'))
st, s2 = call('/api/student/auth', {'student_id': 'P2-01', 'password': '222'})
check(st == 200 and s2.get('student', {}).get('room_code') == 'PHONG2', 'P2-01 tự vào phòng 2')
check(call('/api/student/auth', {'student_id': 'P1-01', 'password': '222'})[0] == 401, 'Sai mật khẩu bị chặn')

# --- Tạo phòng 3 + giám thị phòng 3 rồi xóa ---
check(call('/api/rooms', {'room_code': 'PHONG3', 'venue_name': 'THPT Hải Lăng', 'room_number': 3}, admin)[0] == 200, 'Admin tạo phòng 3')
st, c3 = call('/api/admin/accounts', {'username': 'gv3', 'password': 'test1234', 'display_name': 'GT P3', 'role': 'proctor', 'room_code': 'PHONG3'}, admin)
check(st == 200, 'Admin tạo giám thị phòng 3')
st, g3 = login('gv3', 'test1234')
gv3 = g3.get('token')
check(st == 200 and g3.get('room_code') == 'PHONG3', 'gv3 vào đúng phòng 3')
check('Phòng 3' in (g3.get('room_label') or ''), 'gv3 nhãn phòng 3', g3.get('room_label'))
check(call('/api/rooms/PHONG3', token=admin, method='DELETE')[0] == 200, 'Admin xóa phòng 3')
check(login('gv3', 'test1234')[0] == 403, 'gv3 bị chặn đăng nhập ngay sau khi xóa phòng')
if gv3:
    check(call('/api/logs', token=gv3)[0] == 403, 'Token cũ của gv3 bị chặn ngay')
st, rooms2 = call('/api/rooms', token=admin)
check('PHONG3' not in [r['room_code'] for r in rooms2.get('rooms', [])], 'Phòng 3 biến khỏi danh sách')
check(login('gv1', 'proctor@2026')[0] == 200, 'Phòng 1 vẫn chạy bình thường song song')

# dọn
call('/api/admin/accounts/gv3', token=admin, method='DELETE')

print(f'\n== {ok} PASS / {fail} FAIL ==')
sys.exit(1 if fail else 0)
