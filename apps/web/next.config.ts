import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@somaa/shared'],
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co',
      },
    ],
  },
};

export default nextConfig;
