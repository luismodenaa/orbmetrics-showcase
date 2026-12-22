import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from "@nestjs/common";
import { UsersRepository } from "./users.repository";
import {
  IUsersService,
  CreateUserData,
  NotificationPreferencesResponse,
  SalesDigestPreferencesResponse,
} from "./interfaces/i-users.service";
import type {
  TrialRegistrationData,
  UpdateUserData,
  UserWithAccounts,
} from "./interfaces/i-users.repository";
import type { UpdateNotificationPreferencesDto } from "./dto/update-notification-preferences.dto";
import type { UpdateSalesDigestDto } from "./dto/update-sales-digest.dto";
import type { User } from "@prisma/client";
import { Prisma, SystemRole } from "@prisma/client";
import {
  AuthChallengeService,
  NotificationService,
  SALES_DIGEST_EVENING_DEFAULT,
  SALES_DIGEST_MORNING_DEFAULT,
  TrustedDeviceService,
  UserPreferencesRepository,
  normalizeEmail,
  normalizeSalesDigestEveningLocalTime,
  normalizeSalesDigestMorningLocalTime,
} from "@orbmetrics/core";

function buildEmailWrapper(content: string): string {
  return `<!DOCTYPE html>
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
            ${content}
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
</html>`;
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>'"]/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "'": "&#39;",
        '"': "&quot;",
      })[character] ?? character,
  );
}

function buildEmailChangeHtml(name: string, newEmail: string, code: string): string {
  return buildEmailWrapper(`
    <h2 style="margin:0 0 8px;font-size:20px;color:#0f0f0f">Confirmação de alteração de e-mail</h2>
    <p style="margin:0 0 16px;color:#374151">Olá, <strong>${escapeHtml(name)}</strong>!</p>
    <p style="margin:0 0 8px;color:#374151">Recebemos uma solicitação para alterar o e-mail da sua conta para:</p>
    <p style="margin:0 0 24px;font-weight:600;color:#0f0f0f">${escapeHtml(newEmail)}</p>
    <p style="margin:0 0 16px;color:#374151">Use o código abaixo para confirmar a alteração:</p>
    <div style="font-size:34px;font-weight:700;letter-spacing:10px;text-align:center;
                padding:20px;background:#f4f4f5;border-radius:10px;margin:0 0 24px;color:#0f0f0f">
      ${code}
    </div>
    <p style="margin:0;color:#6b7280;font-size:13px;line-height:1.6">
      O código expira em 10 minutos. Se você não solicitou esta alteração, ignore este e-mail — seu e-mail permanece o mesmo.
    </p>
  `);
}

function buildCurrentEmailConfirmationHtml(
  name: string,
  newEmail: string,
  code: string,
): string {
  return buildEmailWrapper(`
    <h2 style="margin:0 0 8px;font-size:20px;color:#0f0f0f">Confirme que é você</h2>
    <p style="margin:0 0 16px;color:#374151">Olá, <strong>${escapeHtml(name)}</strong>!</p>
    <p style="margin:0 0 8px;color:#374151">Recebemos uma solicitação para alterar o e-mail da sua conta para:</p>
    <p style="margin:0 0 24px;font-weight:600;color:#0f0f0f">${escapeHtml(newEmail)}</p>
    <p style="margin:0 0 16px;color:#374151">Use o código abaixo para confirmar esta solicitação:</p>
    <div style="font-size:34px;font-weight:700;letter-spacing:10px;text-align:center;
                padding:20px;background:#f4f4f5;border-radius:10px;margin:0 0 24px;color:#0f0f0f">
      ${code}
    </div>
    <p style="margin:0;color:#6b7280;font-size:13px;line-height:1.6">
      O código expira em 10 minutos. Se você não solicitou esta alteração, ignore este e-mail.
    </p>
  `);
}

function normalizePhoneNumber(phoneNumber?: string | null): string | null | undefined {
  if (phoneNumber === undefined) return undefined;
  if (!phoneNumber) return null;
  const trimmed = phoneNumber.trim();
  if (!trimmed) return null;
  const hasLeadingPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;
  return `${hasLeadingPlus ? "+" : ""}${digits}`;
}

@Injectable()
export class UsersService implements IUsersService {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly userPreferencesRepository: UserPreferencesRepository,
    private readonly authChallengeService: AuthChallengeService,
    private readonly notificationService: NotificationService,
    private readonly trustedDeviceService: TrustedDeviceService,
  ) {}

  findById(id: string): Promise<User | null> {
    return this.usersRepository.findById(id);
  }

  findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findByEmail(email);
  }

  create(data: CreateUserData): Promise<User> {
    return this.usersRepository.create({
      ...data,
      phoneNumber: normalizePhoneNumber(data.phoneNumber),
    });
  }

  createWithTrial(
    data: CreateUserData,
    trial: TrialRegistrationData,
  ): Promise<User> {
    return this.usersRepository.createWithTrial(
      {
        ...data,
        phoneNumber: normalizePhoneNumber(data.phoneNumber),
      },
      trial,
    );
  }

  async updateProfile(
    id: string,
    name: string,
    phoneNumber?: string | null,
  ): Promise<Omit<User, "password">> {
    const user = await this.usersRepository.update(id, {
      name,
      phoneNumber: normalizePhoneNumber(phoneNumber),
    });
    const { password: _, ...result } = user;
    return result;
  }

  findMany(filters: {
    search?: string;
    role?: SystemRole;
    hasMarketplace?: boolean;
    page: number;
    pageSize: number;
  }): Promise<{ users: UserWithAccounts[]; total: number }> {
    return this.usersRepository.findMany(filters);
  }

  updateRole(id: string, role: SystemRole): Promise<User> {
    return this.usersRepository.updateRole(id, role);
  }

  markEmailVerified(id: string): Promise<User> {
    return this.usersRepository.markEmailVerified(id);
  }

  async overwriteUnverifiedWithTrial(
    id: string,
    name: string,
    trial: TrialRegistrationData,
    phoneNumber?: string | null,
    timezone?: string,
  ): Promise<User> {
    return this.usersRepository.overwriteUnverifiedWithTrial(
      id,
      {
        name,
        phoneNumber: normalizePhoneNumber(phoneNumber),
        timezone,
      },
      trial,
    );
  }

  async requestEmailChange(
    id: string,
    newEmail: string,
  ): Promise<void> {
    const user = await this.usersRepository.findById(id);
    if (!user) throw new NotFoundException("Usuário não encontrado");

    const normalizedNewEmail = normalizeEmail(newEmail);

    if (normalizedNewEmail === normalizeEmail(user.email)) {
      throw new ConflictException("O novo e-mail deve ser diferente do atual");
    }

    const existing = await this.usersRepository.findByEmail(normalizedNewEmail);
    if (existing) throw new ConflictException("E-mail já cadastrado");

    const code = await this.authChallengeService.createChallenge(
      id,
      "EMAIL_CHANGE_CURRENT",
      { targetEmail: normalizedNewEmail },
    );

    await this.notificationService.sendSensitiveEmailStrict(
      user.email,
      "Confirme a solicitação de alteração de e-mail — OrbMetrics",
      buildCurrentEmailConfirmationHtml(user.name, normalizedNewEmail, code),
    );
  }

  async confirmCurrentEmailForChange(id: string, code: string): Promise<void> {
    const user = await this.usersRepository.findById(id);
    if (!user) throw new NotFoundException("Usuário não encontrado");

    const challenge = await this.authChallengeService.verifyChallenge(
      id,
      "EMAIL_CHANGE_CURRENT",
      code,
    );
    if (!challenge.targetEmail) {
      throw new ConflictException("Nenhuma alteração de e-mail pendente");
    }

    const existing = await this.usersRepository.findByEmail(challenge.targetEmail);
    if (existing && existing.id !== id) {
      throw new ConflictException("E-mail já cadastrado");
    }

    const nextCode = await this.authChallengeService.createChallenge(
      id,
      "EMAIL_CHANGE",
      { targetEmail: challenge.targetEmail },
    );
    await this.notificationService.sendSensitiveEmailStrict(
      challenge.targetEmail,
      "Confirme o novo e-mail no OrbMetrics",
      buildEmailChangeHtml(user.name, challenge.targetEmail, nextCode),
    );
  }

  async confirmEmailChange(id: string, code: string): Promise<void> {
    const user = await this.usersRepository.findById(id);
    if (!user) throw new NotFoundException("Usuário não encontrado");

    const challenge = await this.authChallengeService.verifyChallenge(
      id,
      "EMAIL_CHANGE",
      code,
    );

    if (!challenge.targetEmail) {
      throw new ConflictException("Nenhuma alteração de e-mail pendente");
    }

    try {
      await this.usersRepository.update(id, {
        email: challenge.targetEmail,
        normalizedEmail: normalizeEmail(challenge.targetEmail),
        pendingEmail: null,
        emailVerifiedAt: new Date(),
      });
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("E-mail já cadastrado");
      }

      throw error;
    }

    await this.trustedDeviceService.revokeAllByUserId(id);
    await this.usersRepository.revokeAuthSessionsByUserId(id);
  }

  async getSalesDigestPreferences(
    userId: string,
  ): Promise<SalesDigestPreferencesResponse> {
    const user = await this.usersRepository.findById(userId);
    if (!user) throw new NotFoundException("Usuário não encontrado");

    const prefs =
      await this.userPreferencesRepository.findSalesDigestPreferencesByUserId(userId);

    if (!prefs) {
      return {
        salesDigestMorningEnabled: true,
        salesDigestEveningEnabled: true,
        salesDigestMorningLocalTime: SALES_DIGEST_MORNING_DEFAULT,
        salesDigestEveningLocalTime: SALES_DIGEST_EVENING_DEFAULT,
        salesDigestMorningEmailEnabled: true,
        salesDigestMorningPushEnabled: true,
        salesDigestEveningEmailEnabled: true,
        salesDigestEveningPushEnabled: true,
      };
    }

    return {
      salesDigestMorningEnabled: prefs.salesDigestMorningEnabled,
      salesDigestEveningEnabled: prefs.salesDigestEveningEnabled,
      salesDigestMorningLocalTime: normalizeSalesDigestMorningLocalTime(
        prefs.salesDigestMorningLocalTime,
      ),
      salesDigestEveningLocalTime: normalizeSalesDigestEveningLocalTime(
        prefs.salesDigestEveningLocalTime,
      ),
      salesDigestMorningEmailEnabled: prefs.salesDigestMorningEmailEnabled,
      salesDigestMorningPushEnabled: prefs.salesDigestMorningPushEnabled,
      salesDigestEveningEmailEnabled: prefs.salesDigestEveningEmailEnabled,
      salesDigestEveningPushEnabled: prefs.salesDigestEveningPushEnabled,
    };
  }

  async updateSalesDigestPreferences(
    userId: string,
    dto: UpdateSalesDigestDto,
  ): Promise<SalesDigestPreferencesResponse> {
    const existing = await this.usersRepository.findById(userId);
    if (!existing) throw new NotFoundException("Usuário não encontrado");
    const current =
      await this.userPreferencesRepository.findSalesDigestPreferencesByUserId(
        userId,
      );

    const morningEnabled =
      dto.salesDigestMorningEnabled ??
      current?.salesDigestMorningEnabled ??
      true;
    const morningEmailEnabled =
      dto.salesDigestMorningEmailEnabled ??
      current?.salesDigestMorningEmailEnabled ??
      true;
    const morningPushEnabled =
      dto.salesDigestMorningPushEnabled ??
      current?.salesDigestMorningPushEnabled ??
      true;
    const eveningEnabled =
      dto.salesDigestEveningEnabled ??
      current?.salesDigestEveningEnabled ??
      true;
    const eveningEmailEnabled =
      dto.salesDigestEveningEmailEnabled ??
      current?.salesDigestEveningEmailEnabled ??
      true;
    const eveningPushEnabled =
      dto.salesDigestEveningPushEnabled ??
      current?.salesDigestEveningPushEnabled ??
      true;
    if (morningEnabled && !morningEmailEnabled && !morningPushEnabled) {
      throw new BadRequestException(
        "Escolha ao menos um canal para o resumo da manhã",
      );
    }
    if (eveningEnabled && !eveningEmailEnabled && !eveningPushEnabled) {
      throw new BadRequestException(
        "Escolha ao menos um canal para o resumo da noite",
      );
    }

    const patch: Partial<{
      salesDigestMorningEnabled: boolean;
      salesDigestEveningEnabled: boolean;
      salesDigestMorningLocalTime: string;
      salesDigestEveningLocalTime: string;
      salesDigestMorningEmailEnabled: boolean;
      salesDigestMorningPushEnabled: boolean;
      salesDigestEveningEmailEnabled: boolean;
      salesDigestEveningPushEnabled: boolean;
    }> = {};

    if (dto.salesDigestMorningEnabled !== undefined) {
      patch.salesDigestMorningEnabled = dto.salesDigestMorningEnabled;
    }
    if (dto.salesDigestEveningEnabled !== undefined) {
      patch.salesDigestEveningEnabled = dto.salesDigestEveningEnabled;
    }
    if (dto.salesDigestMorningEmailEnabled !== undefined) {
      patch.salesDigestMorningEmailEnabled = dto.salesDigestMorningEmailEnabled;
    }
    if (dto.salesDigestMorningPushEnabled !== undefined) {
      patch.salesDigestMorningPushEnabled = dto.salesDigestMorningPushEnabled;
    }
    if (dto.salesDigestEveningEmailEnabled !== undefined) {
      patch.salesDigestEveningEmailEnabled = dto.salesDigestEveningEmailEnabled;
    }
    if (dto.salesDigestEveningPushEnabled !== undefined) {
      patch.salesDigestEveningPushEnabled = dto.salesDigestEveningPushEnabled;
    }
    if (dto.salesDigestMorningLocalTime !== undefined) {
      patch.salesDigestMorningLocalTime = dto.salesDigestMorningLocalTime;
    }
    if (dto.salesDigestEveningLocalTime !== undefined) {
      patch.salesDigestEveningLocalTime = dto.salesDigestEveningLocalTime;
    }

    if (Object.keys(patch).length > 0) {
      await this.userPreferencesRepository.upsertSalesDigestPreferences(userId, patch);
    }

    return this.getSalesDigestPreferences(userId);
  }

  async getNotificationPreferences(
    userId: string,
  ): Promise<NotificationPreferencesResponse> {
    const user = await this.usersRepository.findById(userId);
    if (!user) throw new NotFoundException("Usuário não encontrado");

    const prefs =
      await this.userPreferencesRepository.findNotificationPreferencesByUserId(
        userId,
      );

    return {
      promotionInviteNotificationsEnabled:
        prefs?.promotionInviteNotificationsEnabled ?? true,
      salePushNotificationsEnabled:
        prefs?.salePushNotificationsEnabled ?? true,
      saleNotificationValue:
        prefs?.saleNotificationValue ?? "GROSS_AMOUNT",
      notificationTone: prefs?.notificationTone ?? "SERIOUS",
    };
  }

  async updateNotificationPreferences(
    userId: string,
    dto: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferencesResponse> {
    const existing = await this.usersRepository.findById(userId);
    if (!existing) throw new NotFoundException("Usuário não encontrado");

    const patch: Partial<NotificationPreferencesResponse> = {};
    if (dto.promotionInviteNotificationsEnabled !== undefined) {
      patch.promotionInviteNotificationsEnabled =
        dto.promotionInviteNotificationsEnabled;
    }
    if (dto.salePushNotificationsEnabled !== undefined) {
      patch.salePushNotificationsEnabled = dto.salePushNotificationsEnabled;
    }
    if (dto.saleNotificationValue !== undefined) {
      patch.saleNotificationValue = dto.saleNotificationValue;
    }
    if (dto.notificationTone !== undefined) {
      patch.notificationTone = dto.notificationTone;
    }

    if (Object.keys(patch).length > 0) {
      await this.userPreferencesRepository.upsertNotificationPreferences(
        userId,
        patch,
      );
    }

    return this.getNotificationPreferences(userId);
  }
}
