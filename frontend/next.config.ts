import path from 'path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Suppress the multi-lockfile workspace root warning by anchoring
  // the output file tracing root to this frontend directory.
  outputFileTracingRoot: path.join(__dirname),
};

export default nextConfig;
