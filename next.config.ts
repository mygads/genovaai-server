import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  devIndicators: false,
  async headers(){return [{source:"/:path*",headers:[{key:"Referrer-Policy",value:"no-referrer"},{key:"X-Content-Type-Options",value:"nosniff"},{key:"X-Frame-Options",value:"DENY"},{key:"Content-Security-Policy",value:"frame-ancestors 'none'; object-src 'none'; base-uri 'self'"},{key:"Permissions-Policy",value:"camera=(), microphone=(), geolocation=()"}]}];},
  outputFileTracingExcludes: {
    "/*": ["./.env*", "./uploads/**/*", "./.genova-v3/**/*", "./test-results/**/*", "./tests/**/*", "./.git/**/*"],
  },
};
export default nextConfig;
