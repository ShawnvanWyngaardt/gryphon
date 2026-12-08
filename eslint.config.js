import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import pluginVue from 'eslint-plugin-vue';

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', 'coverage/**'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  // The playground's Vue files (review of PR 58). The plugin's own parser
  // reads the template; TypeScript in <script lang="ts"> goes to typescript-eslint.
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    // Prettier owns layout, so the plugin's layout rules are off. Done here
    // from the rules' own type, instead of adding eslint-config-prettier.
    rules: {
      ...Object.fromEntries(
        Object.entries(pluginVue.rules)
          .filter(([, rule]) => rule.meta?.type === 'layout')
          .map(([name]) => [`vue/${name}`, 'off']),
      ),
      // vue-tsc checks names in the playground build, as tsc does for .ts
      // files, where typescript-eslint turns this rule off too.
      'no-undef': 'off',
    },
  },
  {
    // ADR 0002: the engine must run in the browser, so src/core may
    // not use Node modules or Node globals.
    files: ['packages/gryphon-designmd/src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(node:|fs$|path$|os$|child_process$|url$|process$|buffer$)',
              message:
                'src/core must run in the browser. Read files in the CLI or Action and pass text in.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'process', message: 'src/core must run in the browser.' },
        { name: 'Buffer', message: 'src/core must run in the browser.' },
        { name: 'require', message: 'src/core is ESM and must run in the browser.' },
      ],
    },
  },
);
