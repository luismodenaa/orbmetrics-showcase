import { IsEnum, IsInt, IsOptional, IsString, Min } from "class-validator";
import { Transform, Type } from "class-transformer";
import { SupportTicketReason, SupportTicketStatus } from "@prisma/client";

export class ListTicketsAdminDto {
  @IsEnum(SupportTicketStatus)
  @IsOptional()
  status?: SupportTicketStatus;

  @IsEnum(SupportTicketReason)
  @IsOptional()
  reason?: SupportTicketReason;

  @IsString()
  @IsOptional()
  userId?: string;

  @IsString()
  @IsOptional()
  assignedAdminId?: string;

  @IsString()
  @IsOptional()
  dateFrom?: string;

  @IsString()
  @IsOptional()
  dateTo?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  limit?: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @IsOptional()
  offset?: number;

  @Transform(({ value }) => value === "true" || value === true)
  @IsOptional()
  unassigned?: boolean;
}
