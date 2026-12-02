import { defineConfig } from 'vite'

export default defineConfig(({ command }) => ({
  // Pages отдаёт сайт из подпапки /mindmap/, поэтому собранная страница
  // ссылается на ассеты относительно себя — так она работает по любому адресу,
  // включая открытую с диска. Dev-сервер держит корень и к этому не причастен.
  base: command === 'build' ? './' : '/',
  server: { port: 5190 },
  build: { target: 'es2022' },
}))
