"""Số phòng được trùng giữa các địa điểm, nhưng cùng địa điểm + số phòng là duy nhất.

Chạy: FG_BASE=http://127.0.0.1:5000 python test_phong_trung.py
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

admin = call('/api/admin/login', {'username': cfg['ADMIN_USER'], 'password': cfg['ADMIN_PASS']})[1]['token']
import time as _time
RUN = str(int(_time.time()))[-5:]
A = f'PHONGTEST_ROOM_A{RUN}'
VA, VB = f'THPT Địa Điểm A {RUN}', f'THPT Địa Điểm B {RUN}'
try:
    st, r1 = call('/api/rooms', {'room_code': A, 'venue_name': VA, 'room_number': 21}, admin)
    check(st == 200, 'Tạo địa điểm A · phòng 21', str(r1.get('room_code')))
    st, r2 = call('/api/rooms', {'venue_name': VB, 'room_number': 21}, admin)
    check(st == 200 and r2.get('room_code') and r2.get('room_code') != A,
          'Cùng số phòng 21 ở địa điểm B vẫn tạo được', str(r2.get('room_code')))
    code_b = r2.get('room_code')
    st, r3 = call('/api/rooms', {'venue_name': VA, 'room_number': 21}, admin)
    check(st == 409, 'Trùng địa điểm A + phòng 21 bị chặn', f'st={st} msg={r3.get("message")}')
    st, r4 = call('/api/rooms', {'venue_name': VA, 'room_number': 22}, admin)
    check(st == 200, 'Cùng địa điểm A nhưng khác số phòng 22 vẫn được', str(r4.get('room_code')))
finally:
    st, rooms = call('/api/rooms', token=admin)
    for r in rooms.get('rooms', []):
        if r.get('venue_name', '').startswith(('THPT Địa Điểm A', 'THPT Địa Điểm B')):
            call(f"/api/rooms/{r['room_code']}", token=admin, method='DELETE')
    subprocess.run(['docker', 'cp', os.path.join(ROOT, 'tests', 'cleanup_test_rooms.js'),
                    'focusguard-da-phong-backend:/tmp/cleanup_test_rooms.js'], check=False)
    subprocess.run(['docker', 'exec', '-e', 'NODE_PATH=/app/node_modules', 'focusguard-da-phong-backend',
                    'node', '/tmp/cleanup_test_rooms.js'], check=False)

print(f'\n== {ok} PASS / {fail} FAIL ==')
sys.exit(1 if fail else 0)
