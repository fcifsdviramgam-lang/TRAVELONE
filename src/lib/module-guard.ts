import { NextResponse } from "next/server";
import { getAppSettings, type AppSettingsBundle } from "@/lib/settings";

export type ToggleableModule = keyof AppSettingsBundle["enabled_modules"];

export async function assertModuleEnabled(
  mod: ToggleableModule
): Promise<NextResponse | null> {
  const settings = await getAppSettings();
  if (!settings.enabled_modules[mod]) {
    return NextResponse.json(
      { error: `The "${mod}" module is currently disabled by your administrator.` },
      { status: 403 }
    );
  }
  return null;
}
