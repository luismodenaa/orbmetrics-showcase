import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { NotificationService } from "../notifications/notification.service";
import type {
  AdminWebPushUsersPage,
  ManualWebPushInput,
  ManualWebPushResult,
} from "./web-push.types";
import { normalizeWebPushActionUrl } from "./web-push-payload";
import { WebPushRepository } from "./web-push.repository";
import type { IAdminWebPushService } from "./interfaces/i-admin-web-push.service";

const REQUEST_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class AdminWebPushService implements IAdminWebPushService {
  private readonly logger = new Logger(AdminWebPushService.name);

  constructor(
    private readonly repository: WebPushRepository,
    private readonly notificationService: NotificationService,
  ) {}

  listUsers(input: {
    search?: string;
    pushEligible?: boolean;
    pwaDetected?: boolean;
    page: number;
    pageSize: number;
  }): Promise<AdminWebPushUsersPage> {
    return this.repository.listAdminUsers(input);
  }

  async sendManual(
    adminId: string,
    input: ManualWebPushInput,
  ): Promise<ManualWebPushResult> {
    const uniqueUserIds = [...new Set(input.userIds)];
    const title = input.title.trim();
    const body = input.body.trim();
    if (
      !title ||
      title.length > 80 ||
      !body ||
      body.length > 240 ||
      uniqueUserIds.length === 0 ||
      uniqueUserIds.length > 200 ||
      !REQUEST_ID_PATTERN.test(input.requestId)
    ) {
      throw new BadRequestException("Conteúdo ou destinatários inválidos");
    }
    const existingUserIds =
      await this.repository.findExistingUserIds(uniqueUserIds);
    if (existingUserIds.length !== uniqueUserIds.length) {
      throw new BadRequestException(
        "Um ou mais destinatários não existem ou não são usuários elegíveis",
      );
    }

    const actionUrl = normalizeWebPushActionUrl(
      input.actionUrl || "/dashboard",
    );
    let notificationsCreated = 0;
    for (let offset = 0; offset < existingUserIds.length; offset += 10) {
      const batch = existingUserIds.slice(offset, offset + 10);
      const created = await Promise.all(
        batch.map((userId) =>
          this.notificationService.createOnce(
            userId,
            "ADMIN_ANNOUNCEMENT",
            title,
            body,
            `admin-announcement:${input.requestId}:${userId}`,
            { actionUrl, requestId: input.requestId },
          ),
        ),
      );
      notificationsCreated += created.filter(Boolean).length;
    }

    const pushEligible =
      await this.repository.countPushEligibleUsers(existingUserIds);
    this.logger.log(
      `Notificação manual registrada (broadcast=${input.requestId}, admin=${adminId}, recipients=${existingUserIds.length}, pushEligible=${pushEligible})`,
    );
    return {
      requestId: input.requestId,
      requested: existingUserIds.length,
      notificationsCreated,
      duplicates: existingUserIds.length - notificationsCreated,
      pushEligible,
      notPushEligible: existingUserIds.length - pushEligible,
    };
  }
}
