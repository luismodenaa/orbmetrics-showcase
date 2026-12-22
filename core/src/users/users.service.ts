import { Injectable } from "@nestjs/common";
import { UsersRepository } from "./users.repository";
import { IUsersService, CreateUserData } from "./interfaces/i-users.service";
import type { User } from "@prisma/client";

@Injectable()
export class UsersService implements IUsersService {
  constructor(private readonly usersRepository: UsersRepository) {}

  findById(id: string): Promise<User | null> {
    return this.usersRepository.findById(id);
  }

  findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findByEmail(email);
  }

  create(data: CreateUserData): Promise<User> {
    return this.usersRepository.create(data);
  }

  async updateProfile(
    id: string,
    name: string,
  ): Promise<Omit<User, "password">> {
    const user = await this.usersRepository.update(id, { name });
    const { password: _, ...result } = user;
    return result;
  }

  markEmailVerified(id: string): Promise<User> {
    return this.usersRepository.markEmailVerified(id);
  }
}
