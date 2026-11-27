import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import StudentExamPage from './pages/StudentExamPage';
import AdminDashboardPage from './pages/AdminDashboardPage';
import StudentProfilePage from './pages/StudentProfilePage';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<StudentExamPage />} />
        <Route path="/student" element={<StudentExamPage />} />
        <Route path="/student.html" element={<StudentExamPage />} />
        <Route path="/admin" element={<AdminDashboardPage />} />
        <Route path="/admin/login" element={<AdminDashboardPage />} />
        <Route path="/admin.html" element={<AdminDashboardPage />} />
        <Route path="/student-profile/:id" element={<StudentProfilePage />} />
        <Route path="/student-profile.html" element={<StudentProfilePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
