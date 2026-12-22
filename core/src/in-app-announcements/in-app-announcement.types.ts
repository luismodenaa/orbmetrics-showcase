import type {
  InAppAnnouncementAudience,
  InAppAnnouncementStatus,
} from "@prisma/client";

export type InAppAnnouncementContentInput = {
  audience: InAppAnnouncementAudience;
  userIds?: string[];
  eyebrow?: string;
  title: string;
  bodyHtml: string;
  imageUrl?: string;
  primaryButtonLabel?: string;
  primaryButtonUrl?: string;
  secondaryButtonLabel?: string;
  secondaryButtonUrl?: string;
  startsAt?: Date;
  endsAt?: Date;
};

export type InAppAnnouncementView = {
  id: string;
  status: InAppAnnouncementStatus;
  audience: InAppAnnouncementAudience;
  eyebrow: string | null;
  title: string;
  bodyHtml: string;
  imageUrl: string | null;
  primaryButtonLabel: string | null;
  primaryButtonUrl: string | null;
  secondaryButtonLabel: string | null;
  secondaryButtonUrl: string | null;
  publishedAt: Date | null;
  startsAt: Date | null;
  endsAt: Date | null;
  recipientCount: number;
  recipientUserIds: string[];
  displayedCount: number;
  dismissedCount: number;
  clickCount: number;
  createdAt: Date;
  updatedAt: Date;
};

export type InAppAnnouncementUserView = Pick<
  InAppAnnouncementView,
  | "id"
  | "eyebrow"
  | "title"
  | "bodyHtml"
  | "imageUrl"
  | "primaryButtonLabel"
  | "primaryButtonUrl"
  | "secondaryButtonLabel"
  | "secondaryButtonUrl"
>;

export type InAppAnnouncementInteraction =
  | "displayed"
  | "dismissed"
  | "primary_clicked"
  | "secondary_clicked";
