import { IsInt, IsOptional, IsString } from "class-validator";

export class ConfirmAttachmentDto {
  @IsString()
  ticketId: string;

  @IsString()
  @IsOptional()
  messageId?: string;

  @IsString()
  storageKey: string;

  @IsString()
  fileName: string;

  @IsString()
  contentType: string;

  @IsInt()
  sizeBytes: number;
}
