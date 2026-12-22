import { IsString, IsNotEmpty, Matches, MaxLength } from "class-validator";

export class CreateCampaignDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  /**
   * Formato local sem timezone: "2026-06-01T00:00:00"
   * O ML interpreta sempre como início do dia no timezone local do seller.
   */
  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, {
    message: "startDate deve estar no formato local: YYYY-MM-DDTHH:mm:ss",
  })
  startDate!: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, {
    message: "finishDate deve estar no formato local: YYYY-MM-DDTHH:mm:ss",
  })
  finishDate!: string;
}
