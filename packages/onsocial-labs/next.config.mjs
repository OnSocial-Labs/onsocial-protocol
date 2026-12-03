import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  // Package root stays this app. Next 16.5 will not follow pnpm's
  // node_modules symlinks into the repo store unless that store is a root.
  experimental: {
    turbopackAdditionalRoots: {
      'pnpm-store': { path: path.join(__dirname, '../../node_modules/.pnpm') },
    },
  },
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;
