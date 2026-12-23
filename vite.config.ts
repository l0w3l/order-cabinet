import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// `base: './'` делает сборку переносимой: она работает и в корне домена,
// и в подпапке GitHub Pages (https://<user>.github.io/<repo>/).
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 5173 },
  preview: { port: 4173, strictPort: true },
})
