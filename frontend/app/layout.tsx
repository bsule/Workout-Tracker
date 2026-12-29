import type { Metadata } from "next"
import { Inter, Archivo_Black, JetBrains_Mono } from "next/font/google"
import "./globals.css"
import { Navbar, NavbarFallback } from "@/components/layout/Navbar"
import { PrefetchShells } from "@/components/layout/PrefetchShells"
import { FullPageLoader } from "@/components/ui/Spinner"
import { AuthProvider } from "@/components/auth/AuthProvider"
import { ConfirmDialogProvider } from "@/components/ui/ConfirmDialog"
import { CategoryStylesProvider } from "@/components/categories/CategoryStylesProvider"
import { SettingsProvider } from "@/components/settings/SettingsProvider"
import { StoreOwner } from "@/components/store/StoreOwner"
import { StoreProvider } from "@/components/store/StoreProvider"
import { CloudConflictPrompt } from "@/components/sync/CloudConflictPrompt"
import { ThemeProvider, themeBootstrapScript } from "@/components/settings/ThemeProvider"
import { resumeRetryScript } from "@/lib/resumeRetry"
import Script from "next/script"
import { Suspense } from "react"

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
})

const archivoBlack = Archivo_Black({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["400"],
})

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
})

export const metadata: Metadata = {
  title: "LIFT: Workout Tracker",
  description: "Track every rep. Own every PR.",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    // themeBootstrapScript swaps "dark" for "light" on this element before
    // React hydrates, so its class can differ from the server's on purpose.
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${archivoBlack.variable} ${jetbrainsMono.variable} dark antialiased h-full`}>
      <head>
        {/* next/script, not a bare <script>: React 19 warns about script tags
            rendered by components. beforeInteractive puts it in the initial
            HTML, so the stored theme applies before the first paint. */}
        <Script
          id="theme-bootstrap"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: themeBootstrapScript }}
        />
        <Script
          id="resume-retry"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: resumeRetryScript }}
        />
      </head>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <ThemeProvider>
          <AuthProvider>
            <StoreOwner>
              <StoreProvider>
                <SettingsProvider>
                  <CategoryStylesProvider>
                    <ConfirmDialogProvider>
                      <Suspense fallback={<NavbarFallback />}>
                        <Navbar />
                      </Suspense>
                      <main className="flex-1">
                        <Suspense fallback={<FullPageLoader />}>{children}</Suspense>
                      </main>
                      <PrefetchShells />
                      {/* Asks once when a push was refused as out of date. */}
                      <CloudConflictPrompt />
                    </ConfirmDialogProvider>
                  </CategoryStylesProvider>
                </SettingsProvider>
              </StoreProvider>
            </StoreOwner>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
