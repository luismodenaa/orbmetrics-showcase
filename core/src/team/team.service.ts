import {
  ConflictException,
  Injectable,
  NotFoundException,
  ForbiddenException,
} from "@nestjs/common";
import { createHash, randomUUID } from "crypto";
import { MemberRepository } from "./member.repository";
import { MemberInviteRepository } from "./member-invite.repository";
import { NotificationService } from "../notifications/notification.service";
import type { ITeamService } from "./interfaces/i-team.service";
import type { Member, MemberInvite, User } from "@prisma/client";

function normalizePhoneNumber(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const hasLeadingPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  return digits ? `${hasLeadingPlus ? "+" : ""}${digits}` : null;
}

@Injectable()
export class TeamService implements ITeamService {
  constructor(
    private readonly memberRepository: MemberRepository,
    private readonly memberInviteRepository: MemberInviteRepository,
    private readonly notificationService: NotificationService,
  ) {}

  async invite(
    ownerId: string,
    dto: { email: string; roleId: string },
  ): Promise<void> {
    const token = randomUUID();
    const tokenHash = this.hashInviteToken(token);
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48h

    const result = await this.memberInviteRepository.upsert({
      ownerId,
      email: dto.email,
      roleId: dto.roleId,
      tokenHash,
      expiresAt,
    });
    if (result.status === "role_not_owned") {
      throw new NotFoundException("Função não encontrada");
    }
    if (result.status === "account_exists") {
      throw new ConflictException(
        "Este e-mail já possui uma conta OrbMetrics e não pode entrar em outra equipe",
      );
    }

    const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:3000";
    const inviteLink = `${frontendUrl}/convite#token=${encodeURIComponent(token)}`;

    await this.notificationService.sendSensitiveEmailStrict(
      dto.email,
      "Você foi convidado para o OrbMetrics",
      `<!DOCTYPE html>
<html lang="pt-BR" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <style>:root{color-scheme:light;supported-color-schemes:light}</style>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" bgcolor="#f4f4f5" style="background-color:#f4f4f5;padding:32px 16px">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;border-collapse:collapse">
        <tr>
          <td bgcolor="#ffffff" style="background-color:#ffffff;padding:28px 32px;text-align:center;border-radius:12px 12px 0 0;border-bottom:1px solid #f0f0f0">
            <img src="https://orbmetrics.example/orbmetrics-themelight.png" alt="OrbMetrics" width="160" style="display:block;margin:0 auto;border:0;width:160px;max-width:100%;height:auto">
          </td>
        </tr>
        <tr>
          <td bgcolor="#ffffff" style="background-color:#ffffff;padding:32px 28px">
            <h2 style="margin:0 0 8px;font-size:20px;color:#0f0f0f">Você foi convidado!</h2>
            <p style="margin:0 0 24px;color:#374151">Você recebeu um convite para acessar o OrbMetrics. Clique no botão abaixo para aceitar e criar sua conta.</p>
            <div style="text-align:center;margin:0 0 24px">
              <a href="${inviteLink}"
                 style="display:inline-block;background-color:#0f0f0f;color:#ffffff;text-decoration:none;
                        font-weight:600;font-size:15px;padding:14px 32px;border-radius:8px">
                Aceitar convite
              </a>
            </div>
            <p style="margin:0;color:#6b7280;font-size:13px;line-height:1.6">
              Este link expira em 48 horas. Caso não reconheça este convite, ignore este e-mail.
            </p>
          </td>
        </tr>
        <tr>
          <td bgcolor="#ffffff" style="background-color:#ffffff;padding:0 28px 24px;border-top:1px solid #f0f0f0;border-radius:0 0 12px 12px">
            <p style="margin:16px 0 0;color:#9ca3af;font-size:12px;text-align:center;line-height:1.5">
              Este é um e-mail automático — por favor, não responda a esta mensagem.<br>
              OrbMetrics · <a href="https://orbmetrics.example" style="color:#9ca3af;text-decoration:none">orbmetrics.example</a>
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
    );
  }

  async validateInvite(token: string): Promise<MemberInvite> {
    if (!token || token.length > 128) {
      throw new NotFoundException("Convite inválido ou expirado");
    }
    const invite = await this.memberInviteRepository.findByTokenHash(
      this.hashInviteToken(token),
    );
    if (!invite || invite.expiresAt < new Date()) {
      throw new NotFoundException("Convite inválido ou expirado");
    }
    return invite;
  }

  async acceptInvite(
    token: string,
    data: { name: string; phoneNumber?: string | null },
  ): Promise<{
    user: User;
    ownerId: string;
    isNewUser: boolean;
  }> {
    if (!token || token.length > 128) {
      throw new NotFoundException("Convite inválido ou expirado");
    }
    const result = await this.memberInviteRepository.accept({
      tokenHash: this.hashInviteToken(token),
      name: data.name,
      phoneNumber: normalizePhoneNumber(data.phoneNumber),
    });
    if (result.status === "invalid") {
      throw new NotFoundException("Convite inválido ou expirado");
    }
    if (result.status === "role_not_owned") {
      throw new NotFoundException("Função não encontrada");
    }
    if (result.status === "account_exists") {
      throw new ConflictException(
        "Esta conta já existe e não pode entrar em outra equipe",
      );
    }
    return {
      user: result.user,
      ownerId: result.ownerId,
      isNewUser: result.isNewUser,
    };
  }

  async cancelInvite(inviteId: string, ownerId: string): Promise<void> {
    const invite = await this.memberInviteRepository.findById(inviteId);
    if (!invite) throw new NotFoundException("Convite não encontrado");
    if (invite.ownerId !== ownerId)
      throw new ForbiddenException("Acesso negado");
    await this.memberInviteRepository.delete(inviteId);
  }

  async setMemberActive(
    memberId: string,
    ownerId: string,
    isActive: boolean,
  ): Promise<Member> {
    const member = await this.memberRepository.findById(memberId);
    if (!member) throw new NotFoundException("Membro não encontrado");
    if (member.ownerId !== ownerId)
      throw new ForbiddenException("Acesso negado");
    return this.memberRepository.setActive(memberId, isActive);
  }

  async removeMember(memberId: string, ownerId: string): Promise<void> {
    const member = await this.memberRepository.findById(memberId);
    if (!member) throw new NotFoundException("Membro não encontrado");
    if (member.ownerId !== ownerId)
      throw new ForbiddenException("Acesso negado");
    await this.memberRepository.softDelete(memberId);
  }

  findAllMembers(ownerId: string): Promise<Member[]> {
    return this.memberRepository.findAllByOwnerId(ownerId);
  }

  findAllInvites(ownerId: string): Promise<MemberInvite[]> {
    return this.memberInviteRepository.findAllByOwnerId(ownerId);
  }

  private hashInviteToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }
}
