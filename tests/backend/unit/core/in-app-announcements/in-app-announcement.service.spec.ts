import * as assert from "node:assert/strict";
import { test } from "node:test";
import { InAppAnnouncementService } from "@orbmetrics/core/in-app-announcements/in-app-announcement.service";

test("announcement preview strips executable HTML and unsafe links", () => {
  const service = new InAppAnnouncementService({} as never);
  const html = service.sanitizePreview(
    '<h2>Novidade</h2><script>alert(1)</script><a href="javascript:alert(2)" onclick="alert(3)">Perigoso</a><a href="http://example.com">HTTP</a><a href="https://example.com">HTTPS</a><a href="/dashboard">Interno</a>',
  );

  assert.match(html, /<h2>Novidade<\/h2>/);
  assert.doesNotMatch(html, /script|onclick|javascript:/i);
  assert.doesNotMatch(html, /href="http:\/\//i);
  assert.match(html, /href="https:\/\/example\.com"/i);
  assert.match(html, /href="\/dashboard"/i);
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer"/);
});

test("announcement rejects non-HTTPS external button URLs", async () => {
  const service = new InAppAnnouncementService({} as never);

  await assert.rejects(
    service.create("admin-1", {
      audience: "ALL",
      title: "Novidade",
      bodyHtml: "<p>Conteúdo</p>",
      primaryButtonLabel: "Abrir",
      primaryButtonUrl: "http://example.com",
    }),
    /URL deve ser interna ou HTTPS/,
  );
});
