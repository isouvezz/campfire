import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';
import prettierConfig from 'eslint-config-prettier';

/** @type {import('eslint').Linter.Config[]} */
export default [
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
    },
    rules: {
      ...tseslint.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      // 환경 변수는 src/lib/env.ts를 경유한다 (CLAUDE.md 컨벤션).
      // 직접 process.env[...] 참조 시 회귀 차단.
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.object.name='process'][object.property.name='env']",
          message: '직접 process.env[...] 참조 금지. apps/web/src/lib/env.ts를 경유하세요.',
        },
        {
          selector: "MemberExpression[object.name='process'][property.name='env']",
          message: '직접 process.env 참조 금지. apps/web/src/lib/env.ts를 경유하세요.',
        },
      ],
    },
  },
  // env.ts와 테스트 헬퍼는 process.env 접근 허용
  {
    files: ['**/lib/env.ts', '**/__tests__/**'],
    rules: {
      'no-restricted-syntax': 'off',
    },
  },
  prettierConfig,
];
