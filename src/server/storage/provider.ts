import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { del as blobDel } from "@vercel/blob";

export interface StorageProvider {
  putObject(key: string, body: Buffer, contentType: string): Promise<string>;
  getObject(key: string): Promise<Buffer>;
  deleteObject(key: string): Promise<void>;
}

export class LocalStorageProvider implements StorageProvider {
  private readonly baseDir: string;

  constructor(baseDir?: string) {
    if (baseDir) {
      this.baseDir = baseDir;
    } else if (process.env.LOCAL_STORAGE_DIR?.trim()) {
      const configured = process.env.LOCAL_STORAGE_DIR.trim();
      this.baseDir = path.isAbsolute(configured)
        ? configured
        : process.env.VERCEL
          ? path.join(os.tmpdir(), configured)
          : path.join(process.cwd(), configured);
    } else {
      this.baseDir = process.env.VERCEL
        ? path.join(os.tmpdir(), "actily-storage")
        : path.join(process.cwd(), ".actily-storage");
    }
  }

  getBaseDir(): string {
    return this.baseDir;
  }

  private resolveSafePath(key: string): string {
    const normalized = path.normalize(key).replace(/^(\.\.(\/|\\|$))+/, "");
    const resolvedBase = path.resolve(this.baseDir);
    const target = path.resolve(resolvedBase, normalized);
    if (target !== resolvedBase && !target.startsWith(`${resolvedBase}${path.sep}`)) {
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
  async putObject(_key: string, _body: Buffer, _contentType: string): Promise<string> {
    throw new Error(
      "STORAGE_PROVIDER=vercel-blob cannot be used for private study materials with @vercel/blob@1.1.1 (public-only access). Configure STORAGE_PROVIDER=s3 with a private S3 or Cloudflare R2 bucket in production.",
    );
  }

  async getObject(_urlOrKey: string): Promise<Buffer> {
    throw new Error(
      "STORAGE_PROVIDER=vercel-blob is disabled for private storage. Use STORAGE_PROVIDER=s3.",
    );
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
