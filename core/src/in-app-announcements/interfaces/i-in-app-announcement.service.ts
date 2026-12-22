import type { InAppAnnouncementStatus } from "@prisma/client";
import type {
  InAppAnnouncementContentInput,
  InAppAnnouncementInteraction,
  InAppAnnouncementUserView,
  InAppAnnouncementView,
} from "../in-app-announcement.types";

export interface IInAppAnnouncementService {
  listForAdmin(): Promise<InAppAnnouncementView[]>;
  create(adminId: string, input: InAppAnnouncementContentInput): Promise<InAppAnnouncementView>;
  update(id: string, input: InAppAnnouncementContentInput): Promise<InAppAnnouncementView>;
  changeStatus(id: string, status: InAppAnnouncementStatus): Promise<InAppAnnouncementView>;
  getNextForUser(userId: string): Promise<InAppAnnouncementUserView | null>;
  recordInteraction(
    id: string,
    userId: string,
    interaction: InAppAnnouncementInteraction,
  ): Promise<void>;
  sanitizePreview(bodyHtml: string): string;
}
