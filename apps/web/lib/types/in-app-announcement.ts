export type InAppAnnouncement = {
  id: string;
  eyebrow: string | null;
  title: string;
  bodyHtml: string;
  imageUrl: string | null;
  primaryButtonLabel: string | null;
  primaryButtonUrl: string | null;
  secondaryButtonLabel: string | null;
  secondaryButtonUrl: string | null;
};

export type InAppAnnouncementInteraction =
  | "displayed"
  | "dismissed"
  | "primary_clicked"
  | "secondary_clicked";
