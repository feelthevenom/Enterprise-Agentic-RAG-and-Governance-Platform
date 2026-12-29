import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { Button, Card, Chip, Skeleton, Spinner } from "@heroui/react";
import {
  Check,
  CloudUpload,
  FileText,
  FolderOpen,
  RefreshCw,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import clsx from "clsx";
import { api, uploadFileToBlob } from "../lib/api";
import { fileExtension, formatBytes, formatDate } from "../lib/format";
import type { DocumentItem } from "../types";
import { StatusChip } from "../components/StatusChip";
import { useToast } from "../components/Toast";

const ALLOWED_EXTENSIONS = [".pdf", ".docx", ".txt", ".md"];
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

type UploadStage = "idle" | "requesting" | "uploading" | "indexing" | "done" | "error";

const UPLOAD_STEPS: Array<{ key: Exclude<UploadStage, "idle" | "error">; label: string }> = [
  { key: "requesting", label: "Create secure upload link" },
  { key: "uploading", label: "Upload to Azure Blob Storage" },
  { key: "indexing", label: "Chunk, embed, and index in Pinecone" },
];

function stageIndex(stage: UploadStage): number {
  if (stage === "done") return UPLOAD_STEPS.length;
  return UPLOAD_STEPS.findIndex((step) => step.key === stage);
}

export function DocumentsView() {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [stage, setStage] = useState<UploadStage>("idle");
  const [stageError, setStageError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await api.getDocuments();
      setDocuments(response.documents ?? []);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load documents.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDocuments();
    const handleDocumentsChanged = () => void loadDocuments();
    window.addEventListener("atlas:documents-changed", handleDocumentsChanged);
    return () => window.removeEventListener("atlas:documents-changed", handleDocumentsChanged);
  }, [loadDocuments]);

  const chooseFile = (candidate: File | undefined) => {
    if (!candidate) return;
    const extension = `.${fileExtension(candidate.name)}`;
    if (!ALLOWED_EXTENSIONS.includes(extension)) {
      toast("Unsupported file type. Upload a PDF, DOCX, TXT, or Markdown file.", "error");
      return;
    }
    if (candidate.size > MAX_UPLOAD_BYTES) {
      toast("Maximum file size is 10 MB.", "error");
      return;
    }
    setFile(candidate);
    setStage("idle");
    setStageError(null);
  };

  const clearSelection = () => {
    setFile(null);
    setStage("idle");
    setStageError(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleUpload = async () => {
    if (!file) return;
    const uploading =
      stage === "requesting" || stage === "uploading" || stage === "indexing";
    if (uploading) return;

    setStageError(null);
    try {
      setStage("requesting");
      const ticket = await api.createUpload(file.name);

      setStage("uploading");
      await uploadFileToBlob(ticket, file);

      setStage("indexing");
      toast("Uploaded to Azure Blob. Indexing document now…", "info");
      await api.completeUpload(ticket.document_id);

      setStage("done");
      toast("Document indexed and ready for questions.", "success");
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      await loadDocuments();
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Upload failed.";
      setStage("error");
      setStageError(detail);
      toast(detail, "error");
    }
  };

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(true);
  };

  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    chooseFile(event.dataTransfer.files?.[0]);
  };

  const isBusy = stage === "requesting" || stage === "uploading" || stage === "indexing";
  const activeStep = stageIndex(stage);

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-5 overflow-y-auto pr-1 pb-2">
      <Card className="gap-0 overflow-hidden p-0">
        <div className="border-b border-border/60 bg-gradient-to-r from-accent/8 via-transparent to-transparent p-5 md:p-6">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-accent/15 text-accent ring-1 ring-accent/25">
              <UploadCloud className="size-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold">Add knowledge to the workspace</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                Upload an approved PDF, DOCX, TXT, or Markdown file. It is uploaded directly to
                Azure Blob Storage, then chunked, embedded, and indexed in Pinecone.
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-4 p-5 md:grid-cols-[1fr_auto] md:items-center md:p-6">
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.docx,.txt,.md"
            className="hidden"
            onChange={(event) => chooseFile(event.target.files?.[0])}
          />

          <div
            role="button"
            tabIndex={0}
            aria-label="Choose a document to upload"
            onClick={(event) => {
              if ((event.target as HTMLElement).closest("button")) return;
              if (!isBusy) inputRef.current?.click();
            }}
            onKeyDown={(event) => {
              if ((event.key === "Enter" || event.key === " ") && !isBusy) {
                event.preventDefault();
                inputRef.current?.click();
              }
            }}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
            className={clsx(
              "flex min-h-[132px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors",
              dragActive
                ? "border-accent bg-accent/10"
                : "border-border/80 bg-surface-secondary/30 hover:border-accent/50 hover:bg-surface-secondary/50",
              isBusy && "pointer-events-none opacity-60",
            )}
          >
            {file ? (
              <div className="flex w-full max-w-md items-center gap-3 rounded-xl border border-border/60 bg-surface p-3 text-left">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
                  <FileText className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{file.name}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatBytes(file.size)} · .{fileExtension(file.name)}
                  </p>
                </div>
                {!isBusy && (
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    aria-label="Remove selected file"
                    onPress={clearSelection}
                    className="shrink-0 text-muted"
                  >
                    <X className="size-4" />
                  </Button>
                )}
              </div>
            ) : (
              <>
                <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-accent/10 text-accent">
                  <CloudUpload className="size-5" />
                </div>
                <p className="text-sm font-medium text-foreground">
                  Drop a document here or{" "}
                  <span className="text-accent underline decoration-accent/40 underline-offset-4">
                    browse
                  </span>
                </p>
                <p className="mt-1.5 text-xs text-muted">
                  PDF, DOCX, TXT, or MD · Maximum 10 MB
                </p>
              </>
            )}
          </div>

          <div className="flex flex-col gap-2 md:w-44">
            <Button
              variant="primary"
              fullWidth
              isDisabled={!file || isBusy}
              isPending={isBusy}
              onPress={() => void handleUpload()}
              className="rounded-xl"
            >
              {isBusy ? <Spinner color="current" size="sm" /> : <UploadCloud className="size-4" />}
              {isBusy ? "Uploading…" : "Upload document"}
            </Button>
            {file && !isBusy && (
              <Button
                variant="tertiary"
                fullWidth
                onPress={clearSelection}
                className="rounded-xl"
              >
                Clear
              </Button>
            )}
            <p className="text-center text-[11px] leading-relaxed text-muted">
              Use non-sensitive demo documents only.
            </p>
          </div>
        </div>

        {stage !== "idle" && (
          <div className="border-t border-border/60 bg-surface-secondary/25 px-5 py-4 md:px-6">
            <div className="flex flex-col gap-2.5">
              {UPLOAD_STEPS.map((step, index) => {
                const done = stage === "done" || (stage !== "error" && index < activeStep);
                const current = stage !== "error" && stage !== "done" && index === activeStep;
                const failed = stage === "error" && index === Math.max(activeStep, 0);
                return (
                  <div key={step.key} className="flex items-center gap-2.5 text-xs">
                    <span
                      className={clsx(
                        "flex size-5 shrink-0 items-center justify-center rounded-full border",
                        done && "border-success/40 bg-success/15 text-success",
                        current && "border-accent/50 bg-accent/15 text-accent",
                        failed && "border-danger/50 bg-danger/15 text-danger",
                        !done && !current && !failed && "border-border text-muted",
                      )}
                    >
                      {done ? (
                        <Check className="size-3" />
                      ) : current ? (
                        <Spinner size="sm" color="current" aria-label="In progress" />
                      ) : failed ? (
                        <X className="size-3" />
                      ) : (
                        <span className="text-[10px]">{index + 1}</span>
                      )}
                    </span>
                    <span
                      className={clsx(
                        done && "text-foreground",
                        current && "font-medium text-accent",
                        failed && "font-medium text-danger",
                        !done && !current && !failed && "text-muted",
                      )}
                    >
                      {step.label}
                    </span>
                  </div>
                );
              })}
              {stage === "done" && (
                <p className="mt-1 rounded-xl border border-success/25 bg-success/10 p-3 text-xs text-success">
                  Document indexed successfully. You can now ask questions about it in Knowledge
                  chat.
                </p>
              )}
              {stage === "error" && stageError && (
                <p className="mt-1 rounded-xl border border-danger/25 bg-danger/10 p-3 text-xs text-danger">
                  {stageError}
                </p>
              )}
            </div>
          </div>
        )}
      </Card>

      <Card className="gap-0 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 p-5">
          <div>
            <h2 className="text-base font-semibold">Knowledge library</h2>
            <p className="mt-1 text-sm text-muted">
              {loading
                ? "Loading documents…"
                : `${documents.length} ${documents.length === 1 ? "document" : "documents"} available in this workspace`}
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onPress={() => void loadDocuments()}
            isDisabled={loading}
            className="rounded-xl"
          >
            <RefreshCw className={clsx("size-4", loading && "animate-spin")} />
            Refresh
          </Button>
        </div>

        {loading ? (
          <div className="flex flex-col gap-3 p-5">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-16 w-full rounded-2xl" />
            ))}
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center gap-3 px-5 py-12 text-center">
            <div className="flex size-11 items-center justify-center rounded-2xl bg-danger/10 text-danger">
              <X className="size-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">Unable to load documents</p>
              <p className="mt-1 max-w-md text-xs text-muted">{loadError}</p>
            </div>
            <Button size="sm" variant="secondary" onPress={() => void loadDocuments()}>
              Try again
            </Button>
          </div>
        ) : documents.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-5 py-14 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-surface-secondary text-muted">
              <FolderOpen className="size-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">No documents yet</p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted">
                Upload your first approved document above. Once indexed, it becomes available for
                grounded questions in Knowledge chat.
              </p>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-border/50">
            {documents.map((document) => (
              <div
                key={document.id}
                className="flex flex-col gap-3 p-4 transition-colors hover:bg-surface-secondary/30 sm:flex-row sm:items-center sm:justify-between md:px-5"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-surface-secondary text-accent">
                    <FileText className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {document.title}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                      <span>Added {formatDate(document.created_at)}</span>
                      <span className="hidden sm:inline">·</span>
                      <span>Version {document.current_version}</span>
                      {document.allowed_groups?.map((group) => (
                        <Chip key={group} size="sm" variant="tertiary" className="h-5 text-[10px]">
                          {group}
                        </Chip>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2 pl-13 sm:pl-0">
                  <StatusChip status={document.status} />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="flex items-center gap-2 px-1 text-[11px] text-muted">
        <Trash2 className="size-3.5" />
        Document deletion is governed by the human-in-the-loop approval workflow.
      </div>
    </div>
  );
}
