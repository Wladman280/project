import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // GitHub Pages: сайт по адресу /project/. Копия на своём сервере собирается с SITE_BASE=/
  base: process.env.SITE_BASE || '/project/',
  plugins: [react()],
});
