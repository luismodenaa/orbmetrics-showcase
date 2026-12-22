import { NotificationTone, SaleNotificationValue } from "@prisma/client";
import { IsBoolean, IsEnum, IsOptional } from "class-validator";

export class UpdateNotificationPreferencesDto {
  @IsOptional()
  @IsBoolean()
  promotionInviteNotificationsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  salePushNotificationsEnabled?: boolean;

  @IsOptional()
  @IsEnum(SaleNotificationValue)
  saleNotificationValue?: SaleNotificationValue;

  @IsOptional()
  @IsEnum(NotificationTone)
  notificationTone?: NotificationTone;
}
