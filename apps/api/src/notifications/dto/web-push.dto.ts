import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import {
  PwaDisplayMode,
  PwaPlatform,
  WebPushPermission,
} from "@prisma/client";

export class WebPushInstallationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  installationId: string;

  @IsEnum(PwaDisplayMode)
  displayMode: PwaDisplayMode;

  @IsEnum(PwaPlatform)
  platform: PwaPlatform;

  @IsEnum(WebPushPermission)
  pushPermission: WebPushPermission;
}

export class WebPushSubscriptionKeysDto {
  @IsString()
  @MinLength(32)
  @MaxLength(512)
  p256dh: string;

  @IsString()
  @MinLength(8)
  @MaxLength(256)
  auth: string;
}

export class WebPushSubscribeDto extends WebPushInstallationDto {
  @IsUrl({ protocols: ["https"], require_protocol: true })
  @MaxLength(4096)
  endpoint: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(8_640_000_000_000_000)
  expirationTime?: number | null;

  @ValidateNested()
  @Type(() => WebPushSubscriptionKeysDto)
  keys: WebPushSubscriptionKeysDto;
}

export class WebPushUnsubscribeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  installationId: string;
}
