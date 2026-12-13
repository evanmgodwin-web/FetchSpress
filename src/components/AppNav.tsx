"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

const ICONS: Record<string, ReactNode> = {
  home: <><path d="M4 11l8-7 8 7" /><path d="M6 10v10h12V10" /><path d="M10 20v-5h4v5" /></>,
  orders: <><path d="M8 4h8l1 2h2v14H5V6h2z" /><path d="M9 11h6M9 15h4" /></>,
  catalogue: <><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></>,
  inventory: <><path d="M3.5 8l8.5-4 8.5 4v9l-8.5 4-8.5-4z" /><path d="M3.5 8l8.5 4 8.5-4M12 12v9" /></>,
  suppliers: <><path d="M4 9l1.5-5h13L20 9" /><path d="M5 9v11h14V9" /><path d="M9 20v-6h6v6" /></>,
  finances: <><path d="M4 19V5" /><path d="M4 19h16" /><path d="M8 15l4-4 3 3 5-6" /></>,
  workspace: <><circle cx="9" cy="8" r="3" /><path d="M3.5 19c.5-3.2 2.8-5 5.5-5s5 1.8 5.5 5" /><circle cx="17" cy="9" r="2.4" /><path d="M16 14c2.6 0 4.2 1.6 4.6 4.5" /></>,
  collapse: <path d="M14 6l-6 6 6 6" />,
  more: <><circle cx="5" cy="12" r="1.7" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.7" fill="currentColor" stroke="none" /></>,
};
const Icon = ({ name }: { name: string }) => <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>;

// Order matters: on a phone only the first group shows in the tab bar; the rest live behind More.
const ITEMS: { key: string; href: string; label: string; main: boolean }[] = [
  { key: "home", href: "/home", label: "Home", main: true },
  { key: "orders", href: "/orders", label: "Orders", main: true },
  { key: "catalogue", href: "/catalogue", label: "Catalogue", main: false },
  { key: "inventory", href: "/inventory", label: "Inventory", main: false },
  { key: "suppliers", href: "/suppliers", label: "Suppliers", main: false },
  { key: "finances", href: "/finances", label: "Finances", main: true },
  { key: "workspace", href: "/workspace", label: "Workspace", main: false },
];

export function AppNav() {
  const path = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false); // desktop only: icons without labels
  const moreRef = useRef<HTMLButtonElement>(null);
  const active = ITEMS.find((i) => path === i.href || path.startsWith(i.href + "/"))?.key ?? "";
  const moreActive = ITEMS.some((i) => !i.main && i.key === active);
  const showFab = path === "/home" || path === "/orders";

  useEffect(() => { setCollapsed(document.documentElement.dataset.nav === "collapsed"); }, []);
  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    if (next) document.documentElement.dataset.nav = "collapsed"; else delete document.documentElement.dataset.nav;
    try { if (next) localStorage.setItem("fs:nav", "collapsed"); else localStorage.removeItem("fs:nav"); } catch { /* the choice just is not remembered */ }
  }
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); moreRef.current?.focus(); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <nav className="tabs" aria-label="Primary">
        {ITEMS.map((i) => (
          <Link key={i.key} href={i.href} className={i.main ? undefined : "sec"} aria-current={active === i.key ? "page" : undefined} data-tip={collapsed ? i.label : undefined}>
            <Icon name={i.key} /><span>{i.label}</span>
          </Link>
        ))}
        <button ref={moreRef} type="button" className="morebtn" aria-haspopup="dialog" aria-expanded={open} aria-label="More menu" aria-current={moreActive ? "page" : undefined} onClick={() => setOpen(true)}>
          <Icon name="more" /><span>More</span>
        </button>
        <button type="button" className="navtoggle" aria-pressed={collapsed} aria-label={collapsed ? "Expand navigation" : "Collapse navigation"} data-tip={collapsed ? "Expand navigation" : undefined} onClick={toggleCollapsed}>
          <Icon name="collapse" /><span>Collapse</span>
        </button>
      </nav>
      {showFab && <Link href="/orders/new" className="fab btn primary">+ New order</Link>}
      {open && (
        <>
          <div className="scrim sheetscrim" onClick={() => setOpen(false)} />
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheetTitle">
            <div className="sheethandle" aria-hidden="true" />
            <div className="sheethead"><h3 id="sheetTitle">Menu</h3><button type="button" className="drawerx" aria-label="Close menu" autoFocus onClick={() => { setOpen(false); moreRef.current?.focus(); }}>✕</button></div>
            <nav aria-label="All sections">
              <ul className="sheetlist">
                {ITEMS.map((i) => (
                  <li key={i.key}>
                    <Link href={i.href} onClick={() => setOpen(false)} aria-current={active === i.key ? "page" : undefined} className="sheetlink">
                      <span className="si"><Icon name={i.key} /></span><span>{i.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </>
      )}
    </>
  );
}
