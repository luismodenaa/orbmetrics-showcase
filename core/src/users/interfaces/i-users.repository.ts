import type { User } from "@prisma/client";

export type { User };

export type CreateUserData = {
  name: string;
  email: string;
  password?: string | null;
  timezone?: string;
  emailVerifiedAt?: Date | null;
};

export type UpdateUserData = {
  name?: string;
  email?: string;
  normalizedEmail?: string;
  pendingEmail?: string | null;
  emailVerifiedAt?: Date;
};

export interface IUsersRepository {
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  create(data: CreateUserData): Promise<User>;
  update(id: string, data: UpdateUserData): Promise<User>;
  markEmailVerified(id: string): Promise<User>;
}
