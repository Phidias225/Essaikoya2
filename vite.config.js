import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En développement, /api et /uploads sont relayés vers le backend : le navigateur ne voit
// qu'un seul site (pas de CORS, cookies de session simples).
const backend = 'http://localhost:4000';
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': backend, '/uploads': backend } },
});
