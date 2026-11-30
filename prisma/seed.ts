import { Prisma, PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const email = process.env.SEED_ADMIN_EMAIL || "admin@travelone.app";
  const password = process.env.SEED_ADMIN_PASSWORD?.trim();

  if (!password || password.length < 16) {
    throw new Error("Set SEED_ADMIN_PASSWORD to a unique value of at least 16 characters before seeding.");
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing && existing.role !== "super_admin") {
    throw new Error("The configured seed admin email already belongs to a non-admin account. Choose an unused SEED_ADMIN_EMAIL; public registration is never promoted by seeding.");
  }
  if (!existing) {
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: "System Super Admin",
        role: "super_admin",
        department: "Administration",
      },
    });
    console.log(`Created Super Admin: ${email}`);
  }

  const defaults = [
    {
      key: "organization",
      value: {
        appName: "TravelOne",
        organizationName: "TravelOne Multimodal Mobility",
        reportHeader: "TravelOne — Door-to-Door Itinerary & Expense Statement",
        reportFooter: "One Platform. Every Transport. Door to Door. | Asia/Kolkata (IST)",
      },
    },
    {
      key: "ai_config",
      value: {
        provider: process.env.AI_PROVIDER || "gemini",
        model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
        monthlyTokenLimitPerUser: 250000,
        usdToInrRate: 85,
      },
    },
    {
      key: "enabled_modules",
      value: {
        trips: true,
        expenses: true,
        documents: true,
        reports: true,
        ai: true,
      },
    },
    {
      key: "revenue_config",
      value: {
        convenienceFeeInr: 49,
        defaultCommissionPct: 5,
        gstPct: 5,
      },
    },
  ];

  for (const item of defaults) {
    await prisma.appSetting.upsert({
      where: { key: item.key },
      update: {},
      create: { key: item.key, value: item.value as Prisma.InputJsonValue },
    });
  }

  // Seed a welcome promo code for testing checkout
  await prisma.promoCode.upsert({
    where: { code: "WELCOME10" },
    update: {},
    create: {
      code: "WELCOME10",
      description: "10% off platform multimodal booking (up to ₹500)",
      discountType: "percent",
      discountValue: 10,
      maxDiscountInr: 500,
      minOrderInr: 500,
      usageLimit: 1000,
      isActive: true,
    },
  });

  console.log("TravelOne v18 seed completed.");
}

main()
  .catch((err) => {
    console.error("Seed error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
