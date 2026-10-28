import "server-only";
import path from "node:path";
import { env } from "@/lib/env";

/** Where backups go. Demo mode uses its own subfolder so demo and real backups never mix. */
export function backupDir(): string {
  return path.resolve(env.DEMO_MODE ? path.join(env.BACKUP_DIR, "demo") : env.BACKUP_DIR);
}
