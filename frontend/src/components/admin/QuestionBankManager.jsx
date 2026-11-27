import { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiRequest, downloadAuthenticatedFile } from '@/lib/api';

const EMPTY_FORM = {
  question: '',
  options: ['', '', '', ''],
  correct_index: 0,
};

export function QuestionBankManager({ roomCode, questions, onQuestionsUpdated, onNotify, openDialog }) {
  const fileInputRef = useRef(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingIndex, setEditingIndex] = useState(null);
  const [searchText, setSearchText] = useState('');

  // Import preview state
  const [importPreview, setImportPreview] = useState(null); // { filename, questions, warnings }
  const [importError, setImportError] = useState('');
  const [isImporting, setIsImporting] = useState(false);

  const filteredQuestions = useMemo(() => {
    const kw = searchText.trim().toLowerCase();
    return questions
      .map((q, index) => ({ ...q, originalIndex: index }))
      .filter((q) => !kw || q.question.toLowerCase().includes(kw));
  }, [questions, searchText]);

  const handleSaveQuestion = async (e) => {
    e.preventDefault();
    const cleanedOptions = form.options.map((o) => o.trim());
    if (!form.question.trim() || cleanedOptions.some((o) => !o)) {
      openDialog({
        mode: 'alert',
        variant: 'destructive',
        title: 'Thiếu thông tin câu hỏi',
        description: 'Vui lòng nhập đầy đủ nội dung câu hỏi và 4 phương án trả lời!',
      });
      return;
    }

    const item = {
      question: form.question.trim(),
      options: cleanedOptions,
      correct_index: Number(form.correct_index),
    };

    const nextQuestions = [...questions];
    if (editingIndex !== null) {
      nextQuestions[editingIndex] = item;
    } else {
      nextQuestions.push(item);
    }

    try {
      const res = await apiRequest('/api/upload-questions', {
        method: 'POST',
        role: 'admin',
        body: { room_code: roomCode, questions: nextQuestions, mode: 'replace' },
      });
      setForm(EMPTY_FORM);
      setEditingIndex(null);
      onNotify(res.message);
      onQuestionsUpdated();
    } catch (err) {
      openDialog({
        mode: 'alert',
        variant: 'destructive',
        title: 'Lỗi lưu câu hỏi',
        description: err.message,
      });
    }
  };

  const handleStartEdit = (q, idx) => {
    setEditingIndex(idx);
    setForm({
      question: q.question,
      options: [q.options[0] || '', q.options[1] || '', q.options[2] || '', q.options[3] || ''],
      correct_index: q.correct_index ?? 0,
    });
  };

  const handleDeleteQuestion = (idx) => {
    if (questions.length <= 1) {
      openDialog({
        mode: 'alert',
        variant: 'destructive',
        title: 'Không thể xóa câu hỏi',
        description: 'Phòng thi cần giữ tối thiểu 1 câu hỏi!',
      });
      return;
    }

    openDialog({
      mode: 'confirm',
      variant: 'destructive',
      title: `Xóa Câu hỏi #${idx + 1}?`,
      description: 'Câu hỏi này sẽ bị xóa khỏi ngân hàng đề của phòng thi.',
      confirmText: 'Xóa câu hỏi',
      onConfirm: async () => {
        const nextQuestions = questions.filter((_, i) => i !== idx);
        try {
          await apiRequest('/api/upload-questions', {
            method: 'POST',
            role: 'admin',
            body: { room_code: roomCode, questions: nextQuestions, mode: 'replace' },
          });
          if (editingIndex === idx) {
            setEditingIndex(null);
            setForm(EMPTY_FORM);
          }
          onQuestionsUpdated();
        } catch (err) {
          openDialog({
            mode: 'alert',
            variant: 'destructive',
            title: 'Lỗi xóa câu hỏi',
            description: err.message,
          });
        }
      },
    });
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

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(questions, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `FocusGuard_${roomCode}_BoDe.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    setImportPreview(null);

    try {
      if (file.name.toLowerCase().endsWith('.json')) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : parsed.questions;
        if (!Array.isArray(list) || list.length === 0) {
          throw new Error('File JSON phải là mảng câu hỏi [{ question, options, correct_index }]!');
        }
        setImportPreview({ filename: file.name, questions: list, warnings: [] });
      } else if (file.name.toLowerCase().endsWith('.xlsx')) {
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const res = await apiRequest('/api/questions/parse-excel', {
              method: 'POST',
              role: 'admin',
              body: { file_base64: reader.result },
            });
            setImportPreview({
              filename: file.name,
              questions: res.questions || [],
              warnings: res.warnings || [],
            });
          } catch (err) {
            setImportError(err.message);
          }
        };
        reader.readAsDataURL(file);
      } else {
        setImportError('Chỉ hỗ trợ định dạng .xlsx (Excel) hoặc .json!');
      }
    } catch (err) {
      setImportError(err.message);
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmImport = async (mode) => {
    if (!importPreview?.questions?.length) return;
    setIsImporting(true);
    try {
      const res = await apiRequest('/api/upload-questions', {
        method: 'POST',
        role: 'admin',
        body: { room_code: roomCode, questions: importPreview.questions, mode },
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
              Import Bộ Đề Từ Excel (.xlsx) hoặc JSON
            </CardTitle>
            <CardDescription>
              Tải file Excel mẫu, điền danh sách câu hỏi rồi tải lên để xem trước và lưu vào phòng {roomCode}.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleDownloadTemplate} className="bg-white">
              <Download className="h-4 w-4 text-emerald-600" />
              Tải File Mẫu (.xlsx)
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={handleExportJson} className="bg-white">
              <Download className="h-4 w-4 text-indigo-600" />
              Xuất Bộ Đề (.json)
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
              Bấm để chọn tệp bộ đề (.xlsx hoặc .json)
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Cột Excel: STT | Câu hỏi | Đáp án A | Đáp án B | Đáp án C | Đáp án D | Đáp án đúng (A/B/C/D)
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.json"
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
                    Xem trước tệp: <span className="text-indigo-600">{importPreview.filename}</span> (
                    {importPreview.questions.length} câu hỏi hợp lệ)
                  </p>
                  {importPreview.warnings?.length > 0 && (
                    <p className="text-xs text-amber-700">{importPreview.warnings.join(' | ')}</p>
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

              <div className="max-h-64 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">#</TableHead>
                      <TableHead>Câu hỏi</TableHead>
                      <TableHead>Các phương án</TableHead>
                      <TableHead>Đúng</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {importPreview.questions.map((q, i) => (
                      <TableRow key={i}>
                        <TableCell className="font-bold">{i + 1}</TableCell>
                        <TableCell className="font-medium">{q.question}</TableCell>
                        <TableCell className="text-xs text-slate-600">
                          {q.options.map((o, oi) => `${String.fromCharCode(65 + oi)}. ${o}`).join(' · ')}
                        </TableCell>
                        <TableCell>
                          <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200" variant="outline">
                            {String.fromCharCode(65 + (q.correct_index || 0))}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create/Edit Question + Question List */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-5 h-fit">
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-base">
              <span className="flex items-center gap-2">
                <Plus className="h-5 w-5 text-indigo-600" />
                {editingIndex !== null ? `Sửa Câu Hỏi #${editingIndex + 1}` : 'Tạo Câu Hỏi Mới'}
              </span>
              {editingIndex !== null && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setEditingIndex(null);
                    setForm(EMPTY_FORM);
                  }}
                >
                  Hủy sửa
                </Button>
              )}
            </CardTitle>
            <CardDescription>Tích chọn nút tròn bên trái phương án để đánh dấu đáp án đúng.</CardDescription>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSaveQuestion} className="space-y-3.5">
              <div className="space-y-1.5">
                <Label>Nội dung câu hỏi</Label>
                <textarea
                  rows={3}
                  required
                  placeholder="Nhập nội dung câu hỏi..."
                  value={form.question}
                  onChange={(e) => setForm({ ...form, question: e.target.value })}
                  className="w-full rounded-xl border border-input bg-slate-50/70 px-3 py-2 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div className="space-y-2">
                <Label>4 Phương án & chọn đáp án đúng</Label>
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className={`flex items-center gap-2.5 rounded-xl border p-2 transition ${
                      form.correct_index === idx ? 'border-emerald-400 bg-emerald-50/60' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name="correct_answer_radio"
                      checked={form.correct_index === idx}
                      onChange={() => setForm({ ...form, correct_index: idx })}
                      className="h-4 w-4 cursor-pointer accent-emerald-600"
                      title="Đánh dấu là đáp án đúng"
                    />
                    <span className="w-5 text-xs font-extrabold text-slate-600">
                      {String.fromCharCode(65 + idx)}.
                    </span>
                    <Input
                      required
                      placeholder={`Nhập phương án ${String.fromCharCode(65 + idx)}`}
                      value={form.options[idx]}
                      onChange={(e) => {
                        const nextOpts = [...form.options];
                        nextOpts[idx] = e.target.value;
                        setForm({ ...form, options: nextOpts });
                      }}
                      className="h-9 border-0 bg-transparent px-1 shadow-none focus-visible:ring-0"
                    />
                  </div>
                ))}
              </div>

              <Button type="submit" className="w-full" size="lg">
                {editingIndex !== null ? 'Lưu Thay Đổi Câu Hỏi' : `Thêm Câu Hỏi Vào ${roomCode}`}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Danh Sách Câu Hỏi Phòng {roomCode} ({questions.length})</CardTitle>
              <CardDescription>Đề thi sẽ tự động xáo trộn thứ tự câu và đáp án khi thí sinh vào thi.</CardDescription>
            </div>
            <div className="relative w-full sm:w-60">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                className="pl-9"
                placeholder="Tìm câu hỏi..."
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
            </div>
          </CardHeader>

          <CardContent className="space-y-3 max-h-[640px] overflow-y-auto">
            {filteredQuestions.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">Không có câu hỏi nào phù hợp.</p>
            ) : (
              filteredQuestions.map((q) => (
                <div
                  key={q.originalIndex}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 transition hover:border-indigo-200"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-bold text-slate-900">
                      <span className="text-indigo-600">Câu {q.originalIndex + 1}:</span> {q.question}
                    </p>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Sửa câu hỏi"
                        onClick={() => handleStartEdit(q, q.originalIndex)}
                      >
                        <Pencil className="h-4 w-4 text-indigo-600" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Xóa câu hỏi"
                        onClick={() => handleDeleteQuestion(q.originalIndex)}
                      >
                        <Trash2 className="h-4 w-4 text-red-500" />
                      </Button>
                    </div>
                  </div>
                  <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {q.options.map((opt, optIdx) => {
                      const isCorrect = optIdx === q.correct_index;
                      return (
                        <div
                          key={optIdx}
                          className={`rounded-lg border px-3 py-1.5 text-xs ${
                            isCorrect
                              ? 'border-emerald-300 bg-emerald-50 font-bold text-emerald-800'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          {String.fromCharCode(65 + optIdx)}. {opt}
                          {isCorrect && ' ✓'}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
