import { IsIn } from "class-validator";

export class ChangePaymentMethodDto {
  @IsIn(["credit_card", "pix"])
  paymentMethod!: "credit_card" | "pix";
}
