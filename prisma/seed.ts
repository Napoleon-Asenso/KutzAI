import { PlanTier, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const GB = BigInt(1024 * 1024 * 1024);

async function main() {
  const plans = [
    {
      tier: PlanTier.FREE,
      name: "Free",
      priceCents: 0,
      currency: "USD",
      monthlyCredits: 60,
      maxSeats: 1,
      maxClipExports: 3,
      maxActiveProjects: 3,
      maxSourceMinutesPerProject: 60,
      maxUploadBytes: BigInt(2) * GB,
      maxStorageBytes: null,
      maxResolution: "720p",
      watermark: true,
      retentionDays: 7,
      maxConcurrentJobs: 1,
      queuePriority: 0,
      flutterwavePlanId: null,
      isActive: true,
    },
    {
      tier: PlanTier.CREATOR,
      name: "Creator",
      priceCents: 300,
      currency: "USD",
      monthlyCredits: 210,
      maxSeats: 1,
      maxClipExports: 20,
      maxActiveProjects: 20,
      maxSourceMinutesPerProject: 180,
      maxUploadBytes: BigInt(5) * GB,
      maxStorageBytes: null,
      maxResolution: "1080p",
      watermark: false,
      retentionDays: 30,
      maxConcurrentJobs: 2,
      queuePriority: 10,
      flutterwavePlanId: process.env.FLUTTERWAVE_PLAN_CREATOR || null,
      isActive: true,
    },
    {
      tier: PlanTier.PRO,
      name: "Pro",
      priceCents: 600,
      currency: "USD",
      monthlyCredits: 450,
      maxSeats: 1,
      maxClipExports: 50,
      maxActiveProjects: 100,
      maxSourceMinutesPerProject: 240,
      maxUploadBytes: BigInt(5) * GB,
      maxStorageBytes: null,
      maxResolution: "1080p",
      watermark: false,
      retentionDays: 90,
      maxConcurrentJobs: 4,
      queuePriority: 20,
      flutterwavePlanId: process.env.FLUTTERWAVE_PLAN_PRO || null,
      isActive: true,
    },
    {
      tier: PlanTier.AGENCY,
      name: "Agency",
      priceCents: 1000,
      currency: "USD",
      monthlyCredits: 900,
      maxSeats: 3,
      maxClipExports: 100,
      maxActiveProjects: null,
      maxSourceMinutesPerProject: 480,
      maxUploadBytes: BigInt(10) * GB,
      maxStorageBytes: null,
      maxResolution: "1080p",
      watermark: false,
      retentionDays: 365,
      maxConcurrentJobs: 6,
      queuePriority: 30,
      flutterwavePlanId: process.env.FLUTTERWAVE_PLAN_AGENCY || null,
      isActive: true,
    },
  ];

  for (const plan of plans) {
    await prisma.plan.upsert({
      where: { tier: plan.tier },
      update: plan,
      create: plan,
    });
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (err) => {
    console.error("Failed to seed plans:", err);
    await prisma.$disconnect();
    process.exit(1);
  });
