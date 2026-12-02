import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PortfolioApp } from './pages/PortfolioApp';
import './styles/index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PortfolioApp />
  </StrictMode>,
);
