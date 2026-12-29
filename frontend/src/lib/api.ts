import type {
  Approval,
  ChatResponse,
  DocumentItem,
  GuardrailsResponse,
  MessagesResponse,
  MetricsResponse,
  Source,
  UploadTicket,
} from "../types";

export interface ChatStreamMeta {
  conversation_id?: string;
  sources?: Source[];
  status?: string;
}

export interface ChatStreamReplace {
  answer: string;
  status?: string;
  sources?: Source[];
}

export interface ChatStreamHandlers {
  onMeta?: (event: ChatStreamMeta) => void;
  onDelta?: (text: string) => void;
  onReplace?: (event: ChatStreamReplace) => void;
  onDone?: (event: ChatResponse) => void;
}

function extractErrorDetail(data: unknown): string | null {
  if (!data || typeof data !== "object" || !("detail" in data)) return null;
  const detail = (data as { detail?: unknown }).detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => {
        if (item && typeof item === "object" && "msg" in item) {
          return String((item as { msg?: unknown }).msg ?? "");
        }
        return "";
      })
      .filter(Boolean);
    return messages.length ? messages.join(". ") : "Validation error";
  }
  return null;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, { ...options, headers });
  } catch {
    throw new Error("Unable to reach the API. Is the FastAPI server running?");
  }

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = extractErrorDetail(data);
    throw new Error(detail ?? `Request failed with status ${response.status}`);
  }
  return data as T;
}

function parseSseBlock(raw: string): { event: string; data: string } | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") dataLines.push(value);
  }
  if (!dataLines.length) return null;
  return { event, data: dataLines.join("\n") };
}

async function streamChat(
  question: string,
  conversationId: string,
  handlers: ChatStreamHandlers,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch("/api/chat/stream", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ question, conversation_id: conversationId }),
    });
  } catch {
    throw new Error("Unable to reach the API. Is the FastAPI server running?");
  }

  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null);
    const detail = extractErrorDetail(data);
    throw new Error(detail ?? `Request failed with status ${response.status}`);
  }
  if (!response.body) {
    throw new Error("This browser does not support streaming responses.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let doneReceived = false;

  const dispatch = (raw: string) => {
    const parsed = parseSseBlock(raw);
    if (!parsed) return;
    let payload: Record<string, unknown>;
    try {
      payload = parsed.data ? (JSON.parse(parsed.data) as Record<string, unknown>) : {};
    } catch {
      return;
    }

    switch (parsed.event) {
      case "meta":
        handlers.onMeta?.(payload as ChatStreamMeta);
        break;
      case "delta":
        if (typeof payload.text === "string") handlers.onDelta?.(payload.text);
        break;
      case "replace":
        if (typeof payload.answer === "string") {
          handlers.onReplace?.(payload as unknown as ChatStreamReplace);
        }
        break;
      case "done":
        if (typeof payload.answer === "string") {
          doneReceived = true;
          handlers.onDone?.(payload as unknown as ChatResponse);
        }
        break;
      case "error":
        throw new Error(
          typeof payload.detail === "string"
            ? payload.detail
            : "The answer stream was interrupted. Please try again.",
        );
      default:
        break;
    }
  };

  const drain = (flush: boolean) => {
    while (true) {
      const match = /\r?\n\r?\n/.exec(buffer);
      if (!match || match.index === undefined) break;
      const raw = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      if (raw.trim()) dispatch(raw);
    }
    if (flush && buffer.trim()) {
      dispatch(buffer);
      buffer = "";
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      drain(false);
    }
    buffer += decoder.decode();
    drain(true);
    if (!doneReceived) {
      throw new Error("The response stream ended before the answer was complete.");
    }
  } finally {
    reader.releaseLock();
  }
}

export const api = {
  getDocuments: () => request<{ documents: DocumentItem[] }>("/api/documents"),

  createUpload: (filename: string) =>
    request<UploadTicket>("/api/documents/uploads", {
      method: "POST",
      body: JSON.stringify({ filename }),
    }),

  completeUpload: (documentId: string) =>
    request<{ status: string }>("/api/documents/complete", {
      method: "POST",
      body: JSON.stringify({ document_id: documentId }),
    }),

  chat: (question: string, conversationId: string) =>
    request<ChatResponse>("/api/chat", {
      method: "POST",
      body: JSON.stringify({ question, conversation_id: conversationId }),
    }),

  chatStream: (question: string, conversationId: string, handlers: ChatStreamHandlers) =>
    streamChat(question, conversationId, handlers),

  getMessages: (conversationId: string) =>
    request<MessagesResponse>(`/api/conversations/${encodeURIComponent(conversationId)}/messages`),

  sendFeedback: (rating: -1 | 1, documentId?: string | null) =>
    request<{ saved: boolean }>("/api/feedback", {
      method: "POST",
      body: JSON.stringify({ rating, document_id: documentId ?? null, note: "" }),
    }),

  getMetrics: () => request<MetricsResponse>("/api/admin/metrics"),

  getGuardrails: () => request<GuardrailsResponse>("/api/admin/guardrails"),

  getApprovals: () => request<{ approvals: Approval[] }>("/api/approvals"),

  decideApproval: (approvalId: string, approve: boolean) =>
    request<{
      status: string;
      executed: boolean;
      message?: string;
      action?: string;
      documents_deleted?: number;
    }>(`/api/approvals/${encodeURIComponent(approvalId)}/decision`, {
      method: "POST",
      body: JSON.stringify({ approve }),
    }),
};

export async function uploadFileToBlob(
  ticket: UploadTicket,
  file: File,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(ticket.upload_url, {
      method: "PUT",
      headers: ticket.headers,
      body: file,
    });
  } catch {
    throw new Error(
      "Upload to Azure Blob Storage failed. Check the container CORS configuration and network access.",
    );
  }
  if (!response.ok) {
    throw new Error(
      `Azure Blob upload failed (${response.status}). The upload link may have expired or CORS is not configured.`,
    );
  }
}

export async function checkReady(): Promise<boolean> {
  try {
    const response = await fetch("/health/ready");
    return response.ok;
  } catch {
    return false;
  }
}
