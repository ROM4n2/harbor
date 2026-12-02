import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SpaceApp } from './pages/SpaceApp';
import './styles/index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SpaceApp />
  </StrictMode>,
);
