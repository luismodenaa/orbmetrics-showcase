"use client";

import { useRef } from "react";
import { Megaphone, Pause, Play, ShoppingBag, Truck, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { usePhoneDemo } from "./use-phone-demo";
import {
  PHONE_DEMO_NOTIFICATIONS,
  formatDemoBrl,
  formatDemoPercent,
  phoneDemoPanel,
  type PhoneDemoNotificationKind,
} from "../_lib/phone-store-demo";

const ICONS: Record<PhoneDemoNotificationKind, { icon: LucideIcon; tone: string }> = {
  sale: { icon: ShoppingBag, tone: "text-success" },
  shipping: { icon: Truck, tone: "text-warning" },
  campaign: { icon: Megaphone, tone: "text-destructive" },
};

export function PhoneStoreDemo() {
  const ref = useRef<HTMLDivElement>(null);
  const { running, visible, paused, controllable, toggle } = usePhoneDemo(ref);
  const panel = phoneDemoPanel(visible);
  const shown = PHONE_DEMO_NOTIFICATIONS.slice(0, visible);

  return (
    <figure ref={ref} className="flex flex-col items-center" data-running={running}>
      <div
        aria-hidden
        className={cn(
          "relative h-[680px] w-[292px] rounded-[44px] border border-border bg-card p-2.5 shadow-[0_1px_0_0_var(--border),0_28px_60px_-34px_rgba(0,0,0,0.9)]",
          running && "animate-in fade-in slide-in-from-bottom-4 duration-500",
        )}
        data-testid="phone-demo-screen"
      >
        <div className="relative flex h-full flex-col overflow-hidden rounded-[34px] bg-background">
          <span className="absolute left-1/2 top-3 h-6 w-24 -translate-x-1/2 rounded-full bg-input" />
          <div className="mt-12 flex min-h-[324px] flex-col gap-2 px-3">
            {shown.map((notification) => {
              const { icon: Icon, tone } = ICONS[notification.kind];
              return (
                <div
                  key={notification.kind}
                  data-testid="phone-demo-notification"
                  className={cn(
                    "flex items-start gap-2.5 rounded-2xl border border-border bg-surface-interactive p-2.5",
                    running && "animate-in fade-in slide-in-from-top-6 duration-300",
                  )}
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted">
                    <Icon className={cn("size-4", tone)} aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-foreground">{notification.title}</span>
                    <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{notification.detail}</span>
                  </span>
                </div>
              );
            })}
          </div>
          <div className="flex-1 px-5 pb-6 pt-4">
            <p className="text-xs text-muted-foreground">Faturamento do dia</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums tracking-[-0.03em] text-foreground" data-testid="phone-demo-revenue">
              {formatDemoBrl(panel.revenueCents)}
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-border pt-4">
              <div>
                <dt className="text-xs text-muted-foreground">Pedidos</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground" data-testid="phone-demo-orders">{panel.orders}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Margem</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums text-success">{formatDemoPercent(panel.marginCents, panel.revenueCents)}</dd>
              </div>
            </dl>
            <ul className="mt-4 divide-y divide-border border-t border-border">
              {panel.recentOrders.map((order) => (
                <li key={order.product} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <span className="min-w-0 truncate text-muted-foreground">{order.product}</span>
                  <span className="shrink-0 font-medium tabular-nums text-foreground">{formatDemoBrl(order.revenueCents)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      {controllable ? (
        <Button type="button" variant="outline" className="mt-5 h-11 px-4" onClick={toggle}>
          {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          {paused ? "Retomar animação" : "Pausar animação"}
        </Button>
      ) : null}
      <figcaption className="sr-only">
        Painel com faturamento do dia, pedidos e margem. Notificações: nova venda com a margem da venda, frete alterado e campanha fora da meta.
      </figcaption>
    </figure>
  );
}
