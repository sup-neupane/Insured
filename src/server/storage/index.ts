import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** Swap this implementation for an S3-compatible one; nothing else knows where files live. */
export interface Storage {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

export const newStorageKey = () => randomBytes(24).toString("hex");

class LocalStorage implements Storage {
  constructor(private root: string) {}

  private file(key: string) {
    if (!/^[a-f0-9]{48}$/.test(key)) throw new Error("Invalid storage key");
    return path.join(this.root, key);
  }

  async put(key: string, bytes: Uint8Array) {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await writeFile(this.file(key), bytes, { flag: "wx", mode: 0o600 });
  }

  get(key: string) {
    return readFile(this.file(key));
  }

  async delete(key: string) {
    await rm(this.file(key), { force: true });
  }
}

export function getStorage(): Storage {
  return new LocalStorage(path.resolve(process.env.STORAGE_DIR ?? "storage"));
}