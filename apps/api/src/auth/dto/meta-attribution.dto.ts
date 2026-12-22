import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

export class MetaAttributionDto {
  @IsOptional()
  @IsBoolean()
  metaMarketingDisabled?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(16)
  @MaxLength(128)
  @Matches(/^[a-zA-Z0-9_-]+$/)
  metaSubjectId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  @Matches(/^fb\.\d+\.\d{13}\.[A-Za-z0-9._-]{1,450}$/)
  metaFbp?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  @Matches(/^fb\.\d+\.\d{13}\.[A-Za-z0-9._-]{1,450}$/)
  metaFbc?: string;
}
