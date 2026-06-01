import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  esbuild: {
    jsx: 'automatic',
  },
  test: {
    setupFiles: ['./src/test-setup.ts'],
    passWithNoTests: true,
    fileParallelism: false,
    testTimeout: 30000,
    coverage: {
      provider: 'v8',
      include: [
        'src/app/login/_lib.ts',
        'src/features/chat/components/_lib.ts',
        'src/features/chat/hooks/_lib.ts',
        'src/app/api/v1/dm/_lib.ts',
        'src/features/video/components/_lib.ts',
        'src/features/video/hooks/_lib.ts',
        'src/features/voice/hooks/_lib.ts',
        'src/features/voice/components/_lib.ts',
      ],
      reporter: ['json-summary'],
      reportsDirectory: '.coverage',
    },
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
});
