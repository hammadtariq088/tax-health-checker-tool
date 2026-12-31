/** @type {import('next').NextConfig} */
const config = {
  distDir: process.env.TSH_E2E === "1" ? ".next-browser" : ".next",
  devIndicators: false,
  poweredByHeader: false,
  logging: false,
  experimental: {
    cpus: 2,
    serverComponentsHmrCache: false,
    proxyClientMaxBodySize: "11mb",
  },
};
export default config;
