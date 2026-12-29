import { useEffect, useState, type ReactNode } from "react";
import { Button, Chip } from "@heroui/react";
import {
  BarChart3,
  BrainCircuit,
  Cloud,
  FileText,
  Menu,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import clsx from "clsx";
import { checkReady } from "../lib/api";

export type ViewKey = "chat" | "documents" | "approvals" | "metrics";

const NAV_ITEMS: Array<{
  key: ViewKey;
  label: string;
  eyebrow: string;
  title: string;
  description: string;
  icon: typeof MessageSquareText;
}> = [
  {
    key: "chat",
    label: "Knowledge chat",
    eyebrow: "Workspace / Knowledge",
    title: "Ask your organization's knowledge",
    description: "Grounded answers with verifiable source passages.",
    icon: MessageSquareText,
  },
  {
    key: "documents",
    label: "Documents",
    eyebrow: "Workspace / Library",
    title: "Document management",
    description: "Upload and index approved knowledge sources.",
    icon: FileText,
  },
  {
    key: "approvals",
    label: "Approvals",
    eyebrow: "Governance / Human-in-the-loop",
    title: "Approval requests",
    description: "Review sensitive requests before any action is taken.",
    icon: ShieldCheck,
  },
  {
    key: "metrics",
    label: "Metrics",
    eyebrow: "Operations / Insights",
    title: "Operational overview",
    description: "Monitor knowledge readiness, feedback, and guardrails.",
    icon: BarChart3,
  },
];

function Brand() {
  return (
    <div className="flex items-center gap-3 px-2">
      <div className="relative flex size-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-accent to-cyan-300 text-accent-foreground shadow-lg shadow-accent/25">
        <BrainCircuit className="size-5" strokeWidth={2.2} />
        <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-surface bg-success" />
      </div>
      <div>
        <p className="text-sm leading-none font-black tracking-[0.24em] text-foreground">
          ATLAS
        </p>
        <p className="mt-1 text-[10px] leading-none font-medium tracking-[0.18em] text-muted uppercase">
          Enterprise AI
        </p>
      </div>
    </div>
  );
}

function SidebarContent({
  view,
  onSelect,
}: {
  view: ViewKey;
  onSelect: (view: ViewKey) => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <Brand />

      <p className="mt-9 mb-3 px-3 text-[10px] font-semibold tracking-[0.22em] text-muted uppercase">
        Workspace
      </p>

      <nav className="flex flex-col gap-1.5" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.key;
          return (
            <Button
              key={item.key}
              fullWidth
              variant="ghost"
              onPress={() => onSelect(item.key)}
              aria-current={active ? "page" : undefined}
              className={clsx(
                "h-11 justify-start gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors",
                active
                  ? "bg-accent/12 text-accent hover:bg-accent/16"
                  : "text-muted hover:bg-surface-secondary hover:text-foreground",
              )}
            >
              <Icon className="size-4.5 shrink-0" />
              <span className="flex-1 text-left">{item.label}</span>
              {active && <span className="size-1.5 rounded-full bg-accent" />}
            </Button>
          );
        })}
      </nav>

      <div className="mt-auto rounded-2xl border border-border/70 bg-surface/60 p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
          <ShieldCheck className="size-4 text-accent" />
          Single-workspace demo
        </div>
        <p className="mt-2 text-xs leading-relaxed text-muted">
          No login or tokens required. Every answer is limited to documents your workspace can
          access.
        </p>
        <div className="mt-3 flex items-center gap-2 border-t border-border/60 pt-3 text-[11px] text-muted">
          <Sparkles className="size-3.5 text-accent" />
          Powered by NVIDIA NIM + Gemini
        </div>
      </div>
    </div>
  );
}

export function AppShell({
  view,
  onViewChange,
  children,
}: {
  view: ViewKey;
  onViewChange: (view: ViewKey) => void;
  children: ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [ready, setReady] = useState<boolean | null>(null);
  const activeItem = NAV_ITEMS.find((item) => item.key === view) ?? NAV_ITEMS[0];

  useEffect(() => {
    let cancelled = false;
    void checkReady().then((ok) => {
      if (!cancelled) setReady(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectView = (next: ViewKey) => {
    onViewChange(next);
    setMobileOpen(false);
  };

  return (
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      <aside className="hidden w-72 shrink-0 border-r border-border/60 bg-surface/45 p-5 backdrop-blur-xl lg:flex lg:flex-col">
        <SidebarContent view={view} onSelect={selectView} />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative flex h-full w-[min(88vw,300px)] flex-col border-r border-border/70 bg-surface p-5 shadow-2xl">
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
              className="absolute top-4 right-4 rounded-xl p-2 text-muted transition hover:bg-surface-secondary hover:text-foreground"
            >
              <X className="size-5" />
            </button>
            <SidebarContent view={view} onSelect={selectView} />
          </aside>
        </div>
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border/50 bg-background/70 px-4 py-4 backdrop-blur-xl md:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              isIconOnly
              variant="tertiary"
              aria-label="Open navigation"
              className="shrink-0 lg:hidden"
              onPress={() => setMobileOpen(true)}
            >
              <Menu className="size-5" />
            </Button>
            <div className="min-w-0">
              <p className="truncate text-[10px] font-semibold tracking-[0.2em] text-accent uppercase">
                {activeItem.eyebrow}
              </p>
              <h1 className="mt-1 truncate text-lg font-semibold tracking-tight md:text-2xl">
                {activeItem.title}
              </h1>
              <p className="mt-1 hidden text-sm text-muted md:block">
                {activeItem.description}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Chip
              color={ready === false ? "danger" : ready ? "success" : "default"}
              variant="soft"
              size="sm"
              className="hidden sm:inline-flex"
            >
              <span
                className={clsx(
                  "size-1.5 rounded-full bg-current",
                  ready && "animate-pulse",
                )}
              />
              <Chip.Label>
                {ready === null ? "Checking API" : ready ? "API ready" : "API offline"}
              </Chip.Label>
            </Chip>
            <div className="hidden items-center gap-2 rounded-full border border-border/70 bg-surface/60 px-3 py-1.5 text-xs text-muted xl:flex">
              <Cloud className="size-3.5 text-accent" />
              Azure Blob · Pinecone
            </div>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-hidden p-3 sm:p-4 md:p-6 xl:p-8">
          {children}
        </div>
      </main>
    </div>
  );
}
