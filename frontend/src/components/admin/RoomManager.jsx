import { useState } from 'react';
import { ArrowRightLeft, Building2, CheckCircle2, PlusCircle, Trash2 } from 'lucide-react';
import { RoomPill } from '@/components/shared/RoomPill';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiRequest } from '@/lib/api';

export function RoomManager({
  rooms,
  selectedRoom,
  onSelectRoom,
  onRoomsChanged,
  onNotify,
  openDialog,
}) {
  const [roomInput, setRoomInput] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const handleCreate = async (e) => {
    e.preventDefault();
    const cleaned = roomInput.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!cleaned) {
      openDialog({
        mode: 'alert',
        variant: 'destructive',
        title: 'Mã phòng không hợp lệ',
        description: 'Vui lòng nhập mã phòng chỉ gồm chữ cái, số, dấu gạch ngang hoặc gạch dưới (VD: PHONG3).',
      });
      return;
    }

    setIsCreating(true);
    try {
      const res = await apiRequest('/api/rooms', {
        method: 'POST',
        role: 'admin',
        body: { room_code: cleaned },
      });
      onRoomsChanged(res.available_rooms || []);
      onSelectRoom(cleaned);
      setRoomInput('');
      onNotify(res.message || `Đã tạo phòng thi ${cleaned}!`);
    } catch (err) {
      openDialog({
        mode: 'alert',
        variant: 'destructive',
        title: 'Không thể tạo phòng',
        description: err.message,
      });
    } finally {
      setIsCreating(false);
    }
  };

  const requestDeleteRoom = (roomCode) => {
    if (rooms.length <= 1) {
      openDialog({
        mode: 'alert',
        variant: 'destructive',
        title: 'Không thể xóa phòng cuối cùng',
        description: 'Hệ thống cần giữ lại ít nhất 1 phòng thi đang hoạt động.',
      });
      return;
    }

    openDialog({
      mode: 'confirm',
      variant: 'destructive',
      title: `Xóa phòng thi ${roomCode}?`,
      description: `Toàn bộ tài khoản thí sinh, bộ đề, phiên thi, nhật ký vi phạm và ảnh bằng chứng của phòng ${roomCode} sẽ bị xóa vĩnh viễn.`,
      confirmText: 'Xóa phòng',
      onConfirm: async () => {
        try {
          const res = await apiRequest(`/api/rooms/${encodeURIComponent(roomCode)}`, {
            method: 'DELETE',
            role: 'admin',
          });
          const remaining = res.available_rooms || [];
          onRoomsChanged(remaining);
          if (selectedRoom === roomCode && remaining.length > 0) {
            onSelectRoom(remaining[0]);
          }
          onNotify(res.message || `Đã xóa phòng ${roomCode}.`);
        } catch (err) {
          openDialog({
            mode: 'alert',
            variant: 'destructive',
            title: 'Lỗi xóa phòng',
            description: err.message,
          });
        }
      },
    });
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <Card className="h-fit lg:col-span-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <PlusCircle className="h-5 w-5 text-indigo-600" />
            Tạo Phòng Thi Mới
          </CardTitle>
          <CardDescription>
            Mỗi phòng thi có ngân hàng đề, danh sách tài khoản thí sinh và nhật ký giám sát tách biệt.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-room-code">Mã phòng thi</Label>
              <Input
                id="new-room-code"
                required
                placeholder="VD: PHONG3, A101"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" disabled={isCreating}>
              <PlusCircle className="h-4 w-4" />
              {isCreating ? 'Đang tạo phòng...' : 'Tạo Phòng Thi'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="lg:col-span-8">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-indigo-600" />
            Danh Sách Phòng Thi ({rooms.length})
          </CardTitle>
          <CardDescription>
            Chọn phòng để chuyển nhanh ngữ cảnh quản lý hoặc xóa những phòng không còn sử dụng.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mã Phòng</TableHead>
                <TableHead>Trạng Thái</TableHead>
                <TableHead className="text-right">Thao Tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rooms.map((roomCode) => {
                const isActive = roomCode === selectedRoom;
                return (
                  <TableRow key={roomCode} className={isActive ? 'bg-indigo-50/40' : ''}>
                    <TableCell>
                      <RoomPill roomCode={roomCode} />
                    </TableCell>
                    <TableCell>
                      {isActive ? (
                        <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Đang quản lý
                        </Badge>
                      ) : (
                        <span className="text-xs text-slate-500">Sẵn sàng</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        {!isActive && (
                          <Button size="sm" variant="outline" onClick={() => onSelectRoom(roomCode)}>
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            Chọn phòng
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={rooms.length <= 1}
                          onClick={() => requestDeleteRoom(roomCode)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Xóa phòng
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
