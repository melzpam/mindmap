import { defineConfig } from 'vite'

export default defineConfig(({ command }) => ({
  // Pages serves the site from the subfolder /mindmap/, so the built page
  // references the assets relative to itself — that way it works at any address,
  // including one opened from disk. The dev server keeps the root, and is not involved.
  base: command === 'build' ? './' : '/',
  server: { port: 5190 },
  build: { target: 'es2022' },
}))
