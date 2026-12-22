import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiRequest, downloadAuthenticatedFile } from '@/lib/api';

// Diễn giải thống kê loại câu do máy chủ trả về — không chứa nội dung đề
function summaryText(summary = {}) {
  const labels = [
    ['single_choice', 'trắc nghiệm'],
    ['true_false', 'đúng/sai'],
    ['short_answer', 'trả lời ngắn'],
    ['essay', 'tự luận'],
  ];
  return labels
    .filter(([key]) => Number(summary?.[key] || 0) > 0)
    .map(([key, label]) => `${Number(summary[key])} ${label}`)
    .join(' · ');
}

export function QuestionBankManager({ roomCode, onQuestionsUpdated, onNotify, openDialog }) {
  const fileInputRef = useRef(null);

  // Import preview state
  const [importPreview, setImportPreview] = useState(null); // { filename, token, total, summary, warnings }
  const [importError, setImportError] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [examCodeCount, setExamCodeCount] = useState(1);
  const [shuffleOptions, setShuffleOptions] = useState(true);

  // Nhiều mã đề nạp thủ công
  const variantInputRef = useRef(null);
  const [variants, setVariants] = useState([]);
  const [variantCode, setVariantCode] = useState('101');
  const [variantTitle, setVariantTitle] = useState('');
  const [variantBusy, setVariantBusy] = useState(false);
  const [variantError, setVariantError] = useState('');
  const [assignments, setAssignments] = useState([]);
  const [assignMsg, setAssignMsg] = useState('');

  const loadVariants = async () => {
    try {
      const res = await apiRequest('/api/questions/variants', { role: 'admin' });
      const list = res.variants || [];
      setVariants(list);
      if (list.length && !list.some((v) => v.code === variantCode)) setVariantCode(list[list.length - 1].code);
    } catch (err) {
      setVariantError(err.message);
    }
  };

  useEffect(() => {
    loadVariants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleVariantUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setVariantError('');
    setVariantBusy(true);
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Không đọc được tệp trên trình duyệt.'));
        reader.readAsDataURL(file);
      });
      const res = await apiRequest('/api/questions/variants/import', {
        method: 'POST',
        role: 'admin',
        body: { file_base64: base64, filename: file.name, code: variantCode, title: variantTitle, room_code: roomCode },
      });
      onNotify(`Đã nạp mã đề ${res.code}: ${res.count} câu.`);
      await loadVariants();
    } catch (err) {
      setVariantError(err.message);
    } finally {
      setVariantBusy(false);
    }
  };

  const handleDeleteVariant = async (code) => {
    try {
      await apiRequest(`/api/questions/variants/${encodeURIComponent(code)}`, { method: 'DELETE', role: 'admin' });
      onNotify(`Đã xóa mã đề ${code}.`);
      await loadVariants();
    } catch (err) {
      setVariantError(err.message);
    }
  };

  const handleAssign = async () => {
    setVariantBusy(true);
    setVariantError('');
    try {
      const res = await apiRequest('/api/questions/variants/assign', { method: 'POST', role: 'admin', body: {} });
      const list = await apiRequest('/api/questions/variants/assignments', { role: 'admin' });
      setAssignments(list.assignments || []);
      setAssignMsg(
        `Đã gán ${res.assigned} thí sinh cho ${(res.codes || []).length} mã đề.` +
        (res.conflicts?.length ? ` Còn ${res.conflicts.length} cặp SBD sát nhau trùng mã: ${res.conflicts.slice(0, 5).join(', ')}` : ' Không có SBD sát nhau trùng mã.')
      );
      onNotify(`Đã gán mã đề cho ${res.assigned} thí sinh.`);
    } catch (err) {
      setVariantError(err.message);
    } finally {
      setVariantBusy(false);
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      await downloadAuthenticatedFile('/api/questions/template', 'FocusGuard_Mau_Bo_De.xlsx', 'admin');
    } catch (err) {
      openDialog({
        mode: 'alert',
        variant: 'destructive',
        title: 'Không thể tải file mẫu',
        description: err.message,
      });
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    setImportPreview(null);

    const lower = file.name.toLowerCase();
    const allowed = ['.docx', '.pdf', '.txt', '.md', '.xlsx', '.xls', '.csv', '.json', '.html', '.odt', '.pptx', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'];
    if (!allowed.some((ext) => lower.endsWith(ext))) {
      setImportError('Định dạng chưa hỗ trợ. Dùng: docx, pdf, xlsx, xls, csv, json, txt, md, html, odt, pptx, png, jpg, webp.');
      e.target.value = '';
      return;
    }

    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Không đọc được tệp trên trình duyệt.'));
        reader.readAsDataURL(file);
      });

      // Máy chủ đọc đề và giữ câu hỏi lại; trình duyệt chỉ nhận token + thống kê
      const res = await apiRequest('/api/questions/import', {
        method: 'POST',
        role: 'admin',
        body: { file_base64: base64, filename: file.name, room_code: roomCode, save: false },
      });
      setImportPreview({
        filename: file.name,
        token: res.token,
        total: res.total || 0,
        summary: res.summary || {},
        warnings: res.warnings || [],
      });
    } catch (err) {
      setImportError(err.message);
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmImport = async (mode) => {
    if (!importPreview?.token) return;
    setIsImporting(true);
    try {
      const res = await apiRequest('/api/questions/import', {
        method: 'POST',
        role: 'admin',
        body: {
          token: importPreview.token,
          room_code: roomCode,
          mode,
          save: true,
          code_count: examCodeCount,
          shuffle_options: shuffleOptions,
        },
      });
      onNotify(res.message);
      setImportPreview(null);
      onQuestionsUpdated();
    } catch (err) {
      setImportError(err.message);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Import Card */}
      <Card className="border-indigo-200/80 bg-gradient-to-r from-indigo-50/60 via-white to-blue-50/40">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <FileSpreadsheet className="h-5 w-5 text-indigo-600" />
              Import Bộ Đề — Excel / Word / PDF / CSV / JSON / Ảnh
            </CardTitle>
            <CardDescription>
              Tải đề ở bất kỳ định dạng nào: giữ nguyên hình vẽ, công thức, đúng/sai, trả lời ngắn và tự luận. Xem trước rồi mới lưu vào phòng {roomCode}.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleDownloadTemplate} className="bg-white">
              <Download className="h-4 w-4 text-emerald-600" />
              Tải File Mẫu (.xlsx)
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div
            onClick={() => fileInputRef.current?.click()}
            className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-indigo-300 bg-white/80 px-6 py-7 text-center transition hover:border-indigo-500 hover:bg-indigo-50/40"
          >
            <Upload className="mb-2 h-8 w-8 text-indigo-500" />
            <p className="text-sm font-semibold text-slate-800">
              Bấm để chọn đề (.docx, .pdf, .xlsx, .xls, .csv, .json, .txt, .html, .odt, .pptx, ảnh)
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Excel: cột A Câu hỏi · B Loại (Trắc nghiệm khách quan / đúng sai / trả lời ngắn / Tự luận) ·
              C–F các ý A/B/C/D · G Đáp án đúng (vd “B”, “A và B”). Ảnh dán trong Excel được tách ra và gắn vào câu hỏi.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.json,.docx,.pdf,.txt,.md,.html,.odt,.pptx,.png,.jpg,.jpeg,.webp,.gif,.bmp"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>

          {importError && (
            <Alert variant="destructive">
              <AlertDescription>{importError}</AlertDescription>
            </Alert>
          )}

          {importPreview && (
            <div className="space-y-3 rounded-2xl border bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    Đã đọc tệp: <span className="text-indigo-600">{importPreview.filename}</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    {importPreview.total} câu hỏi hợp lệ
                    {summaryText(importPreview.summary) ? ` · ${summaryText(importPreview.summary)}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Nội dung câu hỏi và đáp án được ẩn để đề không bị biết trước khi thi.
                  </p>
                  {importPreview.warnings?.length > 0 && (
                    <p className="mt-1 text-xs text-amber-700">{importPreview.warnings.join(' | ')}</p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isImporting}
                    onClick={() => handleConfirmImport('append')}
                  >
                    + Thêm vào bộ đề hiện tại
                  </Button>
                  <Button
                    size="sm"
                    variant="success"
                    disabled={isImporting}
                    onClick={() => handleConfirmImport('replace')}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Thay thế toàn bộ bộ đề
                  </Button>
                  <Button size="icon" variant="ghost" onClick={() => setImportPreview(null)}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Cấu hình mã đề thi */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Mã Đề Thi</CardTitle>
          <CardDescription>
            Bật nhiều mã đề để mỗi thí sinh nhận một thứ tự câu khác nhau (mã 101, 102, ...), giữ nguyên nội dung.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="code-count">Số mã đề</Label>
            <Input
              id="code-count"
              type="number"
              min={1}
              max={50}
              value={examCodeCount}
              onChange={(e) => setExamCodeCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
              className="w-28"
            />
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={shuffleOptions}
              onChange={(e) => setShuffleOptions(e.target.checked)}
              className="h-4 w-4 accent-indigo-600"
            />
            Xáo thứ tự phương án A/B/C/D
          </label>
          <Button
            type="button"
            size="sm"
            onClick={async () => {
              try {
                const res = await apiRequest('/api/questions/settings', {
                  method: 'POST',
                  role: 'admin',
                  body: { room_code: roomCode, code_count: examCodeCount, shuffle_options: shuffleOptions },
                });
                onNotify(`Đã lưu: ${res.code_count} mã đề, xáo phương án: ${res.shuffle_options ? 'có' : 'không'}.`);
                onQuestionsUpdated();
              } catch (err) {
                setImportError(err.message);
              }
            }}
          >
            Lưu cấu hình
          </Button>
        </CardContent>
      </Card>

      {/* Nhiều mã đề nạp thủ công */}
      <Card className="border-emerald-200/70 bg-gradient-to-r from-emerald-50/50 via-white to-teal-50/30">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Nhiều Mã Đề — Nạp Thủ Công</CardTitle>
          <CardDescription>
            Mỗi mã đề là một file riêng (có thể khác số câu, khác đáp án). Thí sinh được gán cố định theo số báo danh;
            hai SBD sát nhau luôn nhận mã khác nhau. Khi chưa nạp mã nào, hệ thống giữ nguyên cách chia mã tự động như trước.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="variant-code">Mã đề</Label>
              <Input
                id="variant-code"
                value={variantCode}
                onChange={(e) => setVariantCode(e.target.value.toUpperCase())}
                placeholder="101"
                className="w-28"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="variant-title">Tên gợi nhớ (không bắt buộc)</Label>
              <Input
                id="variant-title"
                value={variantTitle}
                onChange={(e) => setVariantTitle(e.target.value)}
                placeholder="Đề chính thức"
                className="w-56"
              />
            </div>
            <Button type="button" size="sm" disabled={variantBusy} onClick={() => variantInputRef.current?.click()}>
              <Upload className="h-4 w-4" /> Nạp file cho mã {variantCode || '...'}
            </Button>
            <input
              ref={variantInputRef}
              type="file"
              accept=".docx,.pdf,.xlsx,.xls,.csv,.json,.txt,.md,.html,.odt,.pptx,.png,.jpg,.jpeg,.webp,.gif,.bmp"
              onChange={handleVariantUpload}
              className="hidden"
            />
            <Button type="button" size="sm" variant="outline" disabled={variantBusy || !variants.length} onClick={handleAssign}>
              Gán mã cho toàn bộ thí sinh
            </Button>
          </div>

          {variantError && (
            <Alert variant="destructive"><AlertDescription>{variantError}</AlertDescription></Alert>
          )}
          {assignMsg && (
            <p className="text-xs font-medium text-emerald-700">{assignMsg}</p>
          )}

          {variants.length === 0 ? (
            <p className="rounded-xl border border-dashed bg-white/70 px-4 py-3 text-sm text-slate-500">
              Chưa có mã đề thủ công nào. Nhập mã (vd 101) rồi nạp file để tạo mã đầu tiên.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-white">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Mã</th>
                    <th className="px-3 py-2">Tên</th>
                    <th className="px-3 py-2">Số câu</th>
                    <th className="px-3 py-2">Cơ cấu</th>
                    <th className="px-3 py-2">Tệp</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {variants.map((v) => (
                    <tr key={v.code} className="border-t">
                      <td className="px-3 py-2 font-bold text-emerald-700">{v.code}</td>
                      <td className="px-3 py-2">{v.title || '—'}</td>
                      <td className="px-3 py-2">{v.count}</td>
                      <td className="px-3 py-2 text-xs text-slate-600">{summaryText(v.stats) || '—'}</td>
                      <td className="max-w-[240px] truncate px-3 py-2 text-xs text-slate-500" title={v.filename}>{v.filename || '—'}</td>
                      <td className="px-3 py-2 text-right">
                        <Button size="icon" variant="ghost" disabled={variantBusy} onClick={() => handleDeleteVariant(v.code)}>
                          <X className="h-4 w-4 text-rose-600" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {assignments.length > 0 && (
            <details className="rounded-xl border bg-white p-3">
              <summary className="cursor-pointer text-sm font-semibold text-slate-700">
                Bảng gán mã theo SBD ({assignments.length} thí sinh)
              </summary>
              <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4">
                {assignments.map((a) => (
                  <div key={a.student_id} className="flex justify-between border-b border-dashed py-1">
                    <span className="font-mono">{a.student_id}</span>
                    <span className="font-bold text-emerald-700">{a.exam_code}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </CardContent>
      </Card>

    </div>
  );
}
