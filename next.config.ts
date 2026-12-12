import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  async headers() {
    const headers = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    ];
    // Vinext's current matcher does not include the zero-segment homepage in
    // this wildcard. Keep an explicit root rule and verify actual responses.
    return [
      { source: '/', headers },
      { source: '/:path*', headers },
      // Only the isolated workstation may request audio recording, with
      // explicit browser permission. Marketing/contact remain denied.
      { source: '/workstation/:path*', headers: [
        ...headers.filter(header => header.key !== 'Permissions-Policy'),
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
      ] },
      { source: '/workspace', headers: [
        ...headers.filter(header => header.key !== 'Permissions-Policy'),
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
      ] },
    ];
  },
};

export default nextConfig;
