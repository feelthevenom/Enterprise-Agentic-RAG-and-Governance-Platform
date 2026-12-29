import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertDialog, Button, Card, Skeleton, Spinner } from "@heroui/react";
import {
  Check,
  Clock,
  Inbox,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  User,
  X,
} from "lucide-react";
import clsx from "clsx";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import type { Approval } from "../types";
import { StatusChip } from "../components/StatusChip";
import { useToast } from "../components/Toast";

interface PendingDecision {
  approval: Approval;
  approve: boolean;
}

const SUMMARY_CARDS = [
  { key: "pending", label: "Pending review", icon: Clock },
  { key: "approved", label: "Approved", icon: Check },
  { key: "rejected", label: "Rejected", icon: X },
] as const;

export function ApprovalsView() {
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [decision, setDecision] = useState<PendingDecision | null>(null);
  const [deciding, setDeciding] = useState(false);
  const { toast } = useToast();

  const loadApprovals = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await api.getApprovals();
      if (!Array.isArray(response.approvals)) {
        throw new Error("Unexpected API response: approvals list missing.");
      }
      setApprovals(response.approvals);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load approvals.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApprovals();
  }, [loadApprovals]);

  const counts = useMemo(() => {
    const result: Record<string, number> = { pending: 0, approved: 0, rejected: 0 };
    for (const approval of approvals) {
      const key = String(approval.status).trim().toLowerCase();
      result[key] = (result[key] ?? 0) + 1;
    }
    return result;
  }, [approvals]);

  const confirmDecision = async () => {
    if (!decision || deciding) return;
    setDeciding(true);
    try {
      const result = await api.decideApproval(decision.approval.id, decision.approve);
      toast(
        result.message ??
          (decision.approve
            ? "Request approved."
            : "Request rejected. No changes were made."),
        decision.approve && !result.executed ? "info" : "success",
      );
      if (result.executed) {
        window.dispatchEvent(new Event("atlas:documents-changed"));
      }
      setDecision(null);
      await loadApprovals();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not save decision.", "error");
    } finally {
      setDeciding(false);
    }
  };

  const closeDialog = () => {
    if (!deciding) setDecision(null);
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-5xl flex-col gap-5 overflow-y-auto pr-1 pb-2">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {SUMMARY_CARDS.map((item) => {
          const Icon = item.icon;
          return (
            <Card key={item.key} className="p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-muted">{item.label}</p>
                  <p className="mt-1 text-2xl font-semibold tracking-tight">
                    {loading ? "—" : (counts[item.key] ?? 0)}
                  </p>
                </div>
                <div
                  className={clsx(
                    "flex size-10 items-center justify-center rounded-2xl ring-1",
                    item.key === "pending" && "bg-warning/12 text-warning ring-warning/25",
                    item.key === "approved" && "bg-success/12 text-success ring-success/25",
                    item.key === "rejected" && "bg-danger/12 text-danger ring-danger/25",
                  )}
                >
                  <Icon className="size-5" />
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <Card className="p-0">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 p-5">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-accent/12 text-accent ring-1 ring-accent/25">
              <ShieldCheck className="size-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold">Human-in-the-loop approvals</h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
                Sensitive requests wait here for an administrator. Approving a delete or remove
                request executes it against the knowledge base; other decisions are recorded only.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onPress={() => void loadApprovals()}
            isDisabled={loading}
            className="rounded-xl"
          >
            <RefreshCw className={clsx("size-4", loading && "animate-spin")} />
            Refresh
          </Button>
        </div>

        <div className="p-4 md:p-5">
          {loading ? (
            <div className="flex flex-col gap-3">
              {Array.from({ length: 3 }).map((_, index) => (
                <Skeleton key={index} className="h-28 w-full rounded-2xl" />
              ))}
            </div>
          ) : loadError ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <div className="flex size-11 items-center justify-center rounded-2xl bg-danger/10 text-danger">
                <X className="size-5" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Unable to load approvals</p>
                <p className="mt-1 max-w-md text-xs text-muted">{loadError}</p>
              </div>
              <Button size="sm" variant="secondary" onPress={() => void loadApprovals()}>
                Try again
              </Button>
            </div>
          ) : approvals.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-surface-secondary text-muted">
                <Inbox className="size-5" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">No approval requests yet</p>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted">
                  Try asking the chatbot to delete or remove a document from the knowledge base.
                  Sensitive requests are paused here for review.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {approvals.map((approval) => {
                const status = String(approval.status).trim().toLowerCase();
                const isPending = status === "pending";
                return (
                  <article
                    key={approval.id}
                    className="rounded-2xl border border-border/60 bg-surface-secondary/30 p-4 transition-colors hover:bg-surface-secondary/45"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <div
                          className={clsx(
                            "flex size-9 shrink-0 items-center justify-center rounded-xl ring-1",
                            isPending
                              ? "bg-warning/12 text-warning ring-warning/25"
                              : "bg-surface-secondary text-muted ring-border/70",
                          )}
                        >
                          <ShieldAlert className="size-4.5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm leading-relaxed font-medium break-words text-foreground">
                            {approval.question}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                            <span className="flex items-center gap-1">
                              <User className="size-3" />
                              {approval.requester}
                            </span>
                            <span className="flex items-center gap-1">
                              <Clock className="size-3" />
                              {formatDate(approval.created_at)}
                            </span>
                          </div>
                        </div>
                      </div>
                      <StatusChip status={approval.status} />
                    </div>

                    {isPending ? (
                      <div className="mt-4 flex flex-wrap gap-2 border-t border-border/50 pt-3.5 pl-12">
                        <Button
                          size="sm"
                          variant="primary"
                          className="rounded-xl"
                          onPress={() => setDecision({ approval, approve: true })}
                        >
                          <Check className="size-3.5" />
                          Approve request
                        </Button>
                        <Button
                          size="sm"
                          variant="danger-soft"
                          className="rounded-xl"
                          onPress={() => setDecision({ approval, approve: false })}
                        >
                          <X className="size-3.5" />
                          Reject request
                        </Button>
                      </div>
                    ) : (
                      <p className="mt-3 border-t border-border/50 pt-3 pl-12 text-[11px] text-muted">
                        Reviewed by {approval.reviewer || "unknown"} ·{" "}
                        {approval.reviewed_at ? formatDate(approval.reviewed_at) : "—"} · Decision
                        recorded
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      <AlertDialog.Backdrop
        isOpen={decision !== null}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
        variant="blur"
      >
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[460px]">
            <AlertDialog.Header>
              <AlertDialog.Icon status={decision?.approve ? "warning" : "danger"} />
              <AlertDialog.Heading>
                {decision?.approve ? "Approve this request?" : "Reject this request?"}
              </AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p className="text-sm text-muted">
                Request from{" "}
                <strong className="font-medium text-foreground">
                  {decision?.approval.requester}
                </strong>
                :
              </p>
              <p className="mt-2 rounded-xl border border-border/70 bg-surface-secondary p-3 text-sm leading-relaxed break-words text-foreground">
                {decision?.approval.question}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                {decision?.approve
                  ? "Approving executes this delete/remove request immediately. Matching documents, their search vectors, and uploaded files will be removed from the knowledge base. This cannot be undone."
                  : "Rejecting records the decision only. No documents or data will be changed."}
              </p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button
                slot="close"
                variant="tertiary"
                isDisabled={deciding}
                onPress={closeDialog}
              >
                Cancel
              </Button>
              <Button
                variant={decision?.approve ? "primary" : "danger"}
                isPending={deciding}
                onPress={() => void confirmDecision()}
              >
                {deciding ? (
                  <Spinner color="current" size="sm" />
                ) : decision?.approve ? (
                  <Check className="size-4" />
                ) : (
                  <X className="size-4" />
                )}
                {decision?.approve ? "Approve decision" : "Reject decision"}
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </div>
  );
}
