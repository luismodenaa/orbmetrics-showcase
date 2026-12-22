export type OrbmetricsEmailLayoutOptions = {
  maxWidth?: number;
  contentPadding?: string;
  footerPadding?: string;
  footerHtml?: string;
};

const DEFAULT_FOOTER_HTML = `
              Este é um e-mail da OrbMetrics.<br>
              OrbMetrics · <a href="https://orbmetrics.example" style="color:#9ca3af;text-decoration:none">orbmetrics.example</a>`;

export function wrapOrbmetricsEmail(
  innerHtml: string,
  options: OrbmetricsEmailLayoutOptions = {},
): string {
  const {
    maxWidth = 560,
    contentPadding = "28px 24px",
    footerPadding = "0 24px 24px",
    footerHtml = DEFAULT_FOOTER_HTML,
  } = options;

  return `<!DOCTYPE html>
<html lang="pt-BR" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <style>:root{color-scheme:light;supported-color-schemes:light}</style>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" bgcolor="#f4f4f5" style="background-color:#f4f4f5;padding:32px 16px">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:${maxWidth}px;border-collapse:collapse">
        <tr>
          <td bgcolor="#ffffff" style="background-color:#ffffff;padding:28px 32px;text-align:center;border-radius:12px 12px 0 0;border-bottom:1px solid #f0f0f0">
            <img src="https://orbmetrics.example/orbmetrics-themelight.png" alt="OrbMetrics" width="160" style="display:block;margin:0 auto;border:0;width:160px;max-width:100%;height:auto">
          </td>
        </tr>
        <tr>
          <td bgcolor="#ffffff" style="background-color:#ffffff;padding:${contentPadding}">
            ${innerHtml}
          </td>
        </tr>
        <tr>
          <td bgcolor="#ffffff" style="background-color:#ffffff;padding:${footerPadding};border-top:1px solid #f0f0f0;border-radius:0 0 12px 12px">
            <p style="margin:16px 0 0;color:#9ca3af;font-size:12px;text-align:center;line-height:1.5">
${footerHtml}
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
