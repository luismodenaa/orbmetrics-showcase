"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type Props = {
  id?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
};

export function AuthSessionPreference({
  id = "remember-me",
  checked,
  onCheckedChange,
}: Props) {
  const descriptionId = `${id}-description`;

  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors",
        checked
          ? "border-violet-300/20 bg-violet-300/[0.06]"
          : "border-white/[0.09] bg-white/[0.025]",
      )}
    >
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-describedby={descriptionId}
        className="mt-0.5"
      />
      <div className="min-w-0 space-y-1">
        <Label htmlFor={id} className="cursor-pointer leading-snug text-white/72">
          Manter conectado neste dispositivo
        </Label>
        <p id={descriptionId} className="text-xs leading-relaxed text-white/38">
          Recomendado apenas em dispositivos pessoais.
        </p>
      </div>
    </div>
  );
}
