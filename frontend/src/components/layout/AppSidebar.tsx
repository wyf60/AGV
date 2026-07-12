"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Zap,
  Sparkles,
  FolderOpen,
  Boxes,
  Settings2,
  LogOut,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

const NAV_ITEMS = [
  { href: "/team", icon: FolderOpen, label: "团队空间" },
  { href: "/assets", icon: Boxes, label: "资产库" },
  { href: "/creative", icon: Sparkles, label: "个人空间" },
  { href: "/settings", icon: Settings2, label: "设置" },
];

const DARK_PAGES = ["/team", "/assets", "/creative", "/settings", "/project"];

export function AppSidebar() {
  const pathname = usePathname();
  const { user, isAuthenticated, authMode, logout } = useAuth();
  const displayName = user?.nickname || user?.email || "个人用户";
  const initials = displayName.slice(0, 1).toUpperCase();

  const isDark = DARK_PAGES.some((p) => pathname.startsWith(p));
  const isCinematicHome = pathname === "/";
  const useGlassDark = isDark || isCinematicHome;

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/" || pathname.startsWith("/project");
    return pathname.startsWith(href);
  };

  if (useGlassDark) {
    return (
      <>
        <aside className="fixed left-6 top-1/2 z-40 flex -translate-y-1/2 flex-col items-center">
          <div className="flex flex-col items-center gap-2 rounded-full border border-white/[0.11] bg-white/[0.075] px-2 py-3 shadow-[0_24px_72px_rgba(0,0,0,0.34),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-2xl backdrop-saturate-150">
            <Link href="/" className="group relative flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.13] bg-white/[0.075] text-white/62 transition-all duration-200 hover:-translate-y-0.5 hover:border-cyan-100/28 hover:bg-cyan-100/[0.075] hover:text-cyan-50">
              <Zap className="h-[18px] w-[18px]" />
              <span className="pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-lg border border-white/10 bg-[#080b10]/92 px-2.5 py-1.5 text-xs font-medium text-white/72 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:opacity-100">
                AGV
              </span>
            </Link>

            <div className="my-1 h-px w-7 bg-white/10" />

            {NAV_ITEMS.map((item) => {
              const active = isActive(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-label={item.label}
                  className={`group relative flex h-10 w-10 items-center justify-center rounded-full transition-all duration-200 hover:-translate-y-0.5 ${
                    active
                      ? "border border-cyan-100/24 bg-cyan-100/[0.105] text-cyan-50 shadow-[0_0_22px_rgba(103,232,249,0.13),inset_0_1px_0_rgba(255,255,255,0.16)]"
                      : "border border-transparent text-white/44 hover:border-white/[0.1] hover:bg-white/[0.065] hover:text-white/78"
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  <span className="pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-lg border border-white/10 bg-[#080b10]/92 px-2.5 py-1.5 text-xs font-medium text-white/72 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-150 group-hover:opacity-100">
                    {item.label}
                  </span>
                </Link>
              );
            })}

            {isAuthenticated && user && (
              <>
                <div className="my-1 h-px w-7 bg-white/10" />
                <div className="group relative flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.13] bg-white/[0.075] text-xs font-bold text-cyan-50/82 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]">
                  {initials}
                  <div className="pointer-events-none absolute left-full top-1/2 ml-2 flex -translate-y-1/2 items-center gap-2 rounded-full border border-white/10 bg-[#080b10]/92 py-1 pl-3 pr-1 opacity-0 shadow-lg backdrop-blur-xl transition-all duration-150 group-hover:pointer-events-auto group-hover:opacity-100">
                    <span className="whitespace-nowrap text-xs font-medium text-white/72">
                      {displayName}
                      {user.isAdmin ? " · 管理员" : ""}
                    </span>
                    {authMode === "local" && (
                      <button
                        onClick={logout}
                        aria-label="退出登录"
                        title="退出登录"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-red-300/18 bg-red-500/[0.06] text-red-200/72 transition-colors hover:border-red-300/30 hover:bg-red-500/14 hover:text-red-100"
                      >
                        <LogOut className="h-[15px] w-[15px]" />
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </aside>
      </>
    );
  }

  return (
    <aside
      className={`fixed left-0 top-0 bottom-0 z-40 flex w-12 flex-col border-r transition-colors duration-300 ease-out ${
        useGlassDark
          ? "border-white/[0.06] bg-black/35 backdrop-blur-2xl backdrop-saturate-150"
          : "border-gray-200/40 bg-white/40 backdrop-blur-2xl backdrop-saturate-150"
      }`}
    >
      {/* Logo */}
      <Link href="/" className="group relative flex items-center justify-center px-2 py-4">
        <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl shadow-md ${
          useGlassDark
            ? "border border-white/15 bg-white/10 shadow-cyan-500/10"
            : "bg-gradient-to-br from-indigo-500 to-purple-600 shadow-indigo-200/50"
        }`}>
          <Zap className="h-4 w-4 text-white" />
        </div>
        <span
          className={`pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium opacity-0 shadow-lg ring-1 transition-opacity duration-150 group-hover:opacity-100 ${
            useGlassDark
              ? "bg-slate-900 text-slate-200 ring-white/10"
              : "bg-white text-gray-700 ring-gray-200"
          }`}
        >
            AGV
        </span>
      </Link>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 px-1.5 py-2">
        {NAV_ITEMS.map((item) => {
          const active = isActive(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              className={`group relative flex items-center justify-center rounded-xl p-2.5 transition-all duration-200 ease-out hover:-translate-y-0.5 ${
                useGlassDark
                  ? active
                    ? "bg-white/12 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_0_22px_rgba(103,232,249,0.14)]"
                    : "text-white/40 hover:bg-white/[0.07] hover:text-white/75"
                  : active
                    ? "bg-indigo-50 text-indigo-700 shadow-sm shadow-indigo-100"
                    : "text-gray-400 hover:bg-gray-50 hover:text-gray-700"
              }`}
            >
              <Icon
                className={`h-[18px] w-[18px] shrink-0 ${
                  active ? (useGlassDark ? "text-cyan-100" : "text-indigo-600") : ""
                }`}
              />
              <span
                className={`pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium opacity-0 shadow-lg ring-1 transition-opacity duration-150 group-hover:opacity-100 ${
                    useGlassDark
                      ? "bg-slate-900 text-slate-200 ring-white/10"
                    : "bg-white text-gray-700 ring-gray-200"
                }`}
              >
                {item.label}
              </span>
            </Link>
          );
        })}
      </nav>

      {isAuthenticated && user && (
        <div className="space-y-2 pb-4">
          <div
            className={`group relative mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${
              useGlassDark
                ? "border border-white/10 bg-white/10 text-cyan-100"
                : "bg-gradient-to-br from-indigo-100 to-purple-100 text-indigo-600"
            }`}
          >
            {user.nickname?.[0] || "U"}
            <div
              className={`pointer-events-none absolute left-full top-1/2 ml-2 flex -translate-y-1/2 items-center gap-2 rounded-full py-1 pl-3 pr-1 opacity-0 shadow-lg ring-1 transition-all duration-150 group-hover:pointer-events-auto group-hover:opacity-100 ${
                useGlassDark
                  ? "bg-slate-900 text-slate-200 ring-white/10"
                  : "bg-white text-gray-700 ring-gray-200"
              }`}
            >
              <span className="whitespace-nowrap text-xs font-medium">
                {displayName}
                {user.isAdmin ? " · 管理员" : ""}
              </span>
              {authMode === "local" && (
                <button
                  onClick={logout}
                  aria-label="退出登录"
                  title="退出登录"
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors ${
                    useGlassDark
                      ? "text-red-300 hover:bg-red-500/10"
                      : "text-red-500 hover:bg-red-50"
                  }`}
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
