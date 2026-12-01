import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDirectory = fileURLToPath(new URL('.', import.meta.url));

const config = {
  plugins: {
    tailwindcss: {
      config: resolve(rootDirectory, 'apps/web/tailwind.config.ts'),
    },
  },
};

export default config;
