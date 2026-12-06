import { HashRouter, Route, Routes } from 'react-router';
import { Layout } from './components/Layout.tsx';
import { NotFound } from './components/ui.tsx';
import { CompareProvider } from './context/CompareContext.tsx';
import { DataProvider } from './context/DataContext.tsx';
import { AnalyticsPage } from './pages/AnalyticsPage.tsx';
import { ApplicationPage } from './pages/ApplicationPage.tsx';
import { ComparePage } from './pages/ComparePage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { MethodologyPage } from './pages/MethodologyPage.tsx';
import { SearchPage } from './pages/SearchPage.tsx';

/**
 * HashRouter keeps every route working on GitHub Pages, which has no
 * server-side rewrites: deep links such as /PharmDB/#/application/N021366
 * always load index.html.
 */
export function App() {
  return (
    <HashRouter>
      <DataProvider>
        <CompareProvider>
          <Layout>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/application/:id" element={<ApplicationPage />} />
              <Route path="/compare" element={<ComparePage />} />
              <Route path="/analytics" element={<AnalyticsPage />} />
              <Route path="/methodology" element={<MethodologyPage />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Layout>
        </CompareProvider>
      </DataProvider>
    </HashRouter>
  );
}
