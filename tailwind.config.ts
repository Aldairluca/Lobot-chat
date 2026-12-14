import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        lobato: { DEFAULT: '#c2410c', escuro: '#9a3412', claro: '#fff7ed' },
      },
    },
  },
  plugins: [],
};

export default config;
