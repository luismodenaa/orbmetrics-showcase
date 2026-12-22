import { IsObject, IsString, MaxLength } from "class-validator";

export class CaktoWebhookDto {
  @IsString()
  @MaxLength(64)
  event: string;

  @IsString()
  @MaxLength(255)
  secret: string;

  @IsObject()
  data: Record<string, unknown>;
}
