"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, LayoutDashboard, LogOut, MessageCircle } from "lucide-react";
import { send } from "../../../lib/client";
import s from "./admin.module.css";

const items = [
  { path: "/admin/dashboard", label: "Dashboard", Icon: LayoutDashboard },
  { path: "/admin/knowledge-base", label: "Knowledge Base", Icon: BookOpen },
  { path: "/admin/leads", label: "WhatsApp Leads", Icon: MessageCircle },
];

export default function Sidebar() {
  const path = usePathname();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function logout() {
    setPending(true);
    setError(false);
    try {
      await send("session", { logout: true });
      window.location.replace("/admin/login");
    } catch {
      setError(true);
      setPending(false);
    }
  }

  return (
    <aside className={s.sidebar}>
      <Link
        className="logo"
        aria-label="Tax Support Hub admin"
        href="/admin/dashboard"
      >
        <img src="/logo.png" width="145" height="60" alt="Tax Support Hub" />
      </Link>
      <nav aria-label="Administration">
        {items.map(({ path: href, label, Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={path === href ? "page" : undefined}
          >
            <Icon size={18} aria-hidden />
            {label}
          </Link>
        ))}
      </nav>
      <button type="button" disabled={pending} onClick={logout}>
        <LogOut size={18} aria-hidden />
        {pending ? "Signing out…" : "Logout"}
      </button>
      {error && <p role="alert">Couldn’t sign out. Try again.</p>}
    </aside>
  );
}
