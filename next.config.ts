import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // 生产镜像使用 .next/standalone（部署要点见 PLAN §8.5）
  output: 'standalone',
  // Mongoose / bcryptjs 只在 Node runtime 使用，不参与打包
  serverExternalPackages: ['mongoose', 'bcryptjs'],
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
};

export default nextConfig;
