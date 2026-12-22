import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ['sharp', 'mammoth', 'sanitize-html'],
};

export default nextConfig;
