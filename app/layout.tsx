import type { Metadata } from "next";
import { PreviewHeader } from "../components/PreviewHeader";
import "./global.css";

export const metadata: Metadata = {
  title: "Tax Return Health Checker | Tax Support Hub",
  description: "Evidence-based individual return review.",
  robots: { index: false, follow: false },
};
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <PreviewHeader />
        <main id="content" className="container">
          {children}
        </main>
        <footer className="container foot">
          <span>
            Copyright © {new Date().getFullYear()} Tax Support Hub. All rights
            reserved.
          </span>
        </footer>
      </body>
    </html>
  );
}
