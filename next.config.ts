import type { NextConfig } from "next";

const pages = process.env.NEXT_PUBLIC_CALENDAR_PAGES === '1'

const nextConfig: NextConfig = pages ? {
  output: 'export',
  trailingSlash: true,
  basePath: process.env.NEXT_PUBLIC_CALENDAR_BASE_PATH || '',
  // Pages has no server to run the route.ts handler.
  pageExtensions: ['tsx'],
} : {
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
