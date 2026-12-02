import { BrowserRouter, MemoryRouter, Route, Routes } from 'react-router';
import { PortalPage } from '@/features/portfolio/PortalPage';
import { PortfolioPage } from '@/features/portfolio/PortfolioPage';

interface ApexAppProps {
  initialEntries?: string[];
}

function ApexRoutes() {
  return (
    <Routes>
      <Route path="/" element={<PortalPage />} />
      <Route path="/cv" element={<PortfolioPage />} />
      <Route path="*" element={<PortalPage />} />
    </Routes>
  );
}

export function ApexApp({ initialEntries }: ApexAppProps) {
  if (initialEntries) {
    return (
      <MemoryRouter initialEntries={initialEntries}>
        <ApexRoutes />
      </MemoryRouter>
    );
  }

  return (
    <BrowserRouter>
      <ApexRoutes />
    </BrowserRouter>
  );
}
