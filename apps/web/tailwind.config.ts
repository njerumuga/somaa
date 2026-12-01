import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        somaa: {
          primary: '#065F46',
          secondary: '#0F172A',
          accent: '#D97706',
          surface: '#F8FAFC',
        },
      },
    },
  },
  plugins: [],
};

export default config;
