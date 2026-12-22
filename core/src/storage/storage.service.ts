import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import type { Readable } from "stream";
import { isLocalRuntimeEnvironment } from "../shared/utils/runtime-env.utils";
import type { IStorageService, StorageFileResult } from "./interfaces/i-storage.service";

interface LocalStorageMetadata {
  contentType: string;
}

@Injectable()
export class StorageService implements IStorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly useLocalStorage: boolean;
  private readonly client?: S3Client;
  private readonly bucket?: string;
  private readonly localRoot: string;

  constructor(private readonly config: ConfigService) {
    this.localRoot =
      this.config.get<string>("LOCAL_STORAGE_ROOT") ??
      resolve(process.cwd(), "tmp");

    this.useLocalStorage =
      isLocalRuntimeEnvironment() || !this.isRemoteStorageConfigured();

    if (this.useLocalStorage) {
      if (!isLocalRuntimeEnvironment()) {
        this.logger.warn(
          "Storage remoto incompleto (STORAGE_*). Usando armazenamento local.",
        );
      }
      return;
    }

    const region = this.config.get<string>("STORAGE_REGION")!.trim();
    this.bucket = this.config.get<string>("STORAGE_BUCKET_NAME")!.trim();
    this.client = new S3Client({
      region,
      endpoint: this.config.get<string>("STORAGE_ENDPOINT")!.trim(),
      credentials: {
        accessKeyId: this.config.get<string>("STORAGE_ACCESS_KEY_ID")!.trim(),
        secretAccessKey: this.config.get<string>("STORAGE_SECRET_ACCESS_KEY")!.trim(),
      },
    });
  }

  private isRemoteStorageConfigured(): boolean {
    const region = this.config.get<string>("STORAGE_REGION")?.trim();
    const bucket = this.config.get<string>("STORAGE_BUCKET_NAME")?.trim();
    const endpoint = this.config.get<string>("STORAGE_ENDPOINT")?.trim();
    const accessKeyId = this.config.get<string>("STORAGE_ACCESS_KEY_ID")?.trim();
    const secretAccessKey = this.config.get<string>("STORAGE_SECRET_ACCESS_KEY")?.trim();

    return !!(region && bucket && endpoint && accessKeyId && secretAccessKey);
  }

  async uploadFile(key: string, body: Buffer | Readable, contentType: string): Promise<void> {
    if (this.useLocalStorage) {
      await this.writeLocalFile(key, body, contentType);
      this.logger.debug(`Arquivo salvo localmente em ${key}`);
      return;
    }

    const command = new PutObjectCommand({
      Bucket: this.requireBucket(),
      Key: key,
      Body: body,
      ContentType: contentType,
    });
    await this.requireClient().send(command);
    this.logger.debug(`Arquivo enviado para ${key}`);
  }

  async createUploadUrl(key: string, contentType: string, maxBytes: number): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.requireBucket(),
      Key: key,
      ContentType: contentType,
      ContentLength: maxBytes,
    });
    const url = await getSignedUrl(this.requireClient(), command, { expiresIn: 300 });
    return url;
  }

  async createDownloadUrl(key: string, expiresInSeconds = 3600): Promise<string> {
    if (this.useLocalStorage) {
      const baseUrl =
        this.config.get<string>("BACKEND_URL") ??
        `http://localhost:${this.config.get<string>("PORT") ?? "3333"}`;

      const url = new URL("/storage/local", baseUrl);
      url.searchParams.set("key", key);
      url.searchParams.set("expiresInSeconds", String(expiresInSeconds));
      return url.toString();
    }

    const command = new GetObjectCommand({
      Bucket: this.requireBucket(),
      Key: key,
    });

    const url = await getSignedUrl(this.requireClient(), command, { expiresIn: expiresInSeconds });
    return url;
  }

  async downloadFile(key: string): Promise<StorageFileResult> {
    if (this.useLocalStorage) {
      return this.readLocalFile(key);
    }

    const response = await this.requireClient().send(
      new GetObjectCommand({
        Bucket: this.requireBucket(),
        Key: key,
      }),
    );

    const body = response.Body;
    if (!body || typeof body.transformToByteArray !== "function") {
      throw new NotFoundException("Arquivo não encontrado no storage");
    }

    return {
      body: Buffer.from(await body.transformToByteArray()),
      contentType: response.ContentType ?? "application/octet-stream",
    };
  }

  async deleteFile(key: string): Promise<void> {
    if (this.useLocalStorage) {
      await Promise.all([
        rm(this.resolveLocalPath(key), { force: true }),
        rm(this.resolveLocalMetadataPath(key), { force: true }),
      ]);
      this.logger.debug(`Arquivo removido localmente em ${key}`);
      return;
    }

    await this.requireClient().send(
      new DeleteObjectCommand({
        Bucket: this.requireBucket(),
        Key: key,
      }),
    );
    this.logger.debug(`Arquivo removido de ${key}`);
  }

  private requireClient(): S3Client {
    if (!this.client) {
      throw new Error("Storage client não configurado");
    }

    return this.client;
  }

  private requireBucket(): string {
    if (!this.bucket) {
      throw new Error("Storage bucket não configurado");
    }

    return this.bucket;
  }

  private async writeLocalFile(
    key: string,
    body: Buffer | Readable,
    contentType: string,
  ): Promise<void> {
    const filePath = this.resolveLocalPath(key);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, await this.toBuffer(body));
    await writeFile(
      this.resolveLocalMetadataPath(key),
      JSON.stringify({ contentType } satisfies LocalStorageMetadata),
      "utf8",
    );
  }

  private async readLocalFile(key: string): Promise<StorageFileResult> {
    try {
      const [body, metadataRaw] = await Promise.all([
        readFile(this.resolveLocalPath(key)),
        readFile(this.resolveLocalMetadataPath(key), "utf8").catch(() => null),
      ]);

      return {
        body,
        contentType: this.parseLocalContentType(metadataRaw),
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new NotFoundException("Arquivo não encontrado no storage local");
      }

      throw error;
    }
  }

  private parseLocalContentType(metadataRaw: string | null): string {
    if (!metadataRaw) {
      return "application/octet-stream";
    }

    try {
      const metadata = JSON.parse(metadataRaw) as Partial<LocalStorageMetadata>;
      return metadata.contentType ?? "application/octet-stream";
    } catch {
      return "application/octet-stream";
    }
  }

  private resolveLocalMetadataPath(key: string): string {
    return `${this.resolveLocalPath(key)}.meta.json`;
  }

  private resolveLocalPath(key: string): string {
    const normalizedKey = key.replace(/^\/+/, "");
    const root = resolve(this.localRoot);
    const target = resolve(root, normalizedKey);

    if (target !== root && !target.startsWith(`${root}${sep}`)) {
      throw new Error("Storage key inválida para storage local");
    }

    return target;
  }

  private async toBuffer(body: Buffer | Readable): Promise<Buffer> {
    if (Buffer.isBuffer(body)) {
      return body;
    }

    const chunks: Buffer[] = [];
    for await (const chunk of body) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }

    return Buffer.concat(chunks);
  }
}
