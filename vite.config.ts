import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { handleNode } from './server/aiProxy.mjs';

function inkwellAiProxy(env: Record<string, string>): Plugin {
  return {
    name: 'inkwell-ai-proxy',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url || '').split('?')[0];
        if (pathname === '/api/ai') {
          void handleNode(req, res, env);
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...process.env, ...loadEnv(mode, process.cwd(), '') } as Record<string, string>;
  return {
    base: process.env.VITE_BASE || '/',
    plugins: [react(), inkwellAiProxy(env)],
    server: { port: 5173, host: true },
    preview: { port: 4173, host: true },
    build: { target: 'es2022', chunkSizeWarningLimit: 1600 },
    test: {
      environment: 'jsdom',
      include: ['tests/**/*.test.ts'],
      setupFiles: ['./tests/setup.ts'],
    },
  };
});
