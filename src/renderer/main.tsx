import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { getCurrentWindow } from '@tauri-apps/api/window';
import './index.css';

// The native title bar is hidden, so the header moves the window.
document.addEventListener('mousedown', (e) => {
  const target = e.target as Element;
  if (e.button !== 0 || !target.closest('.drag-region') || target.closest('.no-drag')) return;
  e.preventDefault();
  if (e.detail === 2) getCurrentWindow().toggleMaximize();
  else getCurrentWindow().startDragging();
});

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
