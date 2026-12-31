import { Suspense } from "react";
import { ScopeTraceApp } from "@/components/ScopeTraceApp";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--surface)] p-6 space-y-4">
          <div className="skeleton h-12 w-full max-w-7xl mx-auto" />
          <div className="skeleton h-80 w-full max-w-7xl mx-auto" />
        </div>
      }
    >
      <ScopeTraceApp />
    </Suspense>
  );
}
