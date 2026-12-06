/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { thirdPartyNotices } from './scripts/third-party-notices.ts';

// The site is served from https://<user>.github.io/PharmDB/ on GitHub Pages.
// BASE_PATH can override this (e.g. "/" for a custom domain or local preview).
const base = process.env.BASE_PATH ?? '/PharmDB/';

export default defineConfig({
  base,
  plugins: [react(), tailwindcss(), thirdPartyNotices()],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  test: {
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
});
