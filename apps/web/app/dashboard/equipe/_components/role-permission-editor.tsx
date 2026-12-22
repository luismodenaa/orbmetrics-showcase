"use client";

import type { Dispatch, SetStateAction } from "react";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  dashboardFilterSegmentClassName,
  dashboardFilterSegmentedTrackClassName,
} from "@/lib/dashboard-filter-controls";
import { PERMISSION_MODULES } from "@/lib/permissions";
import type {
  PermissionScreen,
  RolePermissions,
  ScreenAccess,
} from "@/lib/types/team";

export function updateScreenAccess(
  permissions: RolePermissions,
  screen: PermissionScreen,
  access: ScreenAccess,
): RolePermissions {
  return {
    ...permissions,
    [screen]: { ...(permissions[screen] ?? {}), access },
  };
}

export function updateModuleAccess(
  permissions: RolePermissions,
  screens: PermissionScreen[],
  access: ScreenAccess,
): RolePermissions {
  return screens.reduce(
    (next, screen) => updateScreenAccess(next, screen, access),
    permissions,
  );
}

export function RolePermissionEditor({
  permissions,
  onChange,
  disabled = false,
}: {
  permissions: RolePermissions;
  onChange: Dispatch<SetStateAction<RolePermissions>>;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-6">
      {PERMISSION_MODULES.map((module) => {
        const screens = module.screens.map(({ key }) => key);
        return (
          <section
            key={module.id}
            aria-label={module.label}
            className="space-y-2"
          >
            <div className="flex flex-col gap-2 border-b border-border pb-2 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                {module.label}
              </h3>
              <div className="flex flex-wrap gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-11 sm:min-h-9"
                  disabled={disabled}
                  onClick={() =>
                    onChange((current) =>
                      updateModuleAccess(current, screens, "read"),
                    )
                  }
                >
                  Todas: visualização
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-11 sm:min-h-9"
                  disabled={disabled}
                  onClick={() =>
                    onChange((current) =>
                      updateModuleAccess(current, screens, "write"),
                    )
                  }
                >
                  Todas: edição
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-11 sm:min-h-9"
                  disabled={disabled}
                  onClick={() =>
                    onChange((current) =>
                      updateModuleAccess(current, screens, "none"),
                    )
                  }
                >
                  Desabilitar todas
                </Button>
              </div>
            </div>
            <ul className="divide-y divide-border">
              {module.screens.map(({ key, label }) => {
                const access = permissions[key]?.access ?? "none";
                const enabled = access !== "none";
                return (
                  <li
                    key={key}
                    className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Switch
                        checked={enabled}
                        disabled={disabled}
                        onCheckedChange={(checked) =>
                          onChange((current) =>
                            updateScreenAccess(
                              current,
                              key,
                              checked ? "read" : "none",
                            ),
                          )
                        }
                        aria-label={`${enabled ? "Desabilitar" : "Habilitar"} ${label}`}
                      />
                      <span className="text-sm font-medium text-foreground">
                        {label}
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-label={`Nível de acesso a ${label}`}
                      className={cn(
                        dashboardFilterSegmentedTrackClassName,
                        "grid h-auto w-full grid-cols-2 sm:flex sm:h-9 sm:w-auto",
                      )}
                    >
                      {([
                        ["read", "Somente visualização"],
                        ["write", "Visualização e edição"],
                      ] as const).map(([value, text]) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={access === value}
                          disabled={disabled || !enabled}
                          onClick={() =>
                            onChange((current) =>
                              updateScreenAccess(current, key, value),
                            )
                          }
                          className={cn(
                            dashboardFilterSegmentClassName(access === value),
                            "h-auto min-h-12 justify-center py-2 text-center leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8 sm:min-h-0 sm:flex-none sm:py-0",
                          )}
                        >
                          {text}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
