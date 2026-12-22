import { IsInt, Max, Min } from "class-validator";

export class UnlockChatDto {
  @IsInt()
  @Min(1)
  @Max(10)
  allowedMessages: number;
}
