import { IsIn, IsOptional } from "class-validator";

export class ListMcpConnectionsDto {
  @IsOptional()
  @IsIn(["mine", "team"])
  scope?: "mine" | "team";
}
