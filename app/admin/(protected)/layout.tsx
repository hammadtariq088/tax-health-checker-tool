import { requireAdmin } from "../../../lib/server";
import Sidebar from "./Sidebar";
import s from "./admin.module.css";

// Never cache a redirect or an organisation-specific admin response at build time.
export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireAdmin();
  return (
    <div className={s.shell}>
      <a className="skip" href="#admin-content">
        Skip to content
      </a>
      <Sidebar />
      <div id="admin-content" className={s.content}>
        {children}
      </div>
    </div>
  );
}
