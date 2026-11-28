import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['extension/**', '.output/**', '.wxt/**', 'node_modules/**', 'Skills/**', 'signal_codex/**', 'test-results/**', 'playwright-report/**', 'mobile/dist/**', 'mobile/android/**', 'releases/**'] },
  ...tseslint.configs.recommended,
  { plugins: { 'react-hooks': reactHooks }, rules: { ...reactHooks.configs.recommended.rules } },
);
