import { IsEnum, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { SupportTicketReason } from "@prisma/client";

export class CreateTicketDto {
  @IsEnum(SupportTicketReason)
  reason: SupportTicketReason;

  @IsString()
  @MaxLength(80)
  @IsOptional()
  subject?: string;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  description: string;
}
