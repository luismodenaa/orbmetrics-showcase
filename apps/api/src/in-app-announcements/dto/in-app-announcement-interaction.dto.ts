import { IsIn } from "class-validator";
import type { InAppAnnouncementInteraction } from "@orbmetrics/core";

const INTERACTIONS: InAppAnnouncementInteraction[] = [
  "displayed",
  "dismissed",
  "primary_clicked",
  "secondary_clicked",
];

export class InAppAnnouncementInteractionDto {
  @IsIn(INTERACTIONS)
  interaction: InAppAnnouncementInteraction;
}
