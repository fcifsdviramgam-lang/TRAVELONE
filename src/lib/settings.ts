import { prisma } from "@/lib/prisma";

export interface AppSettingsBundle {
  organization: {
    appName: string;
    organizationName: string;
    reportHeader: string;
    reportFooter: string;
  };
  ai_config: {
    provider: "gemini" | "openai";
    model: string;
    monthlyTokenLimitPerUser: number;
    usdToInrRate: number;
  };
  enabled_modules: {
    trips: boolean;
    expenses: boolean;
    documents: boolean;
    reports: boolean;
    ai: boolean;
  };
}

export const DEFAULT_SETTINGS: AppSettingsBundle = {
  organization: {
    appName: "Travel One",
    organizationName: "Travel One Operations",
    reportHeader: "Travel One — Official Travel & Expense Statement",
    reportFooter: "Generated securely via Travel One | Asia/Kolkata (IST)",
  },
  ai_config: {
    provider: process.env.AI_PROVIDER === "openai" ? "openai" : "gemini",
    model:
      process.env.AI_PROVIDER === "openai"
        ? process.env.OPENAI_MODEL || "gpt-4o-mini"
        : process.env.GEMINI_MODEL || "gemini-2.5-flash",
    monthlyTokenLimitPerUser: 250000,
    usdToInrRate: 85,
  },
  enabled_modules: {
    trips: true,
    expenses: true,
    documents: true,
    reports: true,
    ai: true,
  },
};

export async function getAppSettings(): Promise<AppSettingsBundle> {
  try {
    const rows = await prisma.appSetting.findMany({
      where: { key: { in: ["organization", "ai_config", "enabled_modules"] } },
    });
    const map = new Map(rows.map((r) => [r.key, r.value as Record<string, unknown>]));

    return {
      organization: {
        ...DEFAULT_SETTINGS.organization,
        ...(map.get("organization") as Partial<AppSettingsBundle["organization"]> | undefined),
      },
      ai_config: {
        ...DEFAULT_SETTINGS.ai_config,
        ...(map.get("ai_config") as Partial<AppSettingsBundle["ai_config"]> | undefined),
      },
      enabled_modules: {
        ...DEFAULT_SETTINGS.enabled_modules,
        ...(map.get("enabled_modules") as Partial<AppSettingsBundle["enabled_modules"]> | undefined),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}
