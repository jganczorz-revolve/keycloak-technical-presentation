import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "OAuth2 Demo — SSR",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
