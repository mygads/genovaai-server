import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  devIndicators: false,
  outputFileTracingExcludes: {
    "/*": ["./.env*", "./uploads/**/*", "./.genova-v3/**/*", "./test-results/**/*", "./tests/**/*", "./.git/**/*"],
  },
};
export default nextConfig;
