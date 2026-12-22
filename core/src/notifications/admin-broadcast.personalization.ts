export const ADMIN_BROADCAST_PLACEHOLDERS = [
  "{{nome}}",
  "{{name}}",
  "{{primeiro_nome}}",
  "{{first_name}}",
  "{{email}}",
] as const;

const PREVIEW_SAMPLE = {
  name: "Maria Silva",
  email: "maria@exemplo.com",
} as const;

export type BroadcastPersonalizationRecipient = {
  name?: string | null;
  email?: string;
};

export function personalizeBroadcastHtml(
  html: string,
  recipient: BroadcastPersonalizationRecipient,
): string {
  const fullName = recipient.name?.trim() ?? "";
  const firstName = fullName.split(/\s+/).filter(Boolean)[0] ?? "";
  const email = recipient.email?.trim() ?? "";

  const nome = fullName || "você";
  const primeiroNome = firstName || "você";

  return html
    .replace(/\{\{\s*nome\s*\}\}/gi, nome)
    .replace(/\{\{\s*name\s*\}\}/gi, nome)
    .replace(/\{\{\s*primeiro_nome\s*\}\}/gi, primeiroNome)
    .replace(/\{\{\s*first_name\s*\}\}/gi, primeiroNome)
    .replace(/\{\{\s*email\s*\}\}/gi, email);
}

export function previewBroadcastPersonalizationSample(
  recipient?: BroadcastPersonalizationRecipient | null,
): { name: string; email: string } {
  if (recipient?.name?.trim() || recipient?.email?.trim()) {
    return {
      name: recipient.name?.trim() || PREVIEW_SAMPLE.name,
      email: recipient.email?.trim() || PREVIEW_SAMPLE.email,
    };
  }
  return { ...PREVIEW_SAMPLE };
}
