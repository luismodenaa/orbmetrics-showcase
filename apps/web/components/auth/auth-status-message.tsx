import { CircleCheck, CircleX, Info } from "lucide-react";
import { cn } from "@/lib/utils";

type AuthStatusMessageProps = {
  children: React.ReactNode;
  tone?: "error" | "success" | "info";
  className?: string;
};

const TONE_STYLES = {
  error: "border-rose-300/18 bg-rose-300/[0.07] text-rose-100",
  success: "border-emerald-300/18 bg-emerald-300/[0.07] text-emerald-100",
  info: "border-violet-300/18 bg-violet-300/[0.06] text-white/68",
};

const TONE_ICONS = {
  error: CircleX,
  success: CircleCheck,
  info: Info,
};

export function AuthStatusMessage({
  children,
  tone = "error",
  className,
}: AuthStatusMessageProps) {
  const Icon = TONE_ICONS[tone];

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
      className={cn("flex items-start gap-3 rounded-xl border px-4 py-3 text-sm leading-6", TONE_STYLES[tone], className)}
    >
      <Icon className="mt-1 size-4 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  );
}
