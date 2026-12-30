import type { Metadata } from "next";
import { PreviewHeader } from "../components/PreviewHeader";
import "./global.css";
export const metadata: Metadata = {
  title: "Tax Return Health Checker | Tax Support Hub",
  description: "Interactive interface preview using fictional return data.",
  robots: { index: false, follow: false }
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>
    <PreviewHeader />
    <main id="content" className="container">{children}</main>
    <footer className="container foot"><span>Tax Support Hub</span><span>UI preview only. All results use fictional data.</span></footer>
  </body></html>
}
