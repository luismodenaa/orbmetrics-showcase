import { redirect } from "next/navigation";

export default function ForgotPasswordPage() {
  redirect("/login?method=email");
}
