import { headers } from "next/headers";
import { safeAccountReturnPath } from "@/lib/privacy-return-path";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getAppSettings } from "@/lib/settings";
import AppShell from "@/components/AppShell";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) {
    const next = safeAccountReturnPath((await headers()).get("x-travelone-account-path"));
    redirect(next === "/dashboard" ? "/login" : `/login?${new URLSearchParams({ next })}`);
  }
  const settings = await getAppSettings();
  return (
    <AppShell user={user} settings={settings}>
      {children}
    </AppShell>
  );
}
