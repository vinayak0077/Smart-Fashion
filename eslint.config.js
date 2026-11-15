// @path: eslint.config.js
// ESLint (flat config). Two project-specific rules matter most:
//  1. The Supabase SDK may be imported ONLY inside src/adapters/backend/ and src/adapters/storage/
//     (PART 0.4 / decision D02). Anywhere else it is an error.
//  2. Nothing may assign raw strings to innerHTML (PART 3.7). Use h() or setSafeHTML() from src/core/dom.js.
import js from '@eslint/js';
import globals from 'globals';

const SUPABASE_IMPORT = '@supabase|supabase-js';

export const supabaseImportRule = [
  'error',
  {
    patterns: [
      {
        regex: SUPABASE_IMPORT,
        message:
          'The Supabase SDK may only be imported inside src/adapters/backend/ or src/adapters/storage/. Call a service instead.',
      },
    ],
  },
];

const restrictedSyntax = [
  'error',
  {
    selector: `ImportExpression[source.value=/${SUPABASE_IMPORT}/]`,
    message:
      'The Supabase SDK may only be imported inside src/adapters/backend/ or src/adapters/storage/.',
  },
  {
    selector: 'AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/]',
    message:
      'Never assign to innerHTML/outerHTML. Build elements with h() or use setSafeHTML() (src/core/dom.js).',
  },
  {
    selector: "CallExpression[callee.property.name='insertAdjacentHTML']",
    message: 'Do not use insertAdjacentHTML. Build elements with h() or use setSafeHTML().',
  },
  {
    selector: "CallExpression[callee.object.name='document'][callee.property.name='write']",
    message: 'Do not use document.write.',
  },
];

export default [
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'public/**',
      'supabase/functions/**',
      'file_placer_bucket/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    rules: {
      'no-restricted-imports': supabaseImportRule,
      'no-restricted-syntax': restrictedSyntax,
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always'],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
    },
  },
  {
    // Tooling and tests run in Node.
    files: [
      'scripts/**',
      'tests/**',
      'vite.config.js',
      'routes.config.js',
      'eslint.config.js',
      'playwright.config.js',
    ],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { 'no-console': 'off' },
  },
  {
    // The ONLY places allowed to import the Supabase SDK.
    files: ['src/adapters/backend/**', 'src/adapters/storage/**'],
    rules: { 'no-restricted-imports': 'off' },
  },
];
// END OF FILE
