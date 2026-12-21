// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HashRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { CompareProvider } from '../../src/context/CompareContext.tsx';
import { SearchPage } from '../../src/pages/SearchPage.tsx';

vi.mock('../../src/context/DataContext.tsx', async () => {
  const { fixtureDb } = await import('./helpers.ts');
  const db = fixtureDb();
  return { useData: () => ({ state: { status: 'ready', db, meta: db.meta }, today: '2026-12-21' }) };
});

afterEach(cleanup);

it('preserves both rapid filter updates before the HashRouter rerenders', () => {
  window.history.replaceState(null, '', '#/search?q=rosuvastatin&page=2');
  render(<HashRouter><CompareProvider><SearchPage /></CompareProvider></HashRouter>);
  const type = screen.getByLabelText<HTMLSelectElement>('Application type');
  const status = screen.getByLabelText<HTMLSelectElement>('Marketing status');

  act(() => {
    fireEvent.change(type, { target: { value: 'A' } });
    fireEvent.change(status, { target: { value: 'RX' } });
  });

  expect(window.location.hash).toBe('#/search?q=rosuvastatin&type=A&status=RX');
  expect(type.value).toBe('A');
  expect(status.value).toBe('RX');
  expect(screen.queryAllByTitle(/^New Drug Application/)).toHaveLength(0);
  expect(screen.getAllByTitle('Abbreviated New Drug Application (generic)').length).toBeGreaterThan(0);
});
