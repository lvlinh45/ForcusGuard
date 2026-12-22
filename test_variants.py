"""Test nhiều mã đề thủ công: nạp từng mã, gán theo SBD, làm bài đúng mã, chấm đúng đáp án."""
import base64, json, os, sys, urllib.request, urllib.error

BASE = os.environ.get('FG_BASE', 'http://192.168.1.3:5000')
ROOT = r'C:\Users\Nguyen Ngoc Anh Quan\fgsync\ForcusGuard-main'
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'tests', 'fixtures')
REAL = os.path.join(D, 'De_Kiem_Tra_CKI_Vat_Li_11_THPT_Hai_Lang_Ma_De_1104-v2.docx')
cfg = {}
for l in open(os.path.join(ROOT, '.env'), encoding='utf8'):
    l = l.strip()
    if l and not l.startswith('#') and '=' in l:
        k, v = l.split('=', 1); cfg[k] = v.strip('"')

def call(path, body=None, token=None, method=None):
    h = {'Content-Type': 'application/json'}
    if token: h['Authorization'] = 'Bearer ' + token
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode() if body is not None else None,
                                 headers=h, method=method or ('POST' if body is not None else 'GET'))
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            raw = r.read().decode('utf8', 'replace')
            return r.status, json.loads(raw) if raw.strip().startswith(('{', '[')) else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf8', 'replace')
        return e.code, json.loads(raw) if raw.strip().startswith(('{', '[')) else {'raw': raw[:200]}

ok = fail = 0
def check(cond, name, detail=''):
    global ok, fail
    ok += bool(cond); fail += (not cond)
    print(('PASS' if cond else 'FAIL'), name, detail)

st, login = call('/api/admin/login', {'username': 'gv1', 'password': 'proctor@2026'})
admin = login.get('token')
check(st == 200 and admin, 'Đăng nhập admin')

# dọn mã đề cũ nếu có
st, cur = call('/api/questions/variants?room=PHONG1', token=admin)
for v in (cur.get('variants') or []):
    call('/api/questions/variants/' + v['code'], token=admin, method='DELETE')

specs = [('101', os.path.join(D, 'de.json'), 4), ('102', os.path.join(D, 'de.csv'), 2), ('103', REAL, 25)]
for code, path, n in specs:
    raw = base64.b64encode(open(path, 'rb').read()).decode()
    st, r = call('/api/questions/variants/import', {
        'file_base64': raw, 'filename': os.path.basename(path), 'code': code,
        'title': 'Đề ' + code, 'room_code': 'PHONG1'}, admin)
    check(st == 200 and r.get('count') == n, f'Nạp riêng mã {code}', f"st={st} count={r.get('count')} ({os.path.basename(path)})")

st, r = call('/api/questions/variants/import', {'file_base64': 'x', 'filename': 'a.pdf', 'code': '!@#', 'room_code': 'PHONG1'}, admin)
check(st == 400, 'Mã đề sai định dạng bị từ chối', f'st={st}')

st, vlist = call('/api/questions/variants?room=PHONG1', token=admin)
codes = [v['code'] for v in vlist.get('variants', [])]
check(sorted(codes) == ['101', '102', '103'], 'Danh sách 3 mã đề', str(codes))
check(all('questions' not in v for v in vlist.get('variants', [])), 'Danh sách không lộ nội dung câu hỏi')

st, al = call('/api/questions/variants/assignments?room=PHONG1', token=admin)
rows = al.get('assignments', [])
check(len(rows) >= 8, 'Gán cho mọi thí sinh trong phòng', f'n={len(rows)}')
by = {r['student_id']: r['exam_code'] for r in rows}
check(set(by.values()) <= {'101', '102', '103'} and len(set(by.values())) == 3, 'Dùng cả 3 mã đề', str(sorted(set(by.values()))))

def nat(s): return (s.split('-')[0], int(s.split('-')[1]))
sids = sorted(by, key=nat)
conf = [(sids[i], sids[i+1], by[sids[i]]) for i in range(len(sids)-1) if by[sids[i]] == by[sids[i+1]]]
conf2 = [(sids[i], sids[i+2]) for i in range(len(sids)-2) if by[sids[i]] == by[sids[i+2]]]
check(not conf, '2 SBD liền kề luôn khác mã', str(conf[:3]))
check(not conf2, 'SBD cách 1 (khoảng cách 2) khác mã', str(conf2[:3]))

# Tự động gán: gọi lại assign không đổi mã (ổn định)
st, r2 = call('/api/questions/variants/assign', {'room_code': 'PHONG1'}, admin)
st, al2 = call('/api/questions/variants/assignments?room=PHONG1', token=admin)
by2 = {r['student_id']: r['exam_code'] for r in al2.get('assignments', [])}
check(by == by2, 'Gán lại cho kết quả ổn định')
check(not r2.get('conflicts'), 'Server báo 0 xung đột', str(r2.get('conflicts')))

# Thí sinh làm bài đúng mã được gán
def student_login(sid):
    st, p = call('/api/student/auth', {'student_id': sid, 'password': '111'})
    return p.get('token')

t1 = student_login('P1-01')
st, ex = call('/api/get-exam/P1-01', token=t1)
code1 = ex.get('exam_code')
check(st == 200 and code1 == by.get('P1-01'), 'P1-01 nhận đúng mã đã gán', f"server={code1} assign={by.get('P1-01')}")
n1 = ex.get('exam', [])
t1b = student_login('P1-01')
st, exb = call('/api/get-exam/P1-01', token=t1b)
check(exb.get('exam_code') == code1 and [q['question'] for q in exb.get('exam', [])] == [q['question'] for q in n1], 'Tải lại vẫn đúng mã và đúng thứ tự câu')

# Lấy thí sinh có mã 101 để nộp bài kiểm tra chấm điểm
cands = [s for s, c in by.items() if c == '101' and s != 'P1-02']
target = cands[0] if cands else next(s for s, c in by.items() if c == '101')
pwd = '111' if target.startswith('P1-') else '333'
# reset session trước khi nộp: dùng DB xoá ở bước ngoài; ở đây bỏ qua nếu đã nộp
tok = student_login(target)
st, ex = call('/api/get-exam/' + target, token=tok)
exam = ex.get('exam', [])
ans = []
for q in exam:
    si = q['source_index']
    if q['type'] == 'single_choice':
        # chọn phương án 'Newton' (đúng trong de.json) nếu có, còn lại chọn đầu tiên
        pick = 'Newton' if 'Newton' in q['options'] else (q['options'] or [''])[0]
        ans.append({'source_index': si, 'type': 'single_choice', 'selected_answer': pick})
    elif q['type'] == 'true_false':
        ans.append({'source_index': si, 'type': 'true_false', 'statement_answers': [True, False]})
    elif q['type'] == 'short_answer':
        ans.append({'source_index': si, 'type': 'short_answer', 'answer_text': 'v = s/t'})
    else:
        ans.append({'source_index': si, 'type': 'essay', 'answer_text': 'Bài làm thử'})
targetCode = by[target]
st, sub = call('/api/exam/submit', {'exam_code': targetCode, 'answers': ans}, tok)
subscore = (sub.get('result') or {}).get('score')
check(st == 200 and sub.get('success'), f'{target} nộp bài mã {targetCode}', f"score={subscore}")
if targetCode == '101':
    check(abs(float(subscore if subscore is not None else -1) - 7.5) < 0.01, 'Chấm đúng theo đề mã 101 (3/4 câu đúng)', f"score={subscore}")

st, rev = call('/api/exam/review/' + target, token=tok)
revs = rev.get('review', [])
check(rev.get('exam_code') == targetCode, 'Xem lại đúng mã đề', f"code={rev.get('exam_code')}")
if targetCode == '101':
    qs = {r['type']: r for r in revs}
    check(qs.get('single_choice', {}).get('is_correct') is True, 'Câu trắc nghiệm được chấm đúng theo đáp án mã 101')
    check(qs.get('short_answer', {}).get('is_correct') is True, 'Câu trả lời ngắn được chấm đúng')
    check(qs.get('essay', {}).get('needs_manual_grading') is True, 'Câu tự luận chờ chấm tay')

# Xóa 1 mã -> thí sinh mã đó được gán lại mã khác hợp lệ
st, dr = call('/api/questions/variants/102', token=admin, method='DELETE')
check(st == 200 and dr.get('removed') == 1, 'Xóa mã 102')
st, al3 = call('/api/questions/variants/assignments', token=admin)
codes3 = {r['exam_code'] for r in al3.get('assignments', [])}
check(codes3 <= {'101', '103'} and len(codes3) == 2, 'Sau khi xóa, chỉ còn mã 101/103', str(sorted(codes3)))

print(f'\n== {ok} PASS / {fail} FAIL ==')
sys.exit(1 if fail else 0)
