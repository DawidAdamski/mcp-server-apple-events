// Biome formats and lints. ESLint adds only what the Biome setup leaves out:
// limits that keep code reviewable, and rules that need type information.

import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    ignores: [
      'dist/',
      'vendor/',
      'coverage/',
      'evals/results/',
      // tsconfig.json excludes these, so ESLint has no types for them.
      'src/**/__mocks__/',
    ],
  },
  {
    files: ['**/*.{ts,mjs}'],
    languageOptions: { parser: tseslint.parser },
    rules: {
      'max-depth': ['warn', 3],
      'max-lines-per-function': [
        'warn',
        { max: 60, skipBlankLines: true, skipComments: true },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    plugins: { '@typescript-eslint': tseslint.plugin },
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
  {
    // One describe block holds a whole suite.
    files: ['**/*.test.{ts,mjs}'],
    rules: { 'max-lines-per-function': 'off' },
  },
);
