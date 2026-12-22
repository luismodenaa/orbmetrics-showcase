import type { User } from "@prisma/client";

export type { User };

export type CreateUserData = {
  name: string;
  email: string;
  password?: string | null;
  timezone?: string;
  emailVerifiedAt?: Date | null;
};

export interface IUsersService {
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  create(data: CreateUserData): Promise<User>;
  updateProfile(id: string, name: string): Promise<Omit<User, "password">>;
  markEmailVerified(id: string): Promise<User>;
}
