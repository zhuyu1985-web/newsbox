# Newsbox 数据库导出登记表

每行登记一份全量或增量。**新增加在表底**。

| 日期 | 版本 | 类型 | 文件 | 大小 | 孤儿剔除 | 备注 |
|------|------|------|------|------|----------|------|
| 2026-05-18 | v3 | full | backups/2026-05-18-v3/full.sql | 2.6M | 0 | — |
| 2026-06-03 | v1 | incremental | backups/2026-06-03-v1-incremental/incremental.sql | 4.0K | — | 基于 2026-05-18 v3，含 2 migrations |
| 2026-06-04 | v4 | incremental | backups/2026-06-04-v4-incremental/incremental-schema.sql | 8.0K | — | 基于 2026-05-18 v3；schema 4 migrations；未导出数据 |
| 2026-06-04 | v5 | incremental | backups/2026-06-04-v5-incremental/incremental-schema.sql | 8.0K | — | 基于 2026-05-18 v3；schema 4 migrations；未导出数据 |
| 2026-06-04 | v6 | incremental | backups/2026-06-04-v6-incremental/incremental-schema.sql | 8.0K | — | 基于 2026-05-18 v3；schema 4 migrations；未导出数据 |
| 2026-06-04 | v1 | incremental | backups/2026-06-04-v1-incremental/incremental-schema.sql | 8.0K | — | 基于 2026-05-18 v3；schema 4 migrations；未导出数据 |
