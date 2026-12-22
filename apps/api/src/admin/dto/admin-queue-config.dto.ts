import {
  ArrayMaxSize,
  IsBoolean,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Min,
} from "class-validator";

export class UpdateQueueConfigDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  concurrency?: number;
}

export interface QueueConfigDto {
  queueName: string;
  concurrency: number;
  intervalValue: number | null;
  intervalUnit: string | null;
  updatedAt: Date;
}

export class UpdateSchedulerConfigDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  patterns?: string[];
}

export class VisitsBackfillDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateFrom!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateTo!: string;

  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;

  @IsOptional()
  @IsBoolean()
  includeSyncing?: boolean;
}

export class ShopeeAdsBackfillDto {
  @IsString()
  marketplaceAccountId!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateFrom!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateTo!: string;
}
