import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { useCompare } from '../context/CompareContext.tsx';
import { useData } from '../context/DataContext.tsx';
import { formatDate, formatTimestamp } from '../lib/format.ts';
import { FDA_LINKS, REPO_URL } from '../lib/reference.ts';

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="7" fill={light ? '#ffffff' : '#0d1b33'} />
        <path
          d="M9 23V9h7.2a4.8 4.8 0 0 1 0 9.6H12.6"
          fill="none"
          stroke={light ? '#0d1b33' : '#ffffff'}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="22.5" cy="22.5" r="2.6" fill="#14b8a6" />
      </svg>
      <span className={`text-lg font-semibold tracking-tight ${light ? 'text-white' : 'text-navy-900'}`}>
        Pharm<span className="text-teal-600">DB</span>
      </span>
    </span>
  );
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

const NAV = [
  { to: '/search', label: 'Search' },
  { to: '/compare', label: 'Compare' },
  { to: '/analytics', label: 'Analytics' },
  { to: '/methodology', label: 'Methodology' },
];

function Header() {
  const { ids } = useCompare();
  const [open, setOpen] = useState(false);

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-md px-3 py-2 text-sm font-medium transition-colors ${
      isActive ? 'bg-white/10 text-white' : 'text-navy-100 hover:bg-white/5 hover:text-white'
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-navy-800 bg-navy-900">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link to="/" className="rounded-md" aria-label="PharmDB home">
          <Logo light />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} className={navClass}>
              {n.label}
              {n.to === '/compare' && ids.length > 0 && (
                <span className="ml-1.5 rounded-full bg-teal-500 px-1.5 py-0.5 text-xs font-semibold text-navy-950">
                  {ids.length}
                </span>
              )}
            </NavLink>
          ))}
          <a
            href={REPO_URL}
            className="ml-2 flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-navy-100 hover:bg-white/5 hover:text-white"
            target="_blank"
            rel="noopener noreferrer"
          >
            <GitHubIcon />
            GitHub
          </a>
        </nav>
        <button
          type="button"
          className="rounded-md p-2 text-navy-100 hover:bg-white/10 md:hidden"
          aria-expanded={open}
          aria-controls="mobile-nav"
          onClick={() => setOpen((o) => !o)}
        >
          <span className="sr-only">{open ? 'Close menu' : 'Open menu'}</span>
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>
      {open && (
        <nav id="mobile-nav" aria-label="Main" className="border-t border-navy-800 px-4 pb-4 md:hidden">
          <div className="flex flex-col gap-1 pt-2">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} className={navClass} onClick={() => setOpen(false)}>
                {n.label}
                {n.to === '/compare' && ids.length > 0 ? ` (${ids.length})` : ''}
              </NavLink>
            ))}
            <a href={REPO_URL} className={navClass({ isActive: false })} target="_blank" rel="noopener noreferrer">
              GitHub repository
            </a>
          </div>
        </nav>
      )}
    </header>
  );
}

function Footer() {
  const { state } = useData();
  const meta = state.meta;
  return (
    <footer className="mt-16 border-t border-navy-800 bg-navy-900 text-navy-100">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-3">
        <div>
          <Logo light />
          <p className="mt-3 text-sm text-navy-200">Pharmaceutical intelligence, simplified.</p>
          <p className="mt-4 text-sm leading-6 text-navy-200">
            An independent research project. Not affiliated with or endorsed by the U.S. Food and Drug Administration.
            Not legal, medical, or investment advice.
          </p>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-white">Data provenance</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div>
              <dt className="text-navy-300">Source</dt>
              <dd>
                <a href={FDA_LINKS.dataFiles} className="text-white underline decoration-white/30 underline-offset-2 hover:decoration-white" target="_blank" rel="noopener noreferrer">
                  FDA Orange Book data files
                </a>
              </dd>
            </div>
            {meta && (
              <>
                <div>
                  <dt className="text-navy-300">FDA file</dt>
                  <dd className="tabular">
                    {meta.source.fileName ?? 'Orange Book ZIP'}
                    {meta.source.lastModified && <> · published {formatTimestamp(meta.source.lastModified)}</>}
                  </dd>
                </div>
                <div>
                  <dt className="text-navy-300">Last successful update</dt>
                  <dd className="tabular">{formatTimestamp(meta.processedAt)}</dd>
                </div>
                <div>
                  <dt className="text-navy-300">Most recent approval in data</dt>
                  <dd className="tabular">{formatDate(meta.latestApprovalDate)}</dd>
                </div>
              </>
            )}
          </dl>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-white">Explore</h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li><Link to="/search" className="hover:text-white">Search the Orange Book</Link></li>
            <li><Link to="/analytics" className="hover:text-white">Analytics dashboard</Link></li>
            <li><Link to="/methodology" className="hover:text-white">Methodology &amp; data sources</Link></li>
            <li>
              <a href={REPO_URL} className="hover:text-white" target="_blank" rel="noopener noreferrer">
                Source code on GitHub
              </a>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-navy-800">
        <p className="mx-auto max-w-7xl px-4 py-4 text-xs text-navy-300 sm:px-6">
          Orange Book data is a U.S. government work published by FDA. Listed patent and exclusivity dates do not
          predict when generic products will reach the market.
        </p>
      </div>
    </footer>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const location = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-navy-900"
      >
        Skip to content
      </a>
      <Header />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      <Footer />
    </div>
  );
}
