import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // The menu data lives in ../data/data.json, shared with the Blender side of the repo.
  server: { fs: { allow: ['..'] } },
})
