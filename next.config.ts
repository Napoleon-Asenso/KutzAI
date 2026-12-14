import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["nodemailer", "pg", "@prisma/adapter-pg"],
  async redirects() {
    return [
      { source: "/signup", destination: "/login?mode=signup", permanent: false },
      { source: "/onboarding", destination: "/", permanent: false },
      { source: "/editor", destination: "/dashboard?view=editor", permanent: false },
      {
        source: "/scheduled-posts",
        destination: "/dashboard?view=scheduled-posts",
        permanent: false,
      },
      {
        source: "/analytics",
        destination: "/dashboard?view=analytics",
        permanent: false,
      },
      { source: "/assets", destination: "/dashboard?view=assets", permanent: false },
      {
        source: "/settings",
        destination: "/dashboard?view=settings",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
