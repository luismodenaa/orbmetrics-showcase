import { wrapOrbmetricsEmail } from "../notifications/email-layout.builder";

const SHOPEE_SELLER_CENTER_URL = "https://shopee.com.br/seller/login";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function buildShopeeSellerRegistrationRequiredEmail(input: {
  userName: string;
  sellerName: string | null;
}): { subject: string; html: string } {
  const frontendUrl = (process.env.FRONTEND_URL ?? "https://orbmetrics.example").replace(
    /\/+$/,
    "",
  );
  const accountLabel = escapeHtml(input.sellerName ?? "sua loja Shopee");
  const firstName = escapeHtml(input.userName.trim().split(/\s+/)[0] || "Olá");

  const innerHtml = `
    <h1 style="margin:0 0 12px;color:#111827;font-size:22px;line-height:1.3;font-weight:700">
      A Shopee precisa de uma etapa para liberar sua sincronização
    </h1>
    <p style="margin:0 0 16px;color:#374151;font-size:15px;line-height:1.6">
      Olá, ${firstName}. A conta <strong>${accountLabel}</strong> continua conectada à OrbMetrics, mas a Shopee ainda não liberou o acesso aos dados de pedidos e anúncios.
    </p>
    <div style="margin:0 0 20px;padding:16px;border:1px solid #f59e0b;background:#fffbeb;border-radius:10px">
      <p style="margin:0 0 8px;color:#92400e;font-size:14px;font-weight:700">
        Finalize o Cadastro do Vendedor
      </p>
      <p style="margin:0;color:#78350f;font-size:13px;line-height:1.55">
        Acesse a Central do Vendedor da Shopee, conclua as informações solicitadas e depois volte à OrbMetrics para validar a liberação.
      </p>
    </div>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px">
      <tr>
        <td style="padding:0 8px 8px 0">
          <a href="${SHOPEE_SELLER_CENTER_URL}" style="display:inline-block;padding:11px 16px;border-radius:8px;background:#6366f1;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600">
            Abrir Central do Vendedor
          </a>
        </td>
        <td style="padding:0 0 8px">
          <a href="${frontendUrl}/dashboard/marketplaces" style="display:inline-block;padding:10px 16px;border-radius:8px;border:1px solid #d1d5db;color:#374151;text-decoration:none;font-size:14px;font-weight:600">
            Voltar à OrbMetrics
          </a>
        </td>
      </tr>
    </table>
    <p style="margin:0;color:#6b7280;font-size:13px;line-height:1.55">
      Sua autorização OAuth permanece salva. As sincronizações serão retomadas pelas rotinas normais depois que você confirmar a liberação na OrbMetrics.
    </p>`;

  return {
    subject: "A Shopee precisa de uma etapa para liberar sua sincronização",
    html: wrapOrbmetricsEmail(innerHtml),
  };
}

export { SHOPEE_SELLER_CENTER_URL };
