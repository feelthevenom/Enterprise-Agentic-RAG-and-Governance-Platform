import { useCallback, useEffect, useState } from "react";
import { Button, Card, Chip, Skeleton } from "@heroui/react";
import {
  Activity,
  BarChart3,
  FileCheck2,
  FileText,
  RefreshCw,
  ShieldAlert,
  ThumbsUp,
  TrendingUp,
  X,
} from "lucide-react";
import clsx from "clsx";
import { api } from "../lib/api";
import type { GuardrailsResponse, MetricsResponse } from "../types";
import { StatusChip } from "../components/StatusChip";

const DOCUMENT_STATUS_ORDER = ["ready", "processing", "pending", "failed", "retired"];

const STATUS_BAR_COLORS: Record<string, string> = {
  ready: "bg-success",
  processing: "bg-accent",
  pending: "bg-warning",
  failed: "bg-danger",
  retired: "bg-muted",
};

const GUARDRAIL_LABELS: Record<string, string> = {
  guardrail_input_blocked: "Input blocked",
  guardrail_output_blocked: "Output blocked",
};

function MetricCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "accent",
}: {
  label: string;
  value: string | number;
  hint: string;
  icon: typeof FileText;
  tone?: "accent" | "success" | "warning" | "danger";
}) {
  return (
    <Card className="p-4 md:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted">{label}</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight md:text-3xl">{value}</p>
          <p className="mt-1 truncate text-[11px] text-muted">{hint}</p>
        </div>
        <div
          className={clsx(
            "flex size-10 shrink-0 items-center justify-center rounded-2xl ring-1",
            tone === "accent" && "bg-accent/12 text-accent ring-accent/25",
            tone === "success" && "bg-success/12 text-success ring-success/25",
            tone === "warning" && "bg-warning/12 text-warning ring-warning/25",
            tone === "danger" && "bg-danger/12 text-danger ring-danger/25",
          )}
        >
          <Icon className="size-5" />
        </div>
      </div>
    </Card>
  );
}

export function MetricsView() {
  const [metrics, setMetrics] = useState<MetricsResponse | null>(null);
  const [guardrails, setGuardrails] = useState<GuardrailsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [metricsResponse, guardrailsResponse] = await Promise.all([
        api.getMetrics(),
        api.getGuardrails(),
      ]);
      setMetrics(metricsResponse);
      setGuardrails(guardrailsResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load metrics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const handleDocumentsChanged = () => void loadData();
    window.addEventListener("atlas:documents-changed", handleDocumentsChanged);
    return () => window.removeEventListener("atlas:documents-changed", handleDocumentsChanged);
  }, [loadData]);

  const documentCounts: Record<string, number> = {};
  let totalDocuments = 0;
  for (const row of metrics?.documents ?? []) {
    const key = String(row.status);
    documentCounts[key] = (documentCounts[key] ?? 0) + Number(row.total ?? 0);
    totalDocuments += Number(row.total ?? 0);
  }
  const statuses = [
    ...DOCUMENT_STATUS_ORDER.filter((status) => documentCounts[status]),
    ...Object.keys(documentCounts).filter((status) => !DOCUMENT_STATUS_ORDER.includes(status)),
  ];
  const readyCount = documentCounts.ready ?? 0;

  const feedback = { helpful: 0, neutral: 0, notHelpful: 0 };
  for (const row of metrics?.feedback ?? []) {
    const total = Number(row.total ?? 0);
    if (row.rating > 0) feedback.helpful += total;
    else if (row.rating < 0) feedback.notHelpful += total;
    else feedback.neutral += total;
  }
  const totalFeedback = feedback.helpful + feedback.neutral + feedback.notHelpful;
  const positiveRate = totalFeedback
    ? Math.round((feedback.helpful / totalFeedback) * 100)
    : 0;

  const guardrailCounts: Record<string, number> = {};
  let totalGuardrailEvents = 0;
  for (const row of guardrails?.events ?? []) {
    const total = Number(row.total ?? 0);
    guardrailCounts[row.action] = (guardrailCounts[row.action] ?? 0) + total;
    totalGuardrailEvents += total;
  }
  const guardrailActions = Object.keys(guardrailCounts);

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-5 overflow-y-auto pr-1 pb-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted">
          Live snapshot of this workspace&apos;s knowledge pipeline and governance activity.
        </p>
        <Button
          size="sm"
          variant="secondary"
          onPress={() => void loadData()}
          isDisabled={loading}
          className="shrink-0 rounded-xl"
        >
          <RefreshCw className={clsx("size-4", loading && "animate-spin")} />
          Refresh
        </Button>
      </div>

      {loading ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-32 rounded-2xl" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Skeleton className="h-72 rounded-2xl" />
            <Skeleton className="h-72 rounded-2xl" />
          </div>
        </>
      ) : error ? (
        <Card className="items-center gap-3 p-10 text-center">
          <div className="flex size-11 items-center justify-center rounded-2xl bg-danger/10 text-danger">
            <X className="size-5" />
          </div>
          <div>
            <p className="text-sm font-medium text-foreground">Unable to load metrics</p>
            <p className="mt-1 max-w-md text-xs text-muted">{error}</p>
          </div>
          <Button size="sm" variant="secondary" onPress={() => void loadData()}>
            Try again
          </Button>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Total documents"
              value={totalDocuments}
              hint="In this workspace"
              icon={FileText}
            />
            <MetricCard
              label="Ready for questions"
              value={readyCount}
              hint={
                totalDocuments
                  ? `${Math.round((readyCount / totalDocuments) * 100)}% of indexed documents`
                  : "Upload a document to begin"
              }
              icon={FileCheck2}
              tone="success"
            />
            <MetricCard
              label="Positive feedback"
              value={`${positiveRate}%`}
              hint={
                totalFeedback
                  ? `${feedback.helpful} helpful of ${totalFeedback} responses`
                  : "No feedback submitted yet"
              }
              icon={ThumbsUp}
              tone="accent"
            />
            <MetricCard
              label="Guardrail blocks"
              value={totalGuardrailEvents}
              hint="Blocked inputs and outputs"
              icon={ShieldAlert}
              tone={totalGuardrailEvents ? "warning" : "accent"}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="gap-0 overflow-hidden p-0">
              <div className="flex items-center gap-3 border-b border-border/60 p-5">
                <div className="flex size-9 items-center justify-center rounded-xl bg-accent/12 text-accent ring-1 ring-accent/25">
                  <BarChart3 className="size-4.5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold">Document pipeline</h2>
                  <p className="mt-0.5 text-xs text-muted">Indexing status distribution</p>
                </div>
              </div>
              <div className="flex flex-col gap-4 p-5">
                {statuses.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted">
                    No documents have been uploaded yet.
                  </p>
                ) : (
                  statuses.map((status) => {
                    const count = documentCounts[status] ?? 0;
                    const percent = totalDocuments
                      ? Math.round((count / totalDocuments) * 100)
                      : 0;
                    return (
                      <div key={status}>
                        <div className="mb-1.5 flex items-center justify-between gap-3">
                          <StatusChip status={status} />
                          <span className="text-xs text-muted">
                            <span className="font-semibold text-foreground">{count}</span> ·{" "}
                            {percent}%
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-surface-secondary">
                          <div
                            className={clsx(
                              "h-full rounded-full transition-all duration-500",
                              STATUS_BAR_COLORS[status] ?? "bg-accent",
                            )}
                            style={{ width: `${Math.max(percent, count ? 4 : 0)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </Card>

            <Card className="gap-0 overflow-hidden p-0">
              <div className="flex items-center gap-3 border-b border-border/60 p-5">
                <div className="flex size-9 items-center justify-center rounded-xl bg-success/12 text-success ring-1 ring-success/25">
                  <TrendingUp className="size-4.5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold">Answer feedback</h2>
                  <p className="mt-0.5 text-xs text-muted">
                    {totalFeedback} total {totalFeedback === 1 ? "rating" : "ratings"}
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-4 p-5">
                {[
                  {
                    label: "Helpful",
                    value: feedback.helpful,
                    bar: "bg-success",
                    dot: "bg-success",
                  },
                  {
                    label: "Neutral",
                    value: feedback.neutral,
                    bar: "bg-muted",
                    dot: "bg-muted",
                  },
                  {
                    label: "Not helpful",
                    value: feedback.notHelpful,
                    bar: "bg-danger",
                    dot: "bg-danger",
                  },
                ].map((item) => {
                  const percent = totalFeedback
                    ? Math.round((item.value / totalFeedback) * 100)
                    : 0;
                  return (
                    <div key={item.label}>
                      <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                        <span className="flex items-center gap-2 text-muted">
                          <span className={clsx("size-2 rounded-full", item.dot)} />
                          {item.label}
                        </span>
                        <span className="text-muted">
                          <span className="font-semibold text-foreground">{item.value}</span> ·{" "}
                          {percent}%
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-surface-secondary">
                        <div
                          className={clsx("h-full rounded-full transition-all duration-500", item.bar)}
                          style={{ width: `${Math.max(percent, item.value ? 4 : 0)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                {totalFeedback === 0 && (
                  <p className="mt-1 rounded-xl border border-border/50 bg-surface-secondary/40 p-3 text-xs leading-relaxed text-muted">
                    Use the thumbs up or down buttons under a chat answer to start collecting
                    quality signals.
                  </p>
                )}
              </div>
            </Card>
          </div>

          <Card className="gap-0 overflow-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 p-5">
              <div className="flex items-center gap-3">
                <div className="flex size-9 items-center justify-center rounded-xl bg-warning/12 text-warning ring-1 ring-warning/25">
                  <Activity className="size-4.5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold">Guardrail events</h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Deterministic demo guards for prompt injection and sensitive outputs
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Chip size="sm" variant="soft" color="success">
                  Mode · {guardrails?.mode ?? "deterministic_demo"}
                </Chip>
                <Chip size="sm" variant="soft" color="default">
                  Managed guardrails ·{" "}
                  {guardrails?.managed_bedrock_guardrails ? "On" : "Off"}
                </Chip>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
              {guardrailActions.length === 0 ? (
                <div className="rounded-2xl border border-border/50 bg-surface-secondary/30 p-4 text-xs text-muted sm:col-span-2">
                  No blocked input or output events recorded for this workspace.
                </div>
              ) : (
                guardrailActions.map((action) => (
                  <div
                    key={action}
                    className="rounded-2xl border border-border/50 bg-surface-secondary/30 p-4"
                  >
                    <p className="text-xs text-muted">
                      {GUARDRAIL_LABELS[action] ?? action}
                    </p>
                    <p className="mt-1 text-2xl font-semibold tracking-tight">
                      {guardrailCounts[action]}
                    </p>
                    <p className="mt-1 text-[11px] text-muted">Blocked requests</p>
                  </div>
                ))
              )}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
