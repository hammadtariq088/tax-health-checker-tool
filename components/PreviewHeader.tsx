"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardCheck, FileChartColumn } from "lucide-react";
const links = [
  { href: "/", label: "Checker", Icon: ClipboardCheck },
  { href: "/results", label: "Reports", Icon: FileChartColumn },
];
export function PreviewHeader() {
  const path = usePathname();
  if (path.startsWith("/admin")) return null;
  return (
    <header className="siteHead">
      <a href="#content" className="skip">
        Skip to content
      </a>
      <div className="container headInner">
        <Link className="logo" href="/" aria-label="Tax Support Hub home">
          <img width="145" height="60" src="/logo.png" alt="Tax Support Hub" />
        </Link>
        <nav aria-label="Tax Support Hub">
          {links.map(({ href, label, Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={path === href ? "page" : undefined}
            >
              <Icon size={17} aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
