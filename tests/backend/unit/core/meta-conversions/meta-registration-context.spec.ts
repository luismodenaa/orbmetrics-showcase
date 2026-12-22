import * as assert from "node:assert/strict";
import { createHmac, createHash } from "node:crypto";
import { afterEach, describe, it } from "node:test";
import { signMetaRegistrationContext as sign, verifyMetaRegistrationContext as verify, metaClientIpFromForwardedFor as ip, publicMetaIp, metaUserAgent } from "@orbmetrics/core/meta-conversions/meta-registration-context";

const secret = "synthetic-test-key-12345678901234567890";
const body = { code: "synthetic", sessionBinding: "binding", metaFbp: "cookie" };
const now = 1_800_000_000_000;
const originalEnvironment = { ...process.env };
afterEach(() => { process.env = { ...originalEnvironment }; });
function signedRaw(raw: string) { const encoded = Buffer.from(raw).toString("base64url"); return `${encoded}.${createHmac("sha256", secret).update(encoded).digest("hex")}`; }

describe("Meta registration context", () => {
  it("vincula contexto, operação, corpo e expiração", () => {
    process.env.META_ATTRIBUTION_CONTEXT_SECRET = secret;
    const value = {clientIpAddress: "8.8.8.8", clientUserAgent: "Synthetic browser/1"};
    const proof = sign("email-verify", body, value, now)!;
    assert.deepEqual(verify(proof,"email-verify",body,now), value);
    assert.deepEqual(verify(sign("oauth-registration",body,{...value,clientIpAddress:"2606:4700:4700::1111"},now),"oauth-registration",body,now), {...value,clientIpAddress:"2606:4700:4700::1111"});
    assert.equal(verify(proof,"oauth-registration",body,now),undefined);
    assert.equal(verify(proof,"email-verify",{...body,sessionBinding:"other"},now),undefined);
    assert.equal(verify(proof.slice(0,-1)+(proof.endsWith("0")?"1":"0"),"email-verify",body,now),undefined);
    assert.ok(verify(proof,"email-verify",body,now+120000));
    assert.equal(verify(proof,"email-verify",body,now+120001),undefined);
    assert.ok(verify(proof,"email-verify",body,now-30000));
    assert.equal(verify(proof,"email-verify",body,now-30001),undefined);
    assert.equal(verify("x".repeat(4097),"email-verify",body,now),undefined);
    assert.equal(verify(signedRaw("{"),"email-verify",body,now),undefined);
    assert.equal(verify(signedRaw(JSON.stringify({v:1,at:now,operation:"email-verify",digest:createHash("sha256").update(JSON.stringify(body)).digest("hex"),clientIpAddress:"127.0.0.1",clientUserAgent:"bad\nua"})),"email-verify",body,now)?.clientIpAddress,undefined);
    process.env.META_ATTRIBUTION_CONTEXT_SECRET = "short";
    assert.equal(sign("email-verify",body,value,now),undefined);
    assert.equal(verify(proof,"email-verify",body,now),undefined);
    delete process.env.META_ATTRIBUTION_CONTEXT_SECRET;
  });
  it("confia somente na cadeia explícita e rejeita entradas não públicas", () => {
    process.env.META_ATTRIBUTION_TRUSTED_PROXY_CIDRS="10.0.0.0/8,192.168.0.0/16,2606:4700::/32";
    assert.equal(ip("1.1.1.1, 8.8.8.8, 10.0.0.1"),"8.8.8.8");
    assert.equal(ip("8.8.8.8, 192.168.1.1, 10.0.0.1"),"8.8.8.8");
    assert.equal(ip("2606:4860:4860::8888, 2606:4700::1"),"2606:4860:4860::8888");
    for (const h of ["8.8.8.8", "8.8.8.8, 10.0.0.1, nope", "10.1.1.1, 10.0.0.1", "127.0.0.1, 10.0.0.1", "::ffff:8.8.8.8, 10.0.0.1"]) assert.equal(ip(h),undefined);
    for (const v of ["192.0.2.1", "::1", "2001:db8::1", "fe80::1%eth0", "10.0.0.1"]) assert.equal(publicMetaIp(v),undefined);
    assert.equal(metaUserAgent("x\n"),undefined); assert.equal(metaUserAgent("x".repeat(513)),undefined);
    process.env.META_ATTRIBUTION_TRUSTED_PROXY_CIDRS="0.0.0.0/0"; assert.equal(ip("8.8.8.8, 10.0.0.1"),undefined);
    delete process.env.META_ATTRIBUTION_TRUSTED_PROXY_CIDRS; assert.equal(ip("8.8.8.8, 10.0.0.1"),undefined);
  });

  it("omite contexto ausente, malformado ou não vinculado sem interromper autenticação", () => {
    delete process.env.META_ATTRIBUTION_CONTEXT_SECRET;
    assert.equal(sign("email-verify", body, { clientUserAgent: "Synthetic" }, now), undefined);
    assert.equal(verify("invalid", "email-verify", body, now), undefined);
    process.env.META_ATTRIBUTION_CONTEXT_SECRET = secret;
    assert.equal(sign("email-verify", body, {}, now), undefined);
    assert.equal(sign("email-verify", body, { clientIpAddress: "10.0.0.1", clientUserAgent: "\n" }, now), undefined);
    const proof = sign("email-verify", undefined, { clientUserAgent: "Synthetic" }, now);
    assert.deepEqual(verify(proof, "email-verify", undefined, now), { clientIpAddress: undefined, clientUserAgent: "Synthetic" });
    for (const invalid of [undefined, null, 123, "", "." + "a".repeat(64), "abc.bad", "abc." + "a".repeat(64) + ".extra"]) {
      assert.equal(verify(invalid, "email-verify", body, now), undefined);
    }
    const value = { v: 1, at: now, operation: "email-verify", digest: createHash("sha256").update(JSON.stringify(body)).digest("hex") };
    for (const invalid of [null, { ...value, v: 2 }, { ...value, at: "invalid" }, { ...value, digest: "wrong" }]) {
      assert.equal(verify(signedRaw(JSON.stringify(invalid)), "email-verify", body, now), undefined);
    }
    for (const invalid of [undefined, null, "", "x\u007f", "x\n", "x".repeat(513)]) assert.equal(metaUserAgent(invalid), undefined);
    assert.equal(metaUserAgent("x".repeat(512)), "x".repeat(512));
  });

  it("não atravessa proxy desconhecido e valida bordas de CIDR e limites de entrada", () => {
    process.env.META_ATTRIBUTION_TRUSTED_PROXY_CIDRS = "10.0.0.1/32";
    assert.equal(ip(null), undefined);
    assert.equal(ip("x".repeat(2049)), undefined);
    assert.equal(ip("8.8.8.8, 10.0.0.2"), undefined);
    assert.equal(ip("1.1.1.1, 192.168.0.1, 10.0.0.1"), undefined);
    assert.equal(ip("1.1.1.1, 8.8.8.8, 10.0.0.1"), "8.8.8.8");
    assert.equal(ip("8.8.8.8, 10.0.0.1,"), undefined);
    for (const invalid of ["10.0.0.1", "10.0.0.1/33", "10.0.0.1/-1", "10.0.0.1/no", "bad/24", "::/129", "10.0.0.1/32/1", "10.0.0.1/32,"]) {
      process.env.META_ATTRIBUTION_TRUSTED_PROXY_CIDRS = invalid;
      assert.equal(ip("8.8.8.8, 10.0.0.1"), undefined);
    }
    for (const invalid of [undefined, null, 123, "bad", "100.64.0.1", "169.254.0.1", "172.16.1.1", "192.168.0.1", "198.18.0.1", "198.51.100.1", "203.0.113.1", "224.0.0.1", "255.255.255.255", "2001::1", "fc00::1"]) assert.equal(publicMetaIp(invalid), undefined);
  });
});
