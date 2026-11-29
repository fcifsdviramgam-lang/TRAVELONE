import type { Metadata } from "next";
import "./globals.css";
import { UiFeedbackProvider } from "@/components/UiFeedback";

export const metadata: Metadata = {
  title: "TravelOne — One Platform. Every Transport. Door to Door.",
  description:
    "AI-powered multimodal door-to-door transportation platform connecting flights, trains, buses, metros, autos, cabs, and bike taxis.",
  manifest: "/manifest.json",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen">
        <UiFeedbackProvider>{children}</UiFeedbackProvider>
      </body>
    </html>
  );
}
