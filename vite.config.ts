import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  // 개발 중에는 vite(5173)에서 /ws 를 게임 서버(8787)로 넘김
  server: { proxy: { '/ws': { target: 'ws://localhost:8787', ws: true } } },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'server/**/*.test.ts'] },
} as any);
