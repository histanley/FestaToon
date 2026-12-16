import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@festatoon/shared', '@festatoon/ai-provider'],
  output: process.env.NEXT_OUTPUT_STANDALONE === 'true' ? 'standalone' : undefined,
};

export default nextConfig;
