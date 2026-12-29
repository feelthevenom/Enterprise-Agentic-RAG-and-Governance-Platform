export type DocumentStatus = "pending" | "processing" | "ready" | "failed" | "retired" | string;

export interface DocumentItem {
  id: string;
  title: string;
  status: DocumentStatus;
  current_version: number;
  created_at: string;
  allowed_groups: string[];
}

export interface UploadTicket {
  document_id: string;
  upload_url: string;
  headers: Record<string, string>;
}

export interface Source {
  index: number;
  document_id: string;
  title: string;
  page: number;
  excerpt: string;
}

export interface ChatResponse {
  answer: string;
  sources: Source[];
  status: string;
  conversation_id?: string;
  approval_id?: string;
}

export interface ConversationMessage {
  role: "user" | "assistant";
  content: string;
  created_at?: string;
}

export interface Approval {
  id: string;
  requester: string;
  question: string;
  status: "pending" | "approved" | "rejected" | string;
  reviewer: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface CountRow {
  total: number;
  [key: string]: string | number | null;
}

export interface DocumentMetric {
  status: string;
  total: number;
}

export interface FeedbackMetric {
  rating: number;
  total: number;
}

export interface MetricsResponse {
  documents: DocumentMetric[];
  feedback: FeedbackMetric[];
}

export interface GuardrailMetric {
  action: string;
  total: number;
}

export interface GuardrailsResponse {
  events: GuardrailMetric[];
  mode: string;
  managed_bedrock_guardrails: boolean;
}

export interface MessagesResponse {
  conversation_id: string;
  messages: ConversationMessage[];
}
