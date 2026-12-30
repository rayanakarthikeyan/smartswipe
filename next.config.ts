import type { NextConfig } from "next";
const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/": ["./src/data/*.json"],
    "/api/feed": ["./src/data/*.json"],
    "/evals": ["./evals/results.json"],
  },
};
export default config;
