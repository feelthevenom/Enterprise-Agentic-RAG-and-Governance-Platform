import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Button, Chip, Disclosure, Spinner, TextArea } from "@heroui/react";
import {
  ArrowRight,
  BookOpen,
  LockKeyhole,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  User,
  WandSparkles,
} from "lucide-react";
import clsx from "clsx";
import { api } from "../lib/api";
import { newId } from "../lib/format";
import type { Source } from "../types";
import { MarkdownMessage } from "../components/MarkdownMessage";
import { useToast } from "../components/Toast";
import type { ViewKey } from "../components/AppShell";

const STORAGE_KEY = "atlas_conversation_id";

const SUGGESTIONS = [
  "What is our leave policy?",
  "Summarize the onboarding process",
  "What are the IT security rules?",
];

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  status?: string;
  approvalId?: string;
  pending?: boolean;
  error?: boolean;
  feedback?: 1 | -1;
}

function getInitialConversationId(): string {
  const existing = sessionStorage.getItem(STORAGE_KEY);
  if (existing) return existing;
  const id = newId();
  sessionStorage.setItem(STORAGE_KEY, id);
  return id;
}

function SourcesList({ sources }: { sources: Source[] }) {
  return (
    <div className="mt-3.5 space-y-1.5">
      <p className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.16em] text-muted uppercase">
        <BookOpen className="size-3.5" />
        Evidence · {sources.length} {sources.length === 1 ? "source" : "sources"}
      </p>
      {sources.map((source) => (
        <Disclosure key={`${source.document_id}-${source.index}-${source.page}`}>
          <Disclosure.Heading>
            <Button
              slot="trigger"
              variant="ghost"
              className="h-auto w-full justify-between gap-3 rounded-xl border border-border/60 bg-surface-secondary/50 px-3 py-2.5 text-left text-xs font-medium text-foreground hover:bg-surface-secondary"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-accent/15 text-[10px] font-bold text-accent">
                  {source.index}
                </span>
                <span className="truncate">{source.title || "Untitled document"}</span>
                <span className="shrink-0 text-muted">Page {source.page}</span>
              </span>
              <Disclosure.Indicator className="shrink-0 text-muted" />
            </Button>
          </Disclosure.Heading>
          <Disclosure.Content>
            <Disclosure.Body className="mt-1.5 rounded-xl border border-border/50 bg-background/60 p-3.5 text-xs leading-relaxed whitespace-pre-wrap text-muted">
              {source.excerpt}
            </Disclosure.Body>
          </Disclosure.Content>
        </Disclosure>
      ))}
    </div>
  );
}

function TypingIndicator() {
  return (
    <div className="flex items-center gap-2.5 text-sm text-muted">
      <Spinner size="sm" color="accent" />
      <span>Searching approved documents…</span>
    </div>
  );
}

export function ChatView({ onNavigate }: { onNavigate: (view: ViewKey) => void }) {
  const [conversationId, setConversationId] = useState(getInitialConversationId);
  const initialConversationId = useRef(conversationId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [feedbackBusy, setFeedbackBusy] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    let cancelled = false;
    api
      .getMessages(initialConversationId.current)
      .then((response) => {
        if (cancelled) return;
        const restored: ChatMessage[] = (response.messages ?? []).map((message) => ({
          id: newId(),
          role: message.role,
          content: message.content,
        }));
        if (restored.length) {
          setMessages((current) => (current.length ? current : restored));
        }
      })
      .catch(() => {
        // A missing history should never stop a new conversation from starting.
      })
      .finally(() => {
        if (!cancelled) setRestoring(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const container = scrollRef.current;
    if (container) {
      container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
    }
  }, [messages, sending]);

  const startNewChat = () => {
    const id = newId();
    sessionStorage.setItem(STORAGE_KEY, id);
    setConversationId(id);
    setMessages([]);
    setInput("");
    setRestoring(false);
    toast("Started a new conversation", "info");
  };

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (sending) return;
    if (question.length < 3) {
      toast("Please enter a question with at least 3 characters.", "error");
      return;
    }

    const userMessage: ChatMessage = {
      id: newId(),
      role: "user",
      content: question,
    };
    const pendingId = newId();
    const pendingMessage: ChatMessage = {
      id: pendingId,
      role: "assistant",
      content: "",
      pending: true,
    };

    setMessages((current) => [...current, userMessage, pendingMessage]);
    setInput("");
    setSending(true);

    try {
      await api.chatStream(question, conversationId, {
        onMeta: (meta) => {
          if (meta.conversation_id) {
            setConversationId(meta.conversation_id);
            sessionStorage.setItem(STORAGE_KEY, meta.conversation_id);
          }
          setMessages((current) =>
            current.map((message) =>
              message.id === pendingId
                ? {
                    ...message,
                    sources: meta.sources ?? message.sources,
                    status: meta.status && meta.status !== "streaming" ? meta.status : message.status,
                  }
                : message,
            ),
          );
        },
        onDelta: (text) => {
          setMessages((current) =>
            current.map((message) =>
              message.id === pendingId
                ? {
                    ...message,
                    content: message.content + text,
                    pending: false,
                  }
                : message,
            ),
          );
        },
        onReplace: (replacement) => {
          setMessages((current) =>
            current.map((message) =>
              message.id === pendingId
                ? {
                    ...message,
                    content: replacement.answer,
                    sources: replacement.sources ?? [],
                    status: replacement.status ?? message.status,
                    pending: false,
                  }
                : message,
            ),
          );
        },
        onDone: (response) => {
          if (response.conversation_id) {
            setConversationId(response.conversation_id);
            sessionStorage.setItem(STORAGE_KEY, response.conversation_id);
          }
          setMessages((current) =>
            current.map((message) =>
              message.id === pendingId
                ? {
                    id: pendingId,
                    role: "assistant",
                    content: response.answer,
                    sources: response.sources ?? [],
                    status: response.status,
                    approvalId: response.approval_id,
                    pending: false,
                  }
                : message,
            ),
          );
        },
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Something went wrong.";
      setMessages((current) =>
        current.map((message) =>
          message.id === pendingId
            ? { id: pendingId, role: "assistant", content: detail, error: true, pending: false }
            : message,
        ),
      );
      toast(detail, "error");
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendQuestion(input);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void sendQuestion(input);
    }
  };

  const submitFeedback = async (message: ChatMessage, rating: 1 | -1) => {
    if (feedbackBusy) return;
    setFeedbackBusy(message.id);
    try {
      await api.sendFeedback(rating, message.sources?.[0]?.document_id ?? null);
      setMessages((current) =>
        current.map((item) =>
          item.id === message.id ? { ...item, feedback: rating } : item,
        ),
      );
      toast("Thanks — your feedback was saved.", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not save feedback.", "error");
    } finally {
      setFeedbackBusy(null);
    }
  };

  const hasMessages = messages.length > 0;

  return (
    <section className="mx-auto flex h-full w-full max-w-4xl flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3 pb-3">
        <div className="flex items-center gap-2 text-xs text-muted">
          <span className="size-1.5 rounded-full bg-success" />
          Grounded · cited · access-controlled
        </div>
        <Button
          size="sm"
          variant="secondary"
          onPress={startNewChat}
          className="rounded-xl"
          isDisabled={sending}
        >
          <MessageSquarePlus className="size-4" />
          New chat
        </Button>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl border border-border/60 bg-surface/40 shadow-2xl shadow-black/20 backdrop-blur-xl">
        <div
          ref={scrollRef}
          className="chat-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-4 md:p-6"
        >
          {restoring && !hasMessages ? (
            <div className="flex h-full items-center justify-center gap-3 text-sm text-muted">
              <Spinner size="sm" color="accent" />
              Loading conversation…
            </div>
          ) : !hasMessages ? (
            <div className="flex h-full flex-col items-center justify-center px-2 py-8 text-center">
              <div className="relative mb-5 flex size-16 items-center justify-center rounded-3xl bg-gradient-to-br from-accent/25 via-accent/10 to-transparent ring-1 ring-accent/30">
                <WandSparkles className="size-7 text-accent" />
                <span className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-surface ring-1 ring-border">
                  <Sparkles className="size-3 text-accent" />
                </span>
              </div>
              <h2 className="text-2xl font-semibold tracking-tight md:text-3xl">
                What can I help you find?
              </h2>
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted">
                Ask questions about your organization&apos;s approved documents. Every answer is
                grounded in evidence and cites the passages it used.
              </p>

              <div className="mt-7 flex max-w-2xl flex-wrap justify-center gap-2.5">
                {SUGGESTIONS.map((suggestion) => (
                  <Button
                    key={suggestion}
                    size="sm"
                    variant="secondary"
                    className="rounded-full"
                    onPress={() => setInput(suggestion)}
                  >
                    {suggestion}
                  </Button>
                ))}
              </div>

              <div className="mt-8 grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-3">
                {[
                  { icon: BookOpen, title: "Cited evidence", text: "Inspect source passages" },
                  { icon: LockKeyhole, title: "Access controlled", text: "Only authorized docs" },
                  { icon: ShieldCheck, title: "Guardrail protected", text: "Input & output checks" },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.title}
                      className="flex items-center gap-3 rounded-2xl border border-border/50 bg-surface-secondary/40 px-3.5 py-3 text-left"
                    >
                      <Icon className="size-4.5 shrink-0 text-accent" />
                      <div>
                        <p className="text-xs font-semibold text-foreground">{item.title}</p>
                        <p className="mt-0.5 text-[11px] text-muted">{item.text}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {messages.map((message, index) => {
                const isUser = message.role === "user";
                const isStreamingMessage =
                  sending && !isUser && index === messages.length - 1 && !message.pending;
                return (
                  <div
                    key={message.id}
                    className={clsx("flex gap-3", isUser ? "justify-end" : "justify-start")}
                  >
                    {!isUser && (
                      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent ring-1 ring-accent/25">
                        <Sparkles className="size-4" />
                      </div>
                    )}

                    <div className="min-w-0 max-w-[88%] md:max-w-[82%]">
                      <div
                        className={clsx(
                          "rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm",
                          isUser
                            ? "rounded-br-md bg-accent text-accent-foreground"
                            : "rounded-bl-md border border-border/60 bg-surface text-foreground",
                          message.error && "border-danger/40 bg-danger-soft/25 text-danger-soft-foreground",
                        )}
                      >
                        {message.pending ? (
                          <TypingIndicator />
                        ) : isUser || message.error ? (
                          <p className="break-words whitespace-pre-wrap">{message.content}</p>
                        ) : (
                          <MarkdownMessage
                            content={message.content}
                            className={clsx(isStreamingMessage && "is-streaming")}
                          />
                        )}

                        {!isUser && message.status === "pending_approval" && (
                          <div className="mt-3.5 flex flex-col gap-3 rounded-xl border border-warning/30 bg-warning-soft/35 p-3 sm:flex-row sm:items-center sm:justify-between">
                            <p className="text-xs leading-relaxed text-warning-soft-foreground">
                              This request requires an administrator decision before anything
                              happens.
                            </p>
                            <Button
                              size="sm"
                              variant="secondary"
                              className="shrink-0 rounded-xl"
                              onPress={() => onNavigate("approvals")}
                            >
                              Review approvals
                              <ArrowRight className="size-3.5" />
                            </Button>
                          </div>
                        )}

                        {!isUser && message.sources && message.sources.length > 0 && (
                          <SourcesList sources={message.sources} />
                        )}
                      </div>

                      {!isUser && !message.pending && !message.error && !isStreamingMessage && (
                        <div className="mt-2 flex items-center gap-1.5 pl-1">
                          <span className="mr-1 text-[11px] text-muted">Was this helpful?</span>
                          <Button
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            aria-label="Helpful"
                            isDisabled={message.feedback !== undefined || feedbackBusy === message.id}
                            onPress={() => void submitFeedback(message, 1)}
                            className={clsx(
                              "size-7 min-w-7 rounded-lg",
                              message.feedback === 1
                                ? "bg-success/15 text-success"
                                : "text-muted hover:text-success",
                            )}
                          >
                            <ThumbsUp className="size-3.5" />
                          </Button>
                          <Button
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            aria-label="Not helpful"
                            isDisabled={message.feedback !== undefined || feedbackBusy === message.id}
                            onPress={() => void submitFeedback(message, -1)}
                            className={clsx(
                              "size-7 min-w-7 rounded-lg",
                              message.feedback === -1
                                ? "bg-danger/15 text-danger"
                                : "text-muted hover:text-danger",
                            )}
                          >
                            <ThumbsDown className="size-3.5" />
                          </Button>
                          {message.feedback !== undefined && (
                            <Chip size="sm" variant="tertiary" className="ml-1 text-[10px]">
                              Saved
                            </Chip>
                          )}
                        </div>
                      )}
                    </div>

                    {isUser && (
                      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-surface-secondary text-muted ring-1 ring-border/70">
                        <User className="size-4" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="shrink-0 border-t border-border/50 bg-surface/70 p-3 md:p-4"
        >
          <div className="rounded-2xl border border-border/70 bg-background/60 p-2.5 transition-colors focus-within:border-accent/50">
            <TextArea
              id="chat-question"
              aria-label="Ask a question about company knowledge"
              rows={2}
              maxLength={2000}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask a question about company knowledge..."
              variant="secondary"
              fullWidth
              className="min-h-[54px] w-full resize-none border-0 bg-transparent text-sm shadow-none"
            />
            <div className="mt-1 flex items-center justify-between gap-3 px-1">
              <span className="hidden text-[11px] text-muted sm:block">
                Enter to send · Shift+Enter for a new line · {input.length}/2000
              </span>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                className="ml-auto rounded-xl px-4"
                isDisabled={sending || !input.trim()}
                isPending={sending}
              >
                {sending ? <Spinner color="current" size="sm" /> : <Send className="size-4" />}
                {sending ? "Sending" : "Send"}
              </Button>
            </div>
          </div>
          <p className="mt-2 text-center text-[11px] text-muted">
            Answers may be inaccurate. Verify source passages before taking action.
          </p>
        </form>
      </div>
    </section>
  );
}
