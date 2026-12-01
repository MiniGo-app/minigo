/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return [
      { source: "/health", destination: "/api/health" },
      { source: "/assistant", destination: "/api/assistant" },
      { source: "/relayer/info", destination: "/api/relayer/info" },
      { source: "/relayer/prepare", destination: "/api/relayer/prepare" },
      { source: "/relayer/submit", destination: "/api/relayer/submit" },
      { source: "/relayer/faucet", destination: "/api/relayer/faucet" },
    ];
  },
};

export default nextConfig;
