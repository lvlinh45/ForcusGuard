"""Test các đề mẫu có trong bản gốc: DE, DE TIN, DE TOAN, ảnh mon toan."""
import base64, json, os, urllib.request, urllib.error, sys
ROOT = os.path.dirname(os.path.abspath(__file__))
BASE = os.environ.get('FG_BASE', 'http://192.168.1.3:5000')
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
        with urllib.request.urlopen(r, timeout=180) as x:
            raw = x.read().decode('utf8', 'replace')
            return x.status, json.loads(raw) if raw.strip().startswith(('{', '[')) else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf8', 'replace')
        return e.code, json.loads(raw) if raw.strip().startswith(('{', '[')) else {'raw': raw[:200]}

st, login = call('/api/admin/login', {'username': 'gv1', 'password': 'proctor@2026'})
admin = login.get('token')
ok = fail = 0

cases = [
    ('DE/DE GOC GIUA KI 1 TIN 12.docx', 28),
    ('DE/DETIN.xlsx', 2),
    ('DE/Tổ 11- Đợt 7 -KHẢO SÁT TOÁN 12-THPT-TRẦN NHÂN TÔNG-HÀ NỘI.docx', 22),
    ('DE TOAN/TOÁN.xlsx', 1),
    ('DE TIN/DETIN.xlsx', 4),
    ('anh mon toan/1.png', 1),
]
for rel, expected in cases:
    p = os.path.join(ROOT, rel)
    if not os.path.exists(p):
        print('MISSING', rel); fail += 1; continue
    raw = base64.b64encode(open(p, 'rb').read()).decode()
    st, res = call('/api/questions/import', {
        'file_base64': raw, 'filename': os.path.basename(rel),
        'room_code': 'PHONG1', 'save': False}, admin)
    good = st == 200 and res.get('total', 0) >= expected
    print(('PASS' if good else 'FAIL'), rel, f"st={st} total={res.get('total')} expect>={expected} fmt={res.get('format')} warn={len(res.get('warnings') or [])}")
    ok += good; fail += (not good)

print(f'\n== {ok} PASS / {fail} FAIL ==')
sys.exit(1 if fail else 0)
