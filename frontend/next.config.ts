import type { NextConfig } from "next";

// The demo is a set of static files served by GitHub Pages under the repository name
const demoConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: "/robust-nids",
  env: { NEXT_PUBLIC_BASE_PATH: "/robust-nids" },
  images: { unoptimized: true },
};

const nextConfig: NextConfig =
  process.env.NEXT_PUBLIC_DEMO_MODE === "true" ? demoConfig : {};

export default nextConfig;
