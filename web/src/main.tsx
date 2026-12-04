import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ApexApp } from '@/apps/ApexApp';
import '@/styles/index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ApexApp />
  </StrictMode>,
);
