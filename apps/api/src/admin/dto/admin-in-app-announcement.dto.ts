import { Type } from "class-transformer";
import {
  InAppAnnouncementAudience,
  InAppAnnouncementStatus,
} from "@prisma/client";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDate,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

export class AdminInAppAnnouncementContentDto {
  @IsEnum(InAppAnnouncementAudience)
  audience: InAppAnnouncementAudience;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  userIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(80)
  eyebrow?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title: string;

  @IsString()
  @MinLength(1)
  @MaxLength(20_000)
  bodyHtml: string;

  @IsOptional()
  @IsString()
  @MaxLength(2_000)
  imageUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(48)
  primaryButtonLabel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2_000)
  primaryButtonUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(48)
  secondaryButtonLabel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2_000)
  secondaryButtonUrl?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  startsAt?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  endsAt?: Date;
}

export class AdminInAppAnnouncementStatusDto {
  @IsEnum(InAppAnnouncementStatus)
  status: InAppAnnouncementStatus;
}

export class AdminInAppAnnouncementPreviewDto {
  @IsString()
  @MaxLength(20_000)
  bodyHtml: string;
}
