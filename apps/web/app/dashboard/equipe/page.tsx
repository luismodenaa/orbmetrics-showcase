"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Users2,
  Plus,
  Trash2,
  Shield,
  Mail,
  ToggleLeft,
  ToggleRight,
  X,
  Loader2,
  Pencil,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { getApiErrorMessage } from "@/lib/api-error-message";
import type {
  TeamMember,
  MemberInvite,
  TeamRole,
  RolePermissions,
} from "@/lib/types/team";
import {
  PERMISSION_MODULES,
  normalizeRolePermissions,
} from "@/lib/permissions";
import { RolePermissionEditor } from "./_components/role-permission-editor";

// ─── Types ───────────────────────────────────────────────────────────────────

interface TeamData {
  members: TeamMember[];
  invites: MemberInvite[];
}

// ─── Helper: format date ──────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function countRoleAccess(permissions: RolePermissions) {
  const normalized = normalizeRolePermissions(permissions);
  let read = 0;
  let write = 0;
  for (const module of PERMISSION_MODULES) {
    for (const { key } of module.screens) {
      const access = normalized[key]?.access ?? "none";
      if (access === "read") read += 1;
      if (access === "write") write += 1;
    }
  }
  return { read, write };
}

// ─── Modal wrapper ────────────────────────────────────────────────────────────

function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "md" | "lg";
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className={cn(
          "relative z-10 flex max-h-[min(90vh,720px)] w-full flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl",
          size === "lg" ? "max-w-3xl" : "max-w-lg",
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div className="min-w-0 space-y-1">
            <h2
              id="modal-title"
              className="text-lg font-semibold text-foreground"
            >
              {title}
            </h2>
            {description && (
              <p className="text-sm text-muted-foreground">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>

        {footer && (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border bg-muted/30 px-6 py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Invite modal ─────────────────────────────────────────────────────────────

function InviteModal({
  open,
  onClose,
  roles,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  roles: TeamRole[];
  onDone: () => void;
}) {
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleClose() {
    setEmail("");
    setRoleId("");
    setError(null);
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email || !roleId) {
      setError("Preencha todos os campos.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/team/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, roleId }),
      });
      if (!res.ok) {
        const body = await res.json();
        throw new Error(body.message ?? "Erro ao enviar convite.");
      }
      handleClose();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao enviar convite.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Convidar funcionário"
      description="Envie um convite por e-mail. O membro criará a conta e entrará na equipe com a função escolhida."
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={handleClose}
            disabled={loading}
          >
            Cancelar
          </Button>
          <Button type="submit" form="invite-form" disabled={loading}>
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Enviar convite
          </Button>
        </>
      }
    >
      <form id="invite-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="invite-email">E-mail</Label>
          <Input
            id="invite-email"
            type="email"
            placeholder="funcionario@empresa.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={loading}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="invite-role">Função</Label>
          <select
            id="invite-role"
            value={roleId}
            onChange={(e) => setRoleId(e.target.value)}
            disabled={loading}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="">Selecione uma função</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <p className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

// ─── Role modal ───────────────────────────────────────────────────────────────

function RoleModal({
  open,
  onClose,
  onDone,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
  initial?: TeamRole | null;
}) {
  const isEdit = !!initial;
  const [name, setName] = useState(initial?.name ?? "");
  const [permissions, setPermissions] = useState<RolePermissions>(
    normalizeRolePermissions(initial?.permissions),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(initial?.name ?? "");
      setPermissions(normalizeRolePermissions(initial?.permissions));
      setError(null);
    }
  }, [open, initial]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Informe o nome da função.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const url = isEdit ? `/api/team/roles/${initial!.id}` : "/api/team/roles";
      const method = isEdit ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), permissions }),
      });
      if (!res.ok) {
        const body = await res.json();
        throw new Error(body.message ?? "Erro ao salvar função.");
      }
      onClose();
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar função.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={isEdit ? "Editar função" : "Nova função"}
      description="Defina o nome e o que cada membro com esta função pode ver e alterar no OrbMetrics."
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={loading}
          >
            Cancelar
          </Button>
          <Button type="submit" form="role-form" disabled={loading}>
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isEdit ? "Salvar alterações" : "Criar função"}
          </Button>
        </>
      }
    >
      <form id="role-form" onSubmit={handleSubmit} className="space-y-6">
        <div className="space-y-1.5">
          <Label htmlFor="role-name">Nome da função</Label>
          <Input
            id="role-name"
            placeholder="Ex: Atendimento, Financeiro, Operacional..."
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={loading}
            className="max-w-md"
          />
        </div>

        <div className="space-y-3">
          <div>
            <Label className="text-base">Permissões de acesso</Label>
            <p className="mt-1 text-sm text-muted-foreground">
              Habilite as áreas necessárias e escolha se o colaborador pode
              somente visualizar ou também editar.
            </p>
          </div>

          <RolePermissionEditor
            permissions={permissions}
            onChange={setPermissions}
            disabled={loading}
          />
        </div>

        {error && (
          <p className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function EquipePage() {
  const [teamData, setTeamData] = useState<TeamData | null>(null);
  const [roles, setRoles] = useState<TeamRole[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(true);
  const [loadingRoles, setLoadingRoles] = useState(true);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<TeamRole | null>(null);

  const loadTeam = useCallback(async () => {
    setLoadingTeam(true);
    try {
      const res = await fetch("/api/team/members");
      if (res.ok) {
        const data: TeamData = await res.json();
        setTeamData(data);
      }
    } finally {
      setLoadingTeam(false);
    }
  }, []);

  const loadRoles = useCallback(async () => {
    setLoadingRoles(true);
    try {
      const res = await fetch("/api/team/roles");
      if (res.ok) {
        const data: TeamRole[] = await res.json();
        setRoles(data);
      }
    } finally {
      setLoadingRoles(false);
    }
  }, []);

  useEffect(() => {
    loadTeam();
    loadRoles();
  }, [loadTeam, loadRoles]);

  async function toggleMemberActive(memberId: string, current: boolean) {
    try {
      const res = await fetch(`/api/team/members/${memberId}/active`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !current }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(
          (body as { message?: string }).message ?? "Erro ao atualizar membro",
        );
      }
      loadTeam();
      toast.success(current ? "Membro desativado" : "Membro ativado");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Erro ao atualizar membro.",
      );
    }
  }

  async function removeMember(memberId: string) {
    if (!confirm("Remover este membro da equipe?")) return;
    try {
      const res = await fetch(`/api/team/members/${memberId}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 204) {
        const body = await res.json().catch(() => ({}));
        throw new Error(
          (body as { message?: string }).message ?? "Erro ao remover membro",
        );
      }
      loadTeam();
      toast.success("Membro removido");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Erro ao remover membro",
      );
    }
  }

  async function cancelInvite(inviteId: string) {
    if (!confirm("Cancelar este convite?")) return;
    try {
      const res = await fetch(`/api/team/invite/${inviteId}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 204) {
        const body = await res.json().catch(() => ({}));
        throw new Error(
          (body as { message?: string }).message ?? "Erro ao cancelar convite",
        );
      }
      loadTeam();
      toast.success("Convite cancelado");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Erro ao cancelar convite",
      );
    }
  }

  async function deleteRole(roleId: string) {
    if (
      !confirm(
        "Excluir esta função? Convites pendentes serão cancelados. Funções com membros vinculados precisam ser reatribuídas ou removidas antes.",
      )
    )
      return;
    try {
      const res = await fetch(`/api/team/roles/${roleId}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 204) {
        const body = await res.json().catch(() => ({}));
        toast.error(
          getApiErrorMessage(body, "Não foi possível excluir a função."),
        );
        return;
      }
      loadRoles();
      toast.success("Função excluída");
    } catch {
      toast.error("Erro ao excluir função");
    }
  }

  function openCreateRole() {
    setEditingRole(null);
    setRoleModalOpen(true);
  }

  function openEditRole(role: TeamRole) {
    setEditingRole(role);
    setRoleModalOpen(true);
  }

  const activeMembers = teamData?.members.filter((m) => !m.deletedAt) ?? [];
  const pendingInvites = teamData?.invites ?? [];

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
            <Users2 className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Equipe</h1>
            <p className="text-sm text-muted-foreground">
              Membros, convites e funções em um só lugar.
            </p>
          </div>
        </div>
        <Button
          onClick={() => setInviteOpen(true)}
          disabled={roles.length === 0}
          className="shrink-0"
        >
          <Plus className="mr-2 h-4 w-4" />
          Convidar funcionário
        </Button>
      </div>

      <div className="flex flex-col gap-6">
        {/* Membros ativos */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Users2 className="h-4 w-4 text-muted-foreground" />
              Membros ativos
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loadingTeam ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : activeMembers.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Nenhum membro na equipe ainda.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border/60 bg-muted/20">
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                        Nome
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                        E-mail
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                        Função
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                        Status
                      </th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {activeMembers.map((m) => (
                      <tr
                        key={m.id}
                        className="border-b border-border/60 transition-colors last:border-0 hover:bg-muted/20"
                      >
                        <td className="px-3 py-2.5 font-medium text-foreground">
                          {m.user?.name ?? "—"}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">
                          {m.user?.email ?? "—"}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">
                          {m.role?.name ?? "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant={m.isActive ? "default" : "secondary"}>
                            {m.isActive ? "Ativo" : "Inativo"}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                toggleMemberActive(m.id, m.isActive)
                              }
                              title={m.isActive ? "Desativar" : "Ativar"}
                              className="cursor-pointer rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                            >
                              {m.isActive ? (
                                <ToggleRight className="h-4 w-4 text-primary" />
                              ) : (
                                <ToggleLeft className="h-4 w-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => removeMember(m.id)}
                              title="Remover"
                              className="cursor-pointer rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Convites pendentes */}
        {pendingInvites.length > 0 && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Mail className="h-4 w-4 text-muted-foreground" />
                Convites pendentes
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border/60 bg-muted/20">
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                        E-mail
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                        Expira em
                      </th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {pendingInvites.map((inv) => (
                      <tr
                        key={inv.id}
                        className="border-b border-border/60 transition-colors last:border-0 hover:bg-muted/20"
                      >
                        <td className="px-3 py-2.5 font-medium text-foreground">
                          {inv.email}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">
                          {fmtDate(inv.expiresAt)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => cancelInvite(inv.id)}
                              title="Cancelar convite"
                              className="cursor-pointer rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Funções — abaixo dos membros (Refero: Mercury roles table) */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0 pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Shield className="h-4 w-4 text-muted-foreground" />
              Funções e permissões
            </CardTitle>
            <Button size="sm" variant="outline" onClick={openCreateRole}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Nova função
            </Button>
          </CardHeader>
          <CardContent>
            {loadingRoles ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : roles.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-12">
                <Shield className="h-10 w-10 text-muted-foreground/40" />
                <p className="max-w-sm text-center text-sm text-muted-foreground">
                  Nenhuma função criada. Defina o que cada membro pode acessar
                  antes de convidar a equipe.
                </p>
                <Button size="sm" onClick={openCreateRole}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Criar primeira função
                </Button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border/60 bg-muted/20">
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                        Função
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                        Acesso
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                        Membros
                      </th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {roles.map((role) => {
                      const { read, write } = countRoleAccess(role.permissions);
                      const memberCount = role._count?.members ?? 0;
                      return (
                        <tr
                          key={role.id}
                          className="border-b border-border/60 transition-colors last:border-0 hover:bg-muted/20"
                        >
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2">
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                                <Shield className="h-3.5 w-3.5 text-primary" />
                              </div>
                              <span className="font-semibold text-foreground">
                                {role.name}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex flex-wrap gap-1.5">
                              {write > 0 && (
                                <Badge
                                  variant="secondary"
                                  className="font-normal"
                                >
                                  {write} com escrita
                                </Badge>
                              )}
                              {read > 0 && (
                                <Badge
                                  variant="outline"
                                  className="font-normal"
                                >
                                  {read} somente leitura
                                </Badge>
                              )}
                              {read === 0 && write === 0 && (
                                <span className="text-muted-foreground">
                                  Sem acesso às telas
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-muted-foreground">
                            {memberCount === 0
                              ? "—"
                              : `${memberCount} membro${memberCount !== 1 ? "s" : ""}`}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openEditRole(role)}
                                title="Editar função"
                                className="cursor-pointer rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteRole(role.id)}
                                title="Excluir"
                                className="cursor-pointer rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <InviteModal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        roles={roles}
        onDone={loadTeam}
      />
      <RoleModal
        open={roleModalOpen}
        onClose={() => setRoleModalOpen(false)}
        onDone={loadRoles}
        initial={editingRole}
      />
    </div>
  );
}
