"""Test upload đề thật qua API: nhiều định dạng, đối chiếu số câu, không sót."""
import base64, json, os, ssl, urllib.request, urllib.error, sys

BASE = os.environ.get('FG_BASE', 'http://192.168.1.3:5000')
ENV = r'C:\Users\Nguyen Ngoc Anh Quan\fgsync\ForcusGuard-main\.env'
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'tests', 'fixtures')
REAL = os.path.join(D, 'De_Kiem_Tra_CKI_Vat_Li_11_THPT_Hai_Lang_Ma_De_1104-v2.docx')
cfg = {}
for l in open(ENV, encoding='utf8'):
    l = l.strip()
    if l and not l.startswith('#') and '=' in l:
        k, v = l.split('=', 1); cfg[k] = v.strip('"')

def call(path, body, token=None):
    h = {'Content-Type': 'application/json'}
    if token: h['Authorization'] = 'Bearer ' + token
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(), headers=h, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, json.loads(r.read().decode('utf8', 'replace'))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode('utf8', 'replace') or '{}')

st, login = call('/api/admin/login', {'username': 'gv1', 'password': 'proctor@2026'})
assert st == 200 and login.get('token'), (st, login)
token = login['token']
ok = fail = 0
files = [
    (REAL, 25),
    *[(os.path.join(D, f), n) for f, n in [
        ('de.json', 4), ('de.csv', 2), ('de.xls', 2), ('de.html', 2),
        ('de.odt', 2), ('de.pptx', 2), ('de.png', 1),
        ('de_internet_1.pdf', 22), ('de_internet_2.pdf', 88), ('de_internet_3.pdf', 26)]]
]
for path, expected in files:
    if not os.path.exists(path):
        print('MISSING', path); fail += 1; continue
    raw = base64.b64encode(open(path, 'rb').read()).decode()
    st, r = call('/api/questions/import', {
        'file_base64': raw, 'filename': os.path.basename(path),
        'room_code': 'PHONG1', 'save': False
    }, token)
    good = st == 200 and r.get('success') and r.get('total', 0) >= expected
    print(('PASS' if good else 'FAIL'), os.path.basename(path),
          f"st={st} total={r.get('total')} expected>={expected} format={r.get('format')} warn={len(r.get('warnings') or [])}")
    if not good: print('   ', str(r)[:250])
    ok += good; fail += (not good)
print(f'\n== {ok} PASS / {fail} FAIL ==')
sys.exit(1 if fail else 0)
