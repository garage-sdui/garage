import type { NextConfig } from 'next';

const config: NextConfig = {
  // Live updates at 127.0.0.1 are blocked in development unless this says they are fine.
  allowedDevOrigins: ['127.0.0.1'],
  poweredByHeader: false,
};
export default config;
