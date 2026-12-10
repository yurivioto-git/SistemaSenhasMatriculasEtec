import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AdminPage } from './pages/AdminPage';
import { HomePage } from './pages/HomePage';
import { StationPage } from './pages/StationPage';
import { TotemPage } from './pages/TotemPage';
import { TvPage } from './pages/TvPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/totem" element={<TotemPage />} />
        <Route path="/tv" element={<TvPage />} />
        <Route path="/atendimento" element={<StationPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
