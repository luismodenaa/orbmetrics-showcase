import {
  IsBoolean,
  IsOptional,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from "class-validator";
import {
  isValidSalesDigestEveningLocalTime,
  isValidSalesDigestMorningLocalTime,
} from "@orbmetrics/core";

@ValidatorConstraint({ name: "salesDigestMorningTime", async: false })
class SalesDigestMorningTimeConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === "string" && isValidSalesDigestMorningLocalTime(value);
  }

  defaultMessage(): string {
    return "Horário da manhã deve ser entre 05:00 e 12:00 (hora cheia)";
  }
}

@ValidatorConstraint({ name: "salesDigestEveningTime", async: false })
class SalesDigestEveningTimeConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === "string" && isValidSalesDigestEveningLocalTime(value);
  }

  defaultMessage(): string {
    return "Horário da noite deve ser entre 17:00 e 23:00 (hora cheia)";
  }
}

export class UpdateSalesDigestDto {
  @IsOptional()
  @IsBoolean()
  salesDigestMorningEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  salesDigestEveningEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  salesDigestMorningEmailEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  salesDigestMorningPushEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  salesDigestEveningEmailEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  salesDigestEveningPushEnabled?: boolean;

  @IsOptional()
  @Validate(SalesDigestMorningTimeConstraint)
  salesDigestMorningLocalTime?: string;

  @IsOptional()
  @Validate(SalesDigestEveningTimeConstraint)
  salesDigestEveningLocalTime?: string;
}
