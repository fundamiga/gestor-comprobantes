import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pdf-parse", "sharp"],
  outputFileTracingIncludes: {
    "/api/asistente": ["./node_modules/pdf-parse/**/*"],
  },
};
export default nextConfig;
