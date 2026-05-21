import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  test: {
    passWithNoTests: true,
    fileParallelism: false,
    testTimeout: 30000,
    exclude: ['node_modules', '**/e2e/**'],
    coverage: {
      provider: 'v8',
      include: [
        'src/app/monitoring/_lib.ts',
        'src/app/users/_lib.ts',
        // brackets in [userId] are glob char-classes — escape via [[]/[]] so v8 picks up the file.
        'src/app/users/[[]userId[]]/_lib.ts',
        'src/app/audit/_lib.ts',
        'src/app/recordings/_lib.ts',
        'src/app/client-log/_lib.ts',
        'src/app/broadcast/_lib.ts',
        'src/app/classes/_lib.ts',
        // brackets in [classId] are glob char-classes — escape via [[]/[]] so v8 picks up the file.
        'src/app/classes/[[]classId[]]/_lib.ts',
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
