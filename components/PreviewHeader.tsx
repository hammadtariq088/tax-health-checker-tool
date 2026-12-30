"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, ClipboardCheck, FileChartColumn, FlaskConical } from "lucide-react";
const links = [
  { href: "/", label: "Checker", Icon: ClipboardCheck },
  { href: "/results", label: "Sample report", Icon: FileChartColumn },
  { href: "/knowledge-base", label: "Knowledge base", Icon: BookOpen },
];
export function PreviewHeader() {
  const path = usePathname();
  return <header className="siteHead">
    <a href="#content" className="skip">Skip to content</a>
    <div className="container headInner">
      <Link className="logo" href="/" aria-label="Tax Support Hub home"><img width="145" height="60" src="/logo.png" alt="Tax Support Hub"/></Link>
      <nav aria-label="Preview screens">{links.map(({href,label,Icon}) =>
        <Link key={href} href={href} aria-current={path===href?"page":undefined}>
          <Icon size={17} aria-hidden/>{label}
        </Link>)}</nav>
      <span className="preview"><FlaskConical size={15} aria-hidden/> UI preview</span>
    </div>
  </header>
}
