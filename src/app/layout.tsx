import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { UiFeedbackProvider } from "@/components/UiFeedback";

const jakarta = localFont({
  src: "./PlusJakartaSans.ttf",
  weight: "200 800",
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "TravelOne — One Platform. Every Transport. Door to Door.",
    template: "%s | TravelOne",
  },
  description:
    "Plan door-to-door journeys across India. Compare transport options, review estimated legs and transfer buffers, and check provider availability where supported.",
  manifest: "/manifest.json",
  openGraph: {
    title: "TravelOne — One Platform. Every Transport. Door to Door.",
    description:
      "Search and compare door-to-door travel options across India. Prices and schedules are estimates unless clearly marked as partner-listed.",
    type: "website",
    siteName: "TravelOne",
  },
  twitter: {
    card: "summary_large_image",
    title: "TravelOne — One Platform. Every Transport. Door to Door.",
    description:
      "Door-to-door journey planner for India with route estimates and provider handoffs.",
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var d=document.documentElement;var t=localStorage.getItem("t1_theme");if(t==="dark"||(!t&&window.matchMedia("(prefers-color-scheme: dark)").matches)){d.classList.add("dark");}var p=localStorage.getItem("t1_cos_palette");if(p&&["azure","emerald","coral","violet"].indexOf(p)!==-1){d.setAttribute("data-cos-palette",p);}}catch(e){}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={jakarta.variable} data-cos-palette="azure" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen font-sans relative">
        <div className="cos-aurora-bg no-print" aria-hidden="true" />
        <UiFeedbackProvider>{children}</UiFeedbackProvider>
      </body>
    </html>
  );
}
