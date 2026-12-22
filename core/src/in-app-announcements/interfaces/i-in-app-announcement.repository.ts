import type { InAppAnnouncement, InAppAnnouncementStatus } from "@prisma/client";
import type {
  InAppAnnouncementContentInput,
  InAppAnnouncementInteraction,
  InAppAnnouncementView,
} from "../in-app-announcement.types";

export interface IInAppAnnouncementRepository {
  listForAdmin(): Promise<InAppAnnouncementView[]>;
  findById(id: string): Promise<InAppAnnouncement | null>;
  create(
    adminId: string,
    input: InAppAnnouncementContentInput,
  ): Promise<InAppAnnouncement>;
  update(
    id: string,
    input: InAppAnnouncementContentInput,
  ): Promise<InAppAnnouncement>;
  updateStatus(
    id: string,
    status: InAppAnnouncementStatus,
    publishedAt?: Date,
  ): Promise<InAppAnnouncement>;
  findNextForUser(userId: string, now: Date): Promise<InAppAnnouncement | null>;
  isEligibleForUser(id: string, userId: string, now: Date): Promise<boolean>;
  recordInteraction(
    id: string,
    userId: string,
    interaction: InAppAnnouncementInteraction,
    at: Date,
  ): Promise<void>;
  findExistingUserIds(userIds: string[]): Promise<string[]>;
}
