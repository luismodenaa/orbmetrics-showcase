import { IsNotEmpty, IsString, MaxLength, MinLength } from "class-validator";

export class SearchPositioningDto {
  @IsString()
  @IsNotEmpty()
  marketplaceAccountId: string;

  @IsString()
  @MinLength(3)
  @MaxLength(80)
  q: string;
}
