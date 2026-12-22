import type { Readable } from "stream";

export const STORAGE_SERVICE = Symbol("STORAGE_SERVICE");

export interface StorageFileResult {
  body: Buffer;
  contentType: string;
}

export interface IStorageService {
  uploadFile(key: string, body: Buffer | Readable, contentType: string): Promise<void>;
  createDownloadUrl(key: string, expiresInSeconds?: number): Promise<string>;
  downloadFile(key: string): Promise<StorageFileResult>;
  deleteFile(key: string): Promise<void>;
}
