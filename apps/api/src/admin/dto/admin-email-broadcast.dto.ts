import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MinLength,
  ValidateIf,
} from "class-validator";

export class AdminEmailPreviewDto {
  @IsOptional()
  @IsString()
  subject?: string;

  @IsString()
  @MinLength(1)
  bodyHtml!: string;

  @IsOptional()
  @IsBoolean()
  useBrandedLayout?: boolean;

  @IsOptional()
  @IsIn(["noreply", "suporte", "contato"])
  sender?: "noreply" | "suporte" | "contato";

  @IsOptional()
  @IsIn(["noreply", "suporte", "contato"])
  replyTo?: "noreply" | "suporte" | "contato";

  @IsOptional()
  @IsIn(["all", "selected"])
  recipientMode?: "all" | "selected";

  @ValidateIf((dto: AdminEmailPreviewDto) => dto.recipientMode === "selected")
  @IsArray()
  @ArrayMaxSize(5_000)
  @IsString({ each: true })
  userIds?: string[];
}

export class AdminEmailSendDto extends AdminEmailPreviewDto {
  @IsString()
  @MinLength(1)
  declare subject: string;

  @IsIn(["all", "selected"])
  declare recipientMode: "all" | "selected";

}
