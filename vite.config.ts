import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Важно для GitHub Pages: сайт по адресу /project/
  base: '/project/',
  plugins: [react()],
});
