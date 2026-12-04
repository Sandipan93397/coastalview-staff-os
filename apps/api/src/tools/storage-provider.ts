import fs from "fs";
import path from "path";

export interface StoredFileInfo {
  relativePath: string;
  absolutePath: string;
  sizeBytes: number;
  category: "invoices" | "stays" | "id-documents" | "temp" | "exports" | "other";
}

export interface StorageProvider {
  readonly rootDir: string;
  listFiles(categories?: StoredFileInfo["category"][]): StoredFileInfo[];
  backupTo(destDir: string, categories?: StoredFileInfo["category"][]): { filesCopied: number; totalBytes: number };
  deleteFiles(categories: StoredFileInfo["category"][]): { deletedCount: number; freedBytes: number };
}

function classifyVaultPath(rel: string): StoredFileInfo["category"] {
  const norm = rel.replace(/\\/g, "/").toLowerCase();
  if (norm.startsWith("invoices/")) return "invoices";
  if (norm.startsWith("stays/")) return "stays";
  if (norm.startsWith("id-documents/") || norm.startsWith("guests/")) return "id-documents";
  if (norm.startsWith("temp/")) return "temp";
  if (norm.startsWith("exports/")) return "exports";
  return "other";
}

function walkDir(dir: string, root: string, out: StoredFileInfo[]) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDir(abs, root, out);
    } else if (entry.isFile()) {
      const stat = fs.statSync(abs);
      const rel = path.relative(root, abs);
      out.push({
        relativePath: rel,
        absolutePath: abs,
        sizeBytes: stat.size,
        category: classifyVaultPath(rel)
      });
    }
  }
}

export class LocalVaultStorageProvider implements StorageProvider {
  public readonly rootDir: string;

  constructor(rootDir?: string) {
    this.rootDir = rootDir || path.resolve(process.cwd(), "vault");
  }

  listFiles(categories?: StoredFileInfo["category"][]): StoredFileInfo[] {
    const all: StoredFileInfo[] = [];
    walkDir(this.rootDir, this.rootDir, all);
    if (!categories || categories.length === 0) return all;
    const set = new Set(categories);
    return all.filter(f => set.has(f.category));
  }

  backupTo(destDir: string, categories?: StoredFileInfo["category"][]): { filesCopied: number; totalBytes: number } {
    const files = this.listFiles(categories);
    let filesCopied = 0;
    let totalBytes = 0;
    for (const f of files) {
      const target = path.join(destDir, f.relativePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(f.absolutePath, target);
      filesCopied += 1;
      totalBytes += f.sizeBytes;
    }
    return { filesCopied, totalBytes };
  }

  deleteFiles(categories: StoredFileInfo["category"][]): { deletedCount: number; freedBytes: number } {
    const files = this.listFiles(categories);
    let deletedCount = 0;
    let freedBytes = 0;
    for (const f of files) {
      if (fs.existsSync(f.absolutePath)) {
        fs.unlinkSync(f.absolutePath);
        deletedCount += 1;
        freedBytes += f.sizeBytes;
      }
    }
    return { deletedCount, freedBytes };
  }
}
