import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  Query,
  Res,
  StreamableFile,
} from "@nestjs/common";
import type { Response } from "express";
import { STORAGE_SERVICE, type IStorageService } from "@orbmetrics/core";

@Controller("storage")
export class LocalStorageController {
  constructor(
    @Inject(STORAGE_SERVICE) private readonly storageService: IStorageService,
  ) {}

  @Get("local")
  async getLocalFile(
    @Query("key") key: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!key?.trim()) {
      throw new BadRequestException("Parâmetro key é obrigatório");
    }

    const file = await this.storageService.downloadFile(key);
    response.setHeader("Content-Type", file.contentType);
    response.setHeader("Cache-Control", "private, no-store");
    return new StreamableFile(file.body);
  }
}
