import type { NextConfig } from "next";

// FastAPI data backend (GIBS tiles, weather, flood polygons). Proxying keeps
// tile requests same-origin for CesiumJS.
const backend = process.env.BACKEND_URL ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};

export default nextConfig;
