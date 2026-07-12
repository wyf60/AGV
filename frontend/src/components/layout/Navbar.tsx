"use client";

import Link from "next/link";
import { Bell, LogOut, Settings2, Sparkles, User, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";

export function Navbar() {
  const { user, isAuthenticated, authMode, logout } = useAuth();
  const displayName = user?.nickname || user?.email || "个人用户";

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border/40 bg-white/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between px-6">
        <Link href="/" className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600">
            <Zap className="h-4 w-4 text-white" />
          </div>
          <span className="bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-lg font-bold text-transparent">
            AGV
          </span>
        </Link>

        <nav className="flex items-center gap-1">
          <Link
            href="/creative"
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-gray-600 transition-colors hover:bg-indigo-50 hover:text-indigo-600"
          >
            <Sparkles className="h-4 w-4" />
            创意空间
          </Link>
          <Link
            href="/settings"
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-gray-600 transition-colors hover:bg-indigo-50 hover:text-indigo-600"
          >
            <Settings2 className="h-4 w-4" />
            模型配置
          </Link>
        </nav>

        <div className="flex items-center gap-3">
          {isAuthenticated && user && (
            <>
              <div className="flex items-center gap-2 border-l border-gray-200 pl-3">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-100">
                  <User className="h-3.5 w-3.5 text-indigo-600" />
                </div>
                <span className="text-sm font-medium text-gray-700">
                  {displayName}
                  {user.isAdmin && (
                    <span className="ml-1.5 rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                      管理员
                    </span>
                  )}
                </span>
              </div>
            </>
          )}
          <Button variant="ghost" size="icon" className="relative">
            <Bell className="h-5 w-5 text-muted-foreground" />
          </Button>
          {isAuthenticated && authMode === "local" && (
            <Button
              variant="ghost"
              size="icon"
              onClick={logout}
              title="退出登录"
              className="text-gray-400 hover:text-red-500"
            >
              <LogOut className="h-4.5 w-4.5" />
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
