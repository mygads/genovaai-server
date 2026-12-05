import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  devIndicators: false,
  ...(process.env.GENOVA_LOCAL_UI_FIXTURE==='1'&&process.env.NODE_ENV!=='production'?{distDir:'.next-admin-fixture',typescript:{tsconfigPath:'tsconfig.admin-fixture.json'}}:{}),
  async headers(){return [{source:"/:path*",headers:[{key:"Referrer-Policy",value:"no-referrer"},{key:"X-Content-Type-Options",value:"nosniff"},{key:"X-Frame-Options",value:"DENY"},{key:"Content-Security-Policy",value:"frame-ancestors 'none'; object-src 'none'; base-uri 'self'"},{key:"Permissions-Policy",value:"camera=(), microphone=(), geolocation=()"}]}];},
  outputFileTracingExcludes: {
    "/*": ["./.env*", "./uploads/**/*", "./.genova-v3/**/*", "./test-results/**/*", "./tests/**/*", "./.git/**/*"],
  },
};
export default nextConfig;
