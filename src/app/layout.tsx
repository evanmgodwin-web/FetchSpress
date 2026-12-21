import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/Toast";
import { HoverLayer } from "@/components/HoverLayer";
import { NavMemory } from "@/components/NavMemory";

export const metadata: Metadata = { title: "FetchSpress", description: "Catalogue, purchase orders and inventory" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Applies a saved "collapsed navigation" choice before the page is drawn, so the bar does not jump (decision 120). */}
        <script dangerouslySetInnerHTML={{ __html: 'try{if(localStorage.getItem("fs:nav")==="collapsed")document.documentElement.dataset.nav="collapsed"}catch(e){}' }} />
        {/* Applies the saved look (Studio is the default, Classic is the earlier one) before the page is drawn (decision 189). */}
        <script dangerouslySetInnerHTML={{ __html: 'try{if(localStorage.getItem("fs:look")==="classic")document.documentElement.dataset.look="classic"}catch(e){}' }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700;800&family=Fraunces:opsz,wght@9..144,500;9..144,600&family=DM+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap" />
      </head>
      <body><ToastProvider>{children}</ToastProvider><HoverLayer /><NavMemory /></body>
    </html>
  );
}
