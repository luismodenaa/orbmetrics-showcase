import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  InAppAnnouncementAudience,
  InAppAnnouncementStatus,
  type InAppAnnouncement,
} from "@prisma/client";
import sanitizeHtml = require("sanitize-html");
import type { IInAppAnnouncementService } from "./interfaces/i-in-app-announcement.service";
import { InAppAnnouncementRepository } from "./in-app-announcement.repository";
import type {
  InAppAnnouncementContentInput,
  InAppAnnouncementInteraction,
  InAppAnnouncementUserView,
  InAppAnnouncementView,
} from "./in-app-announcement.types";

@Injectable()
export class InAppAnnouncementService implements IInAppAnnouncementService {
  constructor(private readonly repository: InAppAnnouncementRepository) {}

  listForAdmin(): Promise<InAppAnnouncementView[]> {
    return this.repository.listForAdmin();
  }

  async create(
    adminId: string,
    input: InAppAnnouncementContentInput,
  ): Promise<InAppAnnouncementView> {
    const normalized = await this.normalizeInput(input);
    const created = await this.repository.create(adminId, normalized);
    return this.findAdminView(created.id);
  }

  async update(
    id: string,
    input: InAppAnnouncementContentInput,
  ): Promise<InAppAnnouncementView> {
    const current = await this.repository.findById(id);
    if (!current) throw new NotFoundException("Comunicado não encontrado");
    if (current.status === InAppAnnouncementStatus.ARCHIVED) {
      throw new BadRequestException("Comunicado arquivado não pode ser alterado");
    }
    const normalized = await this.normalizeInput(input);
    await this.repository.update(id, normalized);
    return this.findAdminView(id);
  }

  async changeStatus(
    id: string,
    status: InAppAnnouncementStatus,
  ): Promise<InAppAnnouncementView> {
    const current = await this.repository.findById(id);
    if (!current) throw new NotFoundException("Comunicado não encontrado");
    this.assertStatusTransition(current.status, status);
    await this.repository.updateStatus(
      id,
      status,
      status === InAppAnnouncementStatus.PUBLISHED
        ? (current.publishedAt ?? new Date())
        : undefined,
    );
    return this.findAdminView(id);
  }

  async getNextForUser(userId: string): Promise<InAppAnnouncementUserView | null> {
    const row = await this.repository.findNextForUser(userId, new Date());
    return row ? this.toUserView(row) : null;
  }

  async recordInteraction(
    id: string,
    userId: string,
    interaction: InAppAnnouncementInteraction,
  ): Promise<void> {
    const now = new Date();
    if (!(await this.repository.isEligibleForUser(id, userId, now))) {
      throw new NotFoundException("Comunicado não encontrado");
    }
    await this.repository.recordInteraction(id, userId, interaction, now);
  }

  sanitizePreview(bodyHtml: string): string {
    return this.sanitizeBody(bodyHtml);
  }

  private async normalizeInput(
    input: InAppAnnouncementContentInput,
  ): Promise<InAppAnnouncementContentInput> {
    const title = input.title.trim();
    const bodyHtml = this.sanitizeBody(input.bodyHtml);
    if (!title || title.length > 120 || !bodyHtml) {
      throw new BadRequestException("Título ou conteúdo inválido");
    }
    if (input.endsAt && input.startsAt && input.endsAt <= input.startsAt) {
      throw new BadRequestException("A data final deve ser posterior à inicial");
    }

    const userIds = [...new Set(input.userIds ?? [])];
    if (input.audience === InAppAnnouncementAudience.SELECTED) {
      if (userIds.length === 0 || userIds.length > 500) {
        throw new BadRequestException("Selecione entre 1 e 500 usuários");
      }
      const existing = await this.repository.findExistingUserIds(userIds);
      if (existing.length !== userIds.length) {
        throw new BadRequestException("Um ou mais usuários não existem");
      }
    }

    const primary = this.normalizeButton(
      input.primaryButtonLabel,
      input.primaryButtonUrl,
    );
    const secondary = this.normalizeButton(
      input.secondaryButtonLabel,
      input.secondaryButtonUrl,
    );
    return {
      audience: input.audience,
      userIds:
        input.audience === InAppAnnouncementAudience.SELECTED
          ? userIds
          : undefined,
      eyebrow: this.optionalText(input.eyebrow, 80),
      title,
      bodyHtml,
      imageUrl: this.normalizeOptionalUrl(input.imageUrl),
      primaryButtonLabel: primary.label,
      primaryButtonUrl: primary.url,
      secondaryButtonLabel: secondary.label,
      secondaryButtonUrl: secondary.url,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
    };
  }

  private sanitizeBody(bodyHtml: string): string {
    if (typeof bodyHtml !== "string" || bodyHtml.length > 20_000) {
      throw new BadRequestException("Conteúdo HTML inválido");
    }
    return sanitizeHtml(bodyHtml, {
      allowedTags: [
        "p",
        "br",
        "strong",
        "em",
        "ul",
        "ol",
        "li",
        "h2",
        "h3",
        "blockquote",
        "a",
      ],
      allowedAttributes: { a: ["href", "target", "rel"] },
      allowedSchemes: ["https"],
      allowProtocolRelative: false,
      transformTags: {
        a: (_tagName, attributes) => ({
          tagName: "a",
          attribs: {
            href: attributes.href ?? "#",
            target: "_blank",
            rel: "noopener noreferrer",
          },
        }),
      },
    }).trim();
  }

  private normalizeButton(
    labelValue?: string,
    urlValue?: string,
  ): { label?: string; url?: string } {
    const label = this.optionalText(labelValue, 48);
    const url = this.normalizeOptionalUrl(urlValue);
    if (Boolean(label) !== Boolean(url)) {
      throw new BadRequestException("Botão precisa de texto e URL");
    }
    return { label, url };
  }

  private normalizeOptionalUrl(value?: string): string | undefined {
    const normalized = value?.trim();
    if (!normalized) return undefined;
    if (normalized.startsWith("/") && !normalized.startsWith("//")) {
      return normalized;
    }
    try {
      const parsed = new URL(normalized);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
        throw new Error("invalid");
      }
      return parsed.toString();
    } catch {
      throw new BadRequestException("URL deve ser interna ou HTTPS");
    }
  }

  private optionalText(value: string | undefined, max: number): string | undefined {
    const normalized = value?.trim();
    if (!normalized) return undefined;
    if (normalized.length > max) {
      throw new BadRequestException("Texto acima do limite permitido");
    }
    return normalized;
  }

  private assertStatusTransition(
    current: InAppAnnouncementStatus,
    next: InAppAnnouncementStatus,
  ): void {
    const allowed: Record<InAppAnnouncementStatus, InAppAnnouncementStatus[]> = {
      DRAFT: [InAppAnnouncementStatus.PUBLISHED, InAppAnnouncementStatus.ARCHIVED],
      PUBLISHED: [InAppAnnouncementStatus.PAUSED, InAppAnnouncementStatus.ARCHIVED],
      PAUSED: [InAppAnnouncementStatus.PUBLISHED, InAppAnnouncementStatus.ARCHIVED],
      ARCHIVED: [],
    };
    if (!allowed[current].includes(next)) {
      throw new BadRequestException("Transição de status inválida");
    }
  }

  private async findAdminView(id: string): Promise<InAppAnnouncementView> {
    const view = (await this.repository.listForAdmin()).find((row) => row.id === id);
    if (!view) throw new NotFoundException("Comunicado não encontrado");
    return view;
  }

  private toUserView(row: InAppAnnouncement): InAppAnnouncementUserView {
    return {
      id: row.id,
      eyebrow: row.eyebrow,
      title: row.title,
      bodyHtml: row.bodyHtml,
      imageUrl: row.imageUrl,
      primaryButtonLabel: row.primaryButtonLabel,
      primaryButtonUrl: row.primaryButtonUrl,
      secondaryButtonLabel: row.secondaryButtonLabel,
      secondaryButtonUrl: row.secondaryButtonUrl,
    };
  }
}
