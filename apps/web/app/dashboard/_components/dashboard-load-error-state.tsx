"use client";

import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface DashboardLoadErrorStateProps {
  title: string;
  description: string;
  onRetry: () => void;
  retrying?: boolean;
  compact?: boolean;
}

export function DashboardLoadErrorState({
  title,
  description,
  onRetry,
  retrying = false,
  compact = false,
}: DashboardLoadErrorStateProps) {
  return (
    <Card
      role="alert"
      className={
        compact
          ? "flex flex-col gap-3 border-destructive/20 bg-destructive/5 p-4 sm:flex-row sm:items-center sm:justify-between"
          : "flex flex-col items-center px-6 py-10 text-center"
      }
    >
      <div
        className={
          compact
            ? "flex min-w-0 items-start gap-3"
            : "flex max-w-md flex-col items-center"
        }
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
          <AlertCircle className="h-4 w-4" />
        </div>
        <div className={compact ? "min-w-0" : "mt-3"}>
          <p className="text-sm font-semibold text-foreground">{title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
      </div>

      <Button
        type="button"
        size="sm"
        variant="outline"
        className={compact ? "shrink-0" : "mt-4"}
        disabled={retrying}
        onClick={onRetry}
      >
        {retrying ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <RefreshCw className="h-3.5 w-3.5" />
        )}
        Tentar novamente
      </Button>
    </Card>
  );
}
