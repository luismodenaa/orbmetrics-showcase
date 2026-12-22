import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { normalizeEmail } from "../shared/utils/email.utils";
import {
  IUsersRepository,
  CreateUserData,
  UpdateUserData,
} from "./interfaces/i-users.repository";
import type { User } from "@prisma/client";

@Injectable()
export class UsersRepository implements IUsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  findByEmail(email: string): Promise<User | null> {
    const normalizedEmail = normalizeEmail(email);
    return this.prisma.user.findFirst({
      where: {
        OR: [
          { normalizedEmail },
          { email: { equals: normalizedEmail, mode: "insensitive" } },
        ],
      },
    });
  }

  create(data: CreateUserData): Promise<User> {
    return this.prisma.user.create({
      data: {
        ...data,
        email: normalizeEmail(data.email),
        normalizedEmail: normalizeEmail(data.email),
        preferences: { create: {} },
        companies: {
          create: { name: "Empresa principal", normalizedName: "empresa principal" },
        },
      },
    });
  }

  update(id: string, data: UpdateUserData): Promise<User> {
    return this.prisma.user.update({ where: { id }, data });
  }

  markEmailVerified(id: string): Promise<User> {
    return this.prisma.user.update({
      where: { id },
      data: { emailVerifiedAt: new Date() },
    });
  }
}
