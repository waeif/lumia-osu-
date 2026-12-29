import js from '@eslint/js';
import globals from 'globals';

export default [
  // Denetlenmeyecek klasörler
  {
    ignores: ['node_modules/', 'data/', 'coverage/'],
  },

  // ESLint'in önerdiği temel kurallar (olası hatalar)
  js.configs.recommended,

  // pm2 ayar dosyası CommonJS'tir
  {
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
  },

  // Proje dosyaları: Node ortamı, ES Modules
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: globals.node,
    },
    rules: {
      eqeqeq: ['error', 'always'], // == yerine === (gizli tür dönüşümü hatalarını önler)
      'no-var': 'error', // var yerine let/const
      'prefer-const': 'error', // değişmeyen değişken const olur
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }], // kullanılmayan değişken hata; _ ile başlayan parametre serbest
    },
  },
];
