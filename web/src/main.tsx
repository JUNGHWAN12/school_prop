import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';

// 이전 버전이 저장해 둔 접속 키 삭제
try { localStorage.removeItem('edu-approval-access-key'); } catch { /* 저장소 사용 불가 */ }

// 뒤로 가기로 돌아오면 브라우저가 이전 화면(입력된 키 포함)을 되살리므로 새로 열어 키를 다시 묻는다
window.addEventListener('pageshow', (e) => { if (e.persisted) window.location.reload(); });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
