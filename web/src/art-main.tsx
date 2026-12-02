import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ArtApp } from './pages/ArtApp';
import './styles/index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ArtApp />
  </StrictMode>,
);
