import * as assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { MemberInviteRepository } from "@orbmetrics/core/team/member-invite.repository";

const integrationDatabaseUrl = process.env.TEST_DATABASE_URL!;
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: integrationDatabaseUrl }),
});

async function createOwner(id: string, email: string) {
  return prisma.user.create({
    data: { id, email, normalizedEmail: email, name: id, password: null },
  });
}

describe(
  "MemberInviteRepository (PostgreSQL)",
  () => {
    beforeEach(async () => {
      await prisma.user.deleteMany({
        where: { id: { startsWith: "invite-integration-" } },
      });
    });

    after(async () => {
      await prisma.$disconnect();
    });

    it("rejeita role pertencente a outro owner sem consumir o convite", async () => {
      const suffix = randomUUID();
      const ownerAId = `invite-integration-owner-a-${suffix}`;
      const ownerBId = `invite-integration-owner-b-${suffix}`;
      await createOwner(ownerAId, `owner-a-${suffix}@integration.test`);
      await createOwner(ownerBId, `owner-b-${suffix}@integration.test`);
      const roleB = await prisma!.role.create({
        data: { ownerId: ownerBId, name: "Role B", permissions: {} },
      });
      const tokenHash = `cross-owner-${suffix}`;
      const repository = new MemberInviteRepository(prisma as never);
      const creation = await repository.upsert({
        ownerId: ownerAId,
        roleId: roleB.id,
        email: `member-${suffix}@integration.test`,
        tokenHash,
        expiresAt: new Date(Date.now() + 60_000),
      });
      assert.equal(creation.status, "role_not_owned");
      assert.equal(
        await prisma!.memberInvite.count({ where: { token: tokenHash } }),
        0,
      );

      await prisma!.memberInvite.create({
        data: {
          ownerId: ownerAId,
          roleId: roleB.id,
          email: `member-${suffix}@integration.test`,
          token: tokenHash,
          expiresAt: new Date(Date.now() + 60_000),
        },
      });

      const result = await repository.accept({
        tokenHash,
        name: "Member",
      });

      assert.equal(result.status, "role_not_owned");
      assert.ok(
        await prisma!.memberInvite.findUnique({ where: { token: tokenHash } }),
      );
      assert.equal(await prisma!.member.count({ where: { ownerId: ownerAId } }), 0);
    });

    it("recusa criar convite para uma conta owner existente", async () => {
      const suffix = randomUUID();
      const ownerAId = `invite-integration-owner-a-${suffix}`;
      const ownerBId = `invite-integration-owner-b-${suffix}`;
      await createOwner(ownerAId, `owner-a-${suffix}@integration.test`);
      const ownerBEmail = `owner-b-${suffix}@integration.test`;
      await createOwner(ownerBId, ownerBEmail);
      const roleA = await prisma!.role.create({
        data: { ownerId: ownerAId, name: "Role A", permissions: {} },
      });
      const repository = new MemberInviteRepository(prisma as never);

      const result = await repository.upsert({
        ownerId: ownerAId,
        email: ownerBEmail,
        roleId: roleA.id,
        tokenHash: `owner-existing-${suffix}`,
        expiresAt: new Date(Date.now() + 60_000),
      });

      assert.equal(result.status, "account_exists");
      assert.equal(
        await prisma!.memberInvite.count({ where: { ownerId: ownerAId } }),
        0,
      );
    });

    it("preserva convite legado quando o e-mail já pertence a um member", async () => {
      const suffix = randomUUID();
      const ownerAId = `invite-integration-owner-a-${suffix}`;
      const ownerBId = `invite-integration-owner-b-${suffix}`;
      const memberId = `invite-integration-member-${suffix}`;
      const memberEmail = `member-${suffix}@integration.test`;
      await createOwner(ownerAId, `owner-a-${suffix}@integration.test`);
      await createOwner(ownerBId, `owner-b-${suffix}@integration.test`);
      await createOwner(memberId, memberEmail);
      const [roleA, roleB] = await Promise.all([
        prisma!.role.create({
          data: { ownerId: ownerAId, name: "Role A", permissions: {} },
        }),
        prisma!.role.create({
          data: { ownerId: ownerBId, name: "Role B", permissions: {} },
        }),
      ]);
      await prisma!.member.create({
        data: { ownerId: ownerBId, userId: memberId, roleId: roleB.id },
      });
      const tokenHash = `retry-${suffix}`;
      await prisma!.memberInvite.create({
        data: {
          ownerId: ownerAId,
          roleId: roleA.id,
          email: memberEmail,
          token: tokenHash,
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      const repository = new MemberInviteRepository(prisma as never);

      const result = await repository.accept({ tokenHash, name: "Member" });
      assert.equal(result.status, "account_exists");
      assert.ok(
        await prisma!.memberInvite.findUnique({ where: { token: tokenHash } }),
      );
      assert.equal(
        await prisma!.member.count({ where: { ownerId: ownerBId, userId: memberId } }),
        1,
      );
    });

    it("consome uma única vez sob dois aceites concorrentes", async () => {
      const suffix = randomUUID();
      const ownerId = `invite-integration-owner-${suffix}`;
      const memberEmail = `parallel-${suffix}@integration.test`;
      await createOwner(ownerId, `owner-${suffix}@integration.test`);
      const role = await prisma!.role.create({
        data: { ownerId, name: "Role", permissions: {} },
      });
      const tokenHash = `parallel-${suffix}`;
      await prisma!.memberInvite.create({
        data: {
          ownerId,
          roleId: role.id,
          email: memberEmail,
          token: tokenHash,
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      const repository = new MemberInviteRepository(prisma as never);

      const results = await Promise.all([
        repository.accept({ tokenHash, name: "Member" }),
        repository.accept({ tokenHash, name: "Member" }),
      ]);

      assert.deepEqual(
        results.map((result) => result.status).sort(),
        ["accepted", "invalid"],
      );
      assert.equal(await prisma!.member.count({ where: { ownerId } }), 1);
      assert.equal(
        await prisma!.user.count({ where: { normalizedEmail: memberEmail } }),
        1,
      );
    });
  },
);
