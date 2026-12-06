import type { NextConfig } from 'next';
const config: NextConfig = {
  async rewrites() { return [{ source: '/api/:path*', destination: 'http://127.0.0.1:8870/api/:path*' }]; },
};
export default config;
