import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const script = path.join(repoRoot, "scripts/db-export-incremental.sh");
const idempotentSqlFilter = path.join(
  repoRoot,
  "scripts/make-incremental-sql-idempotent.pl",
);

function tempRepo() {
  const root = mkdtempSync(path.join(tmpdir(), "newsbox-incremental-"));
  mkdirSync(path.join(root, "scripts"), { recursive: true });
  mkdirSync(path.join(root, "backups"), { recursive: true });
  mkdirSync(path.join(root, "supabase/migrations"), { recursive: true });
  return root;
}

describe("db-export-incremental.sh", () => {
  it("exports only schema migrations without database data access", () => {
    const content = readFileSync(script, "utf8");

    expect(content).not.toContain("incremental-data.sql");
    expect(content).not.toContain("导出数据增量");
    expect(content).not.toContain("PSQL=");
    expect(content).not.toContain("DATABASE_URL");
    expect(content).not.toContain("pg_tables");
  });

  it("writes idempotent DDL guards into generated incremental SQL", () => {
    const root = tempRepo();
    const copiedScript = path.join(root, "scripts/db-export-incremental.sh");
    writeFileSync(copiedScript, readFileSync(script, "utf8"));
    writeFileSync(
      path.join(root, "scripts/make-incremental-sql-idempotent.pl"),
      readFileSync(idempotentSqlFilter, "utf8"),
    );
    chmodSync(copiedScript, 0o755);
    writeFileSync(
      path.join(root, "backups/MANIFEST.md"),
      [
        "# manifest",
        "",
        "| 日期 | 版本 | 类型 | 文件 | 大小 | 孤儿剔除 | 备注 |",
        "|------|------|------|------|------|----------|------|",
        "| 2026-05-18 | v3 | full | backups/2026-05-18-v3/full.sql | 1K | 0 | baseline |",
      ].join("\n"),
    );
    writeFileSync(
      path.join(root, "supabase/migrations/030_test_unsafe_schema.sql"),
      [
        "ALTER TABLE notes",
        "  ADD COLUMN user_notes JSONB,",
        "  ADD COLUMN user_notes_updated_at TIMESTAMPTZ;",
        "",
        "CREATE TABLE transcript_markers (",
        "  id uuid PRIMARY KEY",
        ");",
        "",
        "CREATE INDEX transcript_markers_note_idx ON transcript_markers(note_id);",
        "",
        "CREATE POLICY \"Users can view their own markers\"",
        "  ON transcript_markers FOR SELECT",
        "  USING (auth.uid() = user_id);",
      ].join("\n"),
    );
    execFileSync("git", ["init"], { cwd: root, encoding: "utf8" });
    execFileSync("git", ["config", "user.email", "test@example.com"], {
      cwd: root,
      encoding: "utf8",
    });
    execFileSync("git", ["config", "user.name", "Test"], {
      cwd: root,
      encoding: "utf8",
    });
    execFileSync("git", ["add", "."], { cwd: root, encoding: "utf8" });
    execFileSync("git", ["commit", "-m", "seed"], {
      cwd: root,
      encoding: "utf8",
    });

    execFileSync("bash", [copiedScript, "2026-06-05", "v1"], {
      cwd: root,
      encoding: "utf8",
    });

    const generated = readFileSync(
      path.join(root, "backups/2026-06-05-v1-incremental/incremental-schema.sql"),
      "utf8",
    );
    expect(generated).toContain("ADD COLUMN IF NOT EXISTS user_notes JSONB");
    expect(generated).toContain("ADD COLUMN IF NOT EXISTS user_notes_updated_at TIMESTAMPTZ");
    expect(generated).toContain("CREATE TABLE IF NOT EXISTS transcript_markers");
    expect(generated).toContain("CREATE INDEX IF NOT EXISTS transcript_markers_note_idx");
    expect(generated).toContain("FROM pg_policies");
    expect(generated).toContain("policyname = 'Users can view their own markers'");
  });
});
