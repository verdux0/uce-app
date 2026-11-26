import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // Constante de compilación: en la versión real vale false y todo el código de la demo se elimina.
  define: { __DEMO__: JSON.stringify(mode === 'demo') },
  server: {
    port: 5173,
    // En desarrollo, /api va al servidor Express (en producción es el mismo dominio).
    proxy: { '/api': 'http://localhost:3100' },
  },
}));
