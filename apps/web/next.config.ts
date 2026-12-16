import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@festatoon/shared', '@festatoon/ai-provider'],
};

export default nextConfig;
