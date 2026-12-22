import { Module } from "@nestjs/common";
import { UserPreferencesRepository } from "./user-preferences.repository";

@Module({
  providers: [UserPreferencesRepository],
  exports: [UserPreferencesRepository],
})
export class UserPreferencesModule {}
