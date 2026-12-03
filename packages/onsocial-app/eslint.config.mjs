import nextConfig from 'eslint-config-next/core-web-vitals';

const config = [
  {
    ignores: [
      '.next/**',
      '.next-e2e/**',
      '.next-testnet/**',
      '.next-mainnet/**',
      'out/**',
      'node_modules/**',
    ],
  },
  ...nextConfig.map((entry) =>
    entry.name === 'next/typescript'
      ? {
          ...entry,
          rules: {
            ...entry.rules,
            '@typescript-eslint/no-unused-vars': [
              'warn',
              { argsIgnorePattern: '^_' },
            ],
          },
        }
      : entry
  ),
  {
    rules: {
      'no-unused-vars': 'off',
      'react/no-unescaped-entities': 'off',
      '@next/next/no-img-element': 'off',
      // eslint-config-next 16.5 pulls eslint-plugin-react-hooks 7.1, which
      // errors on these compiler rules. The React Compiler is not enabled.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/immutability': 'warn',
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'next/font/google',
              message:
                'Vendor the woff2 and use next/font/local. Google font fetches fail the production build when fonts.googleapis.com is unreachable.',
            },
          ],
        },
      ],
    },
  },
];

export default config;
