/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["x402", "x402-next"],
  experimental: {
    nodeMiddleware: true,
  },
};

module.exports = nextConfig;
