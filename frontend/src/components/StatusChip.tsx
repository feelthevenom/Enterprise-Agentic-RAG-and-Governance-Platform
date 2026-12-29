import { Chip } from "@heroui/react";

type ChipColor = "default" | "accent" | "success" | "warning" | "danger";

const STATUS_STYLES: Record<string, { color: ChipColor; label: string }> = {
  ready: { color: "success", label: "Ready" },
  pending: { color: "warning", label: "Pending" },
  processing: { color: "accent", label: "Processing" },
  failed: { color: "danger", label: "Failed" },
  retired: { color: "default", label: "Retired" },
  approved: { color: "success", label: "Approved" },
  rejected: { color: "danger", label: "Rejected" },
};

export function StatusChip({
  status,
  size = "sm",
}: {
  status: string;
  size?: "sm" | "md" | "lg";
}) {
  const normalized = String(status).trim().toLowerCase();
  const style = STATUS_STYLES[normalized] ?? {
    color: "default" as ChipColor,
    label: normalized || "Unknown",
  };

  return (
    <Chip color={style.color} variant="soft" size={size} className="capitalize">
      <span className="size-1.5 rounded-full bg-current" />
      <Chip.Label>{style.label}</Chip.Label>
    </Chip>
  );
}
