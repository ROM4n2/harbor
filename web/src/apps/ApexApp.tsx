import { BrowserRouter, MemoryRouter, Route, Routes } from 'react-router';
import { PortalPage } from '@/features/portfolio/PortalPage';
import { PortfolioPage } from '@/features/portfolio/PortfolioPage';
import { TransitionProvider } from '@/shared/stage/TransitionContext';

interface ApexAppProps {
  initialEntries?: string[];
  transitionMs?: number;
}

function ApexRoutes({ transitionMs }: { transitionMs?: number }) {
  return (
    <TransitionProvider
      surface="apex"
      exitDurationMs={transitionMs}
      enterDurationMs={transitionMs === 0 ? 0 : undefined}
    >
      <Routes>
        <Route path="/" element={<PortalPage />} />
        <Route path="/cv" element={<PortfolioPage />} />
        <Route path="*" element={<PortalPage />} />
      </Routes>
    </TransitionProvider>
  );
}

export function ApexApp({ initialEntries, transitionMs }: ApexAppProps) {
  if (initialEntries) {
    return (
      <MemoryRouter initialEntries={initialEntries}>
        <ApexRoutes transitionMs={transitionMs} />
      </MemoryRouter>
    );
  }

  return (
    <BrowserRouter>
      <ApexRoutes transitionMs={transitionMs} />
    </BrowserRouter>
  );
}
