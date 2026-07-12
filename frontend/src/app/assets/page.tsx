"use client";

import { AppSidebar } from "@/components/layout/AppSidebar";
import { AssetLibrary } from "@/components/assets/AssetLibrary";

export default function AssetsPage() {
  return (
    <main className="agv-cinematic-page min-h-screen">
      <AppSidebar />
      <div className="agv-workbench-main">
        <AssetLibrary />
      </div>
    </main>
  );
}
