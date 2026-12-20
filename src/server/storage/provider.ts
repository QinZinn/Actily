import fs from "node:fs/promises";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { del as blobDel, put as blobPut } from "@vercel/blob";

export interface StorageProvider {
  putObject(key: string, body: Buffer, contentType: string): Promise<string>;
  getObject(key: string): Promise<Buffer>;
  deleteObject(key: string): Promise<void>;
}

export class LocalStorageProvider implements StorageProvider {
  private readonly baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir = baseDir ?? path.join(process.cwd(), process.env.LOCAL_STORAGE_DIR || ".actily-storage");
  }

  private resolveSafePath(key: string): string {
    const normalized = path.normalize(key).replace(/^(\.\.(\/|\\|$))+/, "");
    const target = path.resolve(this.baseDir, normalized);
    if (!target.startsWith(path.resolve(this.baseDir))) {
      throw new Error("Invalid storage key path traversal attempt.");
    }
    return target;
  }

  async putObject(key: string, body: Buffer): Promise<string> {
    const fullPath = this.resolveSafePath(key);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, body);
    return key;
  }

  async getObject(key: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(key);
    return fs.readFile(fullPath);
  }

  async deleteObject(key: string): Promise<void> {
    const fullPath = this.resolveSafePath(key);
    await fs.rm(fullPath, { force: true });
  }
}

export class S3StorageProvider implements StorageProvider {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor() {
    const bucket = process.env.S3_BUCKET?.trim();
    if (!bucket) throw new Error("S3_BUCKET must be set when STORAGE_PROVIDER=s3");
    this.bucket = bucket;
    this.client = new S3Client({
      region: process.env.S3_REGION?.trim() || "auto",
      endpoint: process.env.S3_ENDPOINT?.trim() || undefined,
      credentials:
        process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY
          ? {
              accessKeyId: process.env.S3_ACCESS_KEY_ID,
              secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
            }
          : undefined,
    });
  }

  async putObject(key: string, body: Buffer, contentType: string): Promise<string> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
    return key;
  }

  async getObject(key: string): Promise<Buffer> {
    const res = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    const bytes = await res.Body?.transformToByteArray();
    if (!bytes) throw new Error("Empty S3 object");
    return Buffer.from(bytes);
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }
}

export class VercelBlobStorageProvider implements StorageProvider {
  async putObject(key: string, body: Buffer, contentType: string): Promise<string> {
    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!token) {
      throw new Error("BLOB_READ_WRITE_TOKEN must be set when STORAGE_PROVIDER=vercel-blob");
    }
    const result = await blobPut(key, body, {
      access: "public",
      contentType,
      token,
      addRandomSuffix: true,
    });
    return result.url;
  }

  async getObject(urlOrKey: string): Promise<Buffer> {
    const res = await fetch(urlOrKey);
    if (!res.ok) throw new Error(`Failed to fetch blob (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }

  async deleteObject(urlOrKey: string): Promise<void> {
    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!token) return;
    await blobDel(urlOrKey, { token });
  }
}

export function getStorageProvider(): StorageProvider {
  const mode = (process.env.STORAGE_PROVIDER || "local").trim().toLowerCase();
  if (mode === "s3") return new S3StorageProvider();
  if (mode === "vercel-blob") return new VercelBlobStorageProvider();
  return new LocalStorageProvider();
}
