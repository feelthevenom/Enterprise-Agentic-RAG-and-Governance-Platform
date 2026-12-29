import { useState } from "react";
import clsx from "clsx";
import { AppShell, type ViewKey } from "./components/AppShell";
import { ChatView } from "./views/ChatView";
import { DocumentsView } from "./views/DocumentsView";
import { ApprovalsView } from "./views/ApprovalsView";
import { MetricsView } from "./views/MetricsView";

export default function App() {
  const [view, setView] = useState<ViewKey>("chat");
  const [visited, setVisited] = useState<Set<ViewKey>>(() => new Set(["chat"]));

  const handleViewChange = (next: ViewKey) => {
    setView(next);
    setVisited((current) => {
      if (current.has(next)) return current;
      const updated = new Set(current);
      updated.add(next);
      return updated;
    });
  };

  return (
    <AppShell view={view} onViewChange={handleViewChange}>
      <div className={clsx("h-full", view !== "chat" && "hidden")}>
        <ChatView onNavigate={handleViewChange} />
      </div>
      {visited.has("documents") && (
        <div className={clsx("h-full", view !== "documents" && "hidden")}>
          <DocumentsView />
        </div>
      )}
      {visited.has("approvals") && (
        <div className={clsx("h-full", view !== "approvals" && "hidden")}>
          <ApprovalsView />
        </div>
      )}
      {visited.has("metrics") && (
        <div className={clsx("h-full", view !== "metrics" && "hidden")}>
          <MetricsView />
        </div>
      )}
    </AppShell>
  );
}
