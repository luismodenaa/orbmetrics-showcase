import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { randomUUID } from "crypto";
import { Queue } from "bullmq";
import { PrismaService } from "../prisma/prisma.service";
import { SYNC_QUEUES } from "../sync/sync-queue-names";
import { wrapOrbmetricsEmail } from "./email-layout.builder";
import {
  personalizeBroadcastHtml,
  previewBroadcastPersonalizationSample,
} from "./admin-broadcast.personalization";
import type {
  AdminBroadcastJobPayload,
  AdminBroadcastPreview,
  AdminBroadcastRecipient,
  AdminBroadcastSendResult,
  AdminBroadcastSkippedRecipient,
  EnqueueAdminBroadcastInput,
  PreviewAdminBroadcastInput,
  ResolveAdminBroadcastRecipientsInput,
  RenderAdminBroadcastInput,
} from "./admin-broadcast.types";

const MAX_BROADCAST_RECIPIENTS = 5_000;

@Injectable()
export class AdminBroadcastService {
  private readonly logger = new Logger(AdminBroadcastService.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(SYNC_QUEUES.ADMIN_BROADCAST)
    private readonly broadcastQueue: Queue<AdminBroadcastJobPayload>,
  ) {}

  renderBroadcastEmail(input: RenderAdminBroadcastInput): string {
    const bodyHtml = input.bodyHtml.trim();
    if (!bodyHtml) {
      throw new BadRequestException("HTML do e-mail é obrigatório.");
    }

    if (input.useBrandedLayout === false) {
      return bodyHtml;
    }

    return wrapOrbmetricsEmail(bodyHtml);
  }

  async preview(input: PreviewAdminBroadcastInput): Promise<AdminBroadcastPreview> {
    const renderedHtml = this.renderBroadcastEmail(input);
    const sampleRecipient = await this.resolvePreviewSampleRecipient(input);
    const html = personalizeBroadcastHtml(renderedHtml, sampleRecipient);
    const personalizationSampleName =
      sampleRecipient.name?.trim() || "você";

    if (
      input.recipientMode === "selected" &&
      (!input.userIds || input.userIds.length === 0)
    ) {
      return {
        html,
        recipientCount: 0,
        skippedCount: 0,
        personalizationSampleName,
      };
    }

    const shouldCount =
      input.recipientMode === "all" ||
      (input.recipientMode === "selected" && input.userIds !== undefined);

    if (!shouldCount) {
      return {
        html,
        recipientCount: null,
        skippedCount: 0,
        personalizationSampleName,
      };
    }

    const recipients = await this.resolveRecipients({
      recipientMode: input.recipientMode as "all" | "selected",
      userIds: input.userIds,
    });

    return {
      html,
      recipientCount: recipients.recipients.length,
      skippedCount: recipients.skippedRecipients.length,
      personalizationSampleName,
    };
  }

  async enqueueSend(
    input: EnqueueAdminBroadcastInput,
    adminUserId: string,
  ): Promise<AdminBroadcastSendResult> {
    const subject = input.subject.trim();
    const sender = input.sender ?? "noreply";
    const replyTo = input.replyTo ?? sender;
    if (!subject) {
      throw new BadRequestException("Assunto do e-mail é obrigatório.");
    }

    const templateHtml = this.renderBroadcastEmail(input);
    const { recipients, skippedRecipients } = await this.resolveRecipients(input);
    if (recipients.length === 0) {
      throw new BadRequestException("Nenhum destinatário elegível encontrado.");
    }

    const broadcastId = randomUUID();
    await this.broadcastQueue.addBulk(
      recipients.map((recipient) => ({
        name: "admin_broadcast_email",
        data: {
          broadcastId,
          userId: recipient.userId,
          email: recipient.email,
          subject,
          html: personalizeBroadcastHtml(templateHtml, {
            name: recipient.name,
            email: recipient.email,
          }),
          sender,
          replyTo,
        },
        opts: {
          jobId: `${broadcastId}-${recipient.userId}`,
          attempts: 4,
          backoff: { type: "exponential", delay: 15_000 },
          removeOnComplete: true,
          removeOnFail: false,
        },
      })),
    );

    this.logger.log(
      `admin broadcast queued broadcastId=${broadcastId} adminUserId=${adminUserId} recipients=${recipients.length} skipped=${skippedRecipients.length} subject=${JSON.stringify(subject)}`,
    );

    return {
      broadcastId,
      queued: recipients.length,
      skipped: skippedRecipients.length,
      recipients,
      skippedRecipients,
    };
  }

  async resolveRecipients(
    input: ResolveAdminBroadcastRecipientsInput,
  ): Promise<{
    recipients: AdminBroadcastRecipient[];
    skippedRecipients: AdminBroadcastSkippedRecipient[];
  }> {
    if (input.recipientMode === "all") {
      const users = await this.prisma.user.findMany({
        where: {
          emailVerifiedAt: { not: null },
          email: { not: "" },
        },
        select: { id: true, email: true, name: true },
        take: MAX_BROADCAST_RECIPIENTS + 1,
        orderBy: { createdAt: "desc" },
      });

      this.assertRecipientLimit(users.length);
      return {
        recipients: users.slice(0, MAX_BROADCAST_RECIPIENTS).map((user) => ({
          userId: user.id,
          email: user.email,
          name: user.name,
        })),
        skippedRecipients: [],
      };
    }

    const uniqueUserIds = [...new Set(input.userIds ?? [])].filter(Boolean);
    if (uniqueUserIds.length === 0) {
      throw new BadRequestException("Selecione pelo menos um destinatário.");
    }
    this.assertRecipientLimit(uniqueUserIds.length);

    const users = await this.prisma.user.findMany({
      where: { id: { in: uniqueUserIds } },
      select: {
        id: true,
        email: true,
        name: true,
        emailVerifiedAt: true,
      },
    });

    const byId = new Map(users.map((user) => [user.id, user]));
    const recipients: AdminBroadcastRecipient[] = [];
    const skippedRecipients: AdminBroadcastSkippedRecipient[] = [];

    for (const userId of uniqueUserIds) {
      const user = byId.get(userId);
      if (!user) {
        skippedRecipients.push({ userId, reason: "not_found" });
        continue;
      }
      if (!user.email) {
        skippedRecipients.push({ userId, reason: "missing_email" });
        continue;
      }
      if (!user.emailVerifiedAt) {
        skippedRecipients.push({ userId, reason: "email_not_verified" });
        continue;
      }

      recipients.push({ userId: user.id, email: user.email, name: user.name });
    }

    return { recipients, skippedRecipients };
  }

  private async resolvePreviewSampleRecipient(
    input: PreviewAdminBroadcastInput,
  ): Promise<{ name: string; email: string }> {
    if (input.recipientMode === "selected" && input.userIds?.length) {
      const user = await this.prisma.user.findFirst({
        where: { id: input.userIds[0] },
        select: { name: true, email: true },
      });
      if (user) {
        return previewBroadcastPersonalizationSample(user);
      }
    }

    if (input.recipientMode === "all") {
      const user = await this.prisma.user.findFirst({
        where: {
          emailVerifiedAt: { not: null },
          email: { not: "" },
        },
        select: { name: true, email: true },
        orderBy: { createdAt: "desc" },
      });
      if (user) {
        return previewBroadcastPersonalizationSample(user);
      }
    }

    return previewBroadcastPersonalizationSample();
  }

  private assertRecipientLimit(count: number) {
    if (count > MAX_BROADCAST_RECIPIENTS) {
      throw new BadRequestException(
        `Limite de ${MAX_BROADCAST_RECIPIENTS} destinatários por envio excedido.`,
      );
    }
  }
}
