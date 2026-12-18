import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base relativa: el build funciona en cualquier subcarpeta (GitHub Pages, portafolio…)
export default defineConfig({ base: './', plugins: [react()], worker: { format: 'es' } })
