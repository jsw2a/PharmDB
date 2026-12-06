import { useId, useState, type FormEvent } from 'react';
import { SEARCH_FIELDS, type SearchField } from '../lib/search.ts';

const PLACEHOLDERS: Record<SearchField, string> = {
  all: 'Drug, ingredient, applicant, NDA/ANDA no., or patent no.',
  drug: 'e.g. Eliquis',
  ingredient: 'e.g. semaglutide',
  applicant: 'e.g. Pfizer',
  application: 'e.g. NDA 021366',
  patent: 'e.g. 9,326,945 or RE44733',
};

/** Uncontrolled after mount: give it a `key` derived from the URL to reset it on navigation. */
interface Props {
  initialQuery?: string;
  initialField?: SearchField;
  size?: 'large' | 'normal';
  onSubmit: (query: string, field: SearchField) => void;
}

export function SearchBox({ initialQuery = '', initialField = 'all', size = 'normal', onSubmit }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [field, setField] = useState<SearchField>(initialField);
  const id = useId();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(query.trim(), field);
  };

  const large = size === 'large';
  return (
    <form role="search" onSubmit={submit} className="w-full">
      <div
        className={`flex flex-col gap-2 rounded-xl bg-white sm:flex-row sm:items-stretch sm:gap-0 ${
          large ? 'p-2 shadow-lg shadow-navy-950/20 ring-1 ring-navy-900/5' : 'border border-slate-300 p-1'
        }`}
      >
        <label htmlFor={`${id}-field`} className="sr-only">
          Search in
        </label>
        <select
          id={`${id}-field`}
          value={field}
          onChange={(e) => setField(e.target.value as SearchField)}
          className={`rounded-lg border-0 bg-slate-100 px-3 font-medium text-navy-800 focus:ring-2 focus:ring-teal-600/40 focus:outline-none sm:rounded-r-none ${
            large ? 'py-3 text-sm sm:w-48' : 'py-2 text-sm sm:w-44'
          }`}
        >
          {SEARCH_FIELDS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <label htmlFor={`${id}-q`} className="sr-only">
          Search query
        </label>
        <input
          id={`${id}-q`}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={PLACEHOLDERS[field]}
          autoComplete="off"
          spellCheck={false}
          className={`min-w-0 flex-1 border-0 bg-transparent px-3 text-slate-900 placeholder:text-slate-500 focus:ring-0 focus:outline-none ${
            large ? 'py-3 text-base' : 'py-2 text-sm'
          }`}
        />
        <button type="submit" className={`btn btn-primary bg-teal-700 hover:bg-teal-800 ${large ? 'px-6 py-3 text-base' : ''}`}>
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="9" cy="9" r="6" />
            <path d="m14 14 4 4" />
          </svg>
          Search
        </button>
      </div>
    </form>
  );
}
