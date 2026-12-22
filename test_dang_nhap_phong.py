"""Đăng nhập khi có dữ liệu trùng ở nhiều phòng + quy tắc tạo phòng/tài khoản.

Chạy: FG_BASE=http://127.0.0.1:5000 python test_dang_nhap_phong.py
"""
import json, os, subprocess, sys, urllib.error, urllib.request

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
        with urllib.request.urlopen(req, timeout=120) as r:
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
A, B = 'PHONGTEST_LOGIN_A', 'PHONGTEST_LOGIN_B'
VA, VB = 'THPT Test Login A', 'THPT Test Login B'
try:
    st, ra = call('/api/rooms', {'room_code': A, 'venue_name': VA, 'room_number': 77}, admin)
    check(st == 200, 'Tạo phòng A số 77', str(ra.get('room_code')))
    st, rb = call('/api/rooms', {'room_code': B, 'venue_name': VB, 'room_number': 77}, admin)
    check(st == 200 and rb.get('room_code') == B, 'Cùng số 77 ở địa điểm B tạo được', str(rb.get('room_code')))
    st, dup = call('/api/rooms', {'venue_name': VA, 'room_number': 77}, admin)
    check(st == 409, 'Trùng địa điểm A + số 77 bị chặn', f'st={st}')

    call('/api/admin/accounts', {'username': 'gv_login_a', 'password': 'Tmp@2026', 'display_name': 'GV A', 'role': 'proctor', 'room_code': A}, admin)
    call('/api/admin/accounts', {'username': 'gv_login_b', 'password': 'Tmp@2026', 'display_name': 'GV B', 'role': 'proctor', 'room_code': B}, admin)
    gva = call('/api/admin/login', {'username': 'gv_login_a', 'password': 'Tmp@2026'})[1]['token']
    gvb = call('/api/admin/login', {'username': 'gv_login_b', 'password': 'Tmp@2026'})[1]['token']

    st, _ = call('/api/accounts', {'student_id': 'LT-01', 'password': '111', 'student_name': 'HS A',
                                   'student_class': '11A1', 'student_school': VA}, gva)
    check(st == 200, 'Tạo LT-01 ở phòng A')
    st, err = call('/api/accounts', {'student_id': 'LT-01', 'password': '222', 'student_name': 'HS B',
                                      'student_class': '11A2', 'student_school': VB}, gvb)
    check(st == 409, 'Không cho trùng SBD LT-01 khi cả 2 phòng đang hoạt động', f'st={st}')

    # Phòng A ngừng hoạt động, sau đó tạo LT-01 ở phòng B
    call(f'/api/rooms/{A}', token=admin, method='DELETE')
    st, _ = call('/api/accounts', {'student_id': 'LT-01', 'password': '222', 'student_name': 'HS B',
                                   'student_class': '11A2', 'student_school': VB}, gvb)
    check(st == 200, 'Tạo LT-01 ở phòng B sau khi A ngừng hoạt động', f'st={st}')
    st, login = call('/api/student/auth', {'student_id': 'LT-01', 'password': '222'})
    check(st == 200 and login.get('student', {}).get('room_code') == B,
          'LT-01 đăng nhập vào phòng B đang hoạt động (không báo phòng A ngừng)', f'st={st} room={(login.get("student") or {}).get("room_code")}')

    # Cùng username giám thị ở phòng đã đóng và phòng mới: phải vào phòng đang hoạt động
    st, gl = call('/api/admin/login', {'username': 'gv_login_a', 'password': 'Tmp@2026'})
    check(st == 403, 'Giám thị chỉ còn tài khoản ở phòng đã đóng bị chặn', f'st={st}')
    call('/api/admin/accounts', {'username': 'gv_login_a', 'password': 'Tmp@2026', 'display_name': 'GV A2', 'role': 'proctor', 'room_code': B}, admin)
    st, gl = call('/api/admin/login', {'username': 'gv_login_a', 'password': 'Tmp@2026'})
    check(st == 200 and gl.get('room_code') == B, 'Cùng username ở phòng đóng/mở -> chọn phòng đang hoạt động',
          f'st={st} room={gl.get("room_code")}')

    # Các tài khoản gốc phòng 1/2 vẫn đăng nhập bình thường
    for sid, pw, room in [('P1-01', '111', 'PHONG1'), ('P1-10', '111', 'PHONG1'), ('P2-01', '222', 'PHONG2'), ('P2-10', '222', 'PHONG2')]:
        st, r = call('/api/student/auth', {'student_id': sid, 'password': pw})
        check(st == 200 and (r.get('student') or {}).get('room_code') == room, f'{sid} đăng nhập đúng {room}', f'st={st}')
    for u, pw, room in [('gv1', 'proctor@2026', 'PHONG1'), ('gv2', 'proctor@2026', 'PHONG2')]:
        st, r = call('/api/admin/login', {'username': u, 'password': pw})
        check(st == 200 and r.get('room_code') == room, f'{u} đăng nhập đúng {room}', f'st={st}')
finally:
    subprocess.run(['docker', 'cp', os.path.join(ROOT, 'tests', 'cleanup_test_rooms.js'),
                    'focusguard-da-phong-backend:/tmp/cleanup_test_rooms.js'], check=False)
    subprocess.run(['docker', 'exec', '-e', 'NODE_PATH=/app/node_modules', 'focusguard-da-phong-backend',
                    'node', '/tmp/cleanup_test_rooms.js'], check=False)

print(f'\n== {ok} PASS / {fail} FAIL ==')
sys.exit(1 if fail else 0)
