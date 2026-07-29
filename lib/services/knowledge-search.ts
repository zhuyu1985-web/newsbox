// lib/services/knowledge-search.ts
// 跨 notes / highlights / annotations / transcripts / ai_outputs 的关键词检索与打分。
// 由 `/api/knowledge/search` 与 MCP search_notes 工具共享。
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export type EvidenceKind =
  | "note"
  | "highlight"
  | "annotation"
  | "transcript"
  | "ai_output";

export type EvidenceItem = {
  kind: EvidenceKind;
  noteId: string;
  sourceId: string;
  title?: string | null;
  sourceUrl?: string | null;
  siteName?: string | null;
  snippet: string;
  createdAt?: string;
  score: number;
};

function escapeForIlike(input: string) {
  return input.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

function normalizeText(s: unknown) {
  return typeof s === "string" ? s : "";
}

function makeSnippet(text: string, query: string, maxLen = 220) {
  const t = text.trim();
  const q = query.trim();
  if (!t) return "";
  if (!q) return t.slice(0, maxLen);

  const lowerT = t.toLowerCase();
  const lowerQ = q.toLowerCase();
  const idx = lowerT.indexOf(lowerQ);
  if (idx === -1) return t.slice(0, maxLen);

  const start = Math.max(0, idx - Math.floor(maxLen * 0.35));
  const end = Math.min(t.length, start + maxLen);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < t.length ? "…" : "";
  return `${prefix}${t.slice(start, end)}${suffix}`;
}

function countOccurrences(text: string, query: string) {
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  if (!t || !q) return 0;
  return t.split(q).length - 1;
}

function kindWeight(kind: EvidenceKind) {
  switch (kind) {
    case "annotation":
      return 1.4;
    case "highlight":
      return 1.3;
    case "transcript":
      return 1.15;
    case "ai_output":
      return 1.0;
    case "note":
    default:
      return 0.9;
  }
}

/**
 * 检索用户内容，返回按相关度排序的证据列表（截断到 limit）。
 * query 需已 trim 且非空；调用方负责入参校验。
 */
export async function searchEvidence(
  db: Db,
  userId: string,
  query: string,
  limit = 24
): Promise<EvidenceItem[]> {
  const qLike = `%${escapeForIlike(query)}%`;

  const [notesRes, highlightsRes, annotationsRes, transcriptsRes, aiOutputsRes] =
    await Promise.all([
      db
        .from("notes")
        .select(
          "id, title, source_url, site_name, excerpt, content_text, created_at, updated_at"
        )
        .eq("user_id", userId)
        .or(
          [
            `title.ilike.${qLike}`,
            `excerpt.ilike.${qLike}`,
            `content_text.ilike.${qLike}`,
            `site_name.ilike.${qLike}`,
            `source_url.ilike.${qLike}`,
          ].join(",")
        )
        .order("updated_at", { ascending: false })
        .limit(12),
      db
        .from("highlights")
        .select("id, note_id, quote, timecode, created_at")
        .eq("user_id", userId)
        .ilike("quote", qLike)
        .order("created_at", { ascending: false })
        .limit(16),
      db
        .from("annotations")
        .select("id, note_id, highlight_id, content, created_at")
        .eq("user_id", userId)
        .ilike("content", qLike)
        .order("created_at", { ascending: false })
        .limit(16),
      db
        .from("transcripts")
        .select("id, note_id, full_text, created_at")
        .eq("user_id", userId)
        .ilike("full_text", qLike)
        .order("updated_at", { ascending: false })
        .limit(6),
      db
        .from("ai_outputs")
        .select("id, note_id, summary, transcript, created_at, updated_at")
        .eq("user_id", userId)
        .or([`summary.ilike.${qLike}`, `transcript.ilike.${qLike}`].join(","))
        .order("updated_at", { ascending: false })
        .limit(10),
    ]);

  if (
    notesRes.error ||
    highlightsRes.error ||
    annotationsRes.error ||
    transcriptsRes.error ||
    aiOutputsRes.error
  ) {
    console.error("[knowledge-search] query errors", {
      notes: notesRes.error,
      highlights: highlightsRes.error,
      annotations: annotationsRes.error,
      transcripts: transcriptsRes.error,
      ai_outputs: aiOutputsRes.error,
    });
    throw new Error("Search failed");
  }

  const notes = (notesRes.data ?? []) as any[];
  const highlights = (highlightsRes.data ?? []) as any[];
  const annotations = (annotationsRes.data ?? []) as any[];
  const transcripts = (transcriptsRes.data ?? []) as any[];
  const aiOutputs = (aiOutputsRes.data ?? []) as any[];

  const noteIds = new Set<string>();
  for (const n of notes) noteIds.add(n.id);
  for (const h of highlights) noteIds.add(h.note_id);
  for (const a of annotations) noteIds.add(a.note_id);
  for (const t of transcripts) noteIds.add(t.note_id);
  for (const o of aiOutputs) noteIds.add(o.note_id);

  const noteIdList = Array.from(noteIds);
  if (noteIdList.length === 0) return [];

  const noteMetaRes = await db
    .from("notes")
    .select("id, title, source_url, site_name")
    .eq("user_id", userId)
    .in("id", noteIdList);

  if (noteMetaRes.error) {
    console.error("[knowledge-search] note meta error", noteMetaRes.error);
    throw new Error("Search failed");
  }

  const noteMetaMap = new Map<string, any>();
  for (const n of noteMetaRes.data ?? []) noteMetaMap.set(n.id, n);

  const evidence: EvidenceItem[] = [];

  for (const n of notes) {
    const baseText =
      normalizeText(n.excerpt) ||
      normalizeText(n.content_text) ||
      normalizeText(n.title);
    evidence.push({
      kind: "note",
      noteId: n.id,
      sourceId: n.id,
      title: n.title,
      sourceUrl: n.source_url,
      siteName: n.site_name,
      snippet: makeSnippet(baseText, query),
      createdAt: n.updated_at || n.created_at,
      score: kindWeight("note") * (1 + countOccurrences(baseText, query)),
    });
  }

  for (const h of highlights) {
    const meta = noteMetaMap.get(h.note_id);
    const text = normalizeText(h.quote);
    evidence.push({
      kind: "highlight",
      noteId: h.note_id,
      sourceId: h.id,
      title: meta?.title ?? null,
      sourceUrl: meta?.source_url ?? null,
      siteName: meta?.site_name ?? null,
      snippet: makeSnippet(text, query),
      createdAt: h.created_at,
      score: kindWeight("highlight") * (1 + countOccurrences(text, query)),
    });
  }

  for (const a of annotations) {
    const meta = noteMetaMap.get(a.note_id);
    const text = normalizeText(a.content);
    evidence.push({
      kind: "annotation",
      noteId: a.note_id,
      sourceId: a.id,
      title: meta?.title ?? null,
      sourceUrl: meta?.source_url ?? null,
      siteName: meta?.site_name ?? null,
      snippet: makeSnippet(text, query),
      createdAt: a.created_at,
      score: kindWeight("annotation") * (1 + countOccurrences(text, query)),
    });
  }

  for (const t of transcripts) {
    const meta = noteMetaMap.get(t.note_id);
    const text = normalizeText(t.full_text);
    evidence.push({
      kind: "transcript",
      noteId: t.note_id,
      sourceId: t.id,
      title: meta?.title ?? null,
      sourceUrl: meta?.source_url ?? null,
      siteName: meta?.site_name ?? null,
      snippet: makeSnippet(text, query),
      createdAt: t.created_at,
      score: kindWeight("transcript") * (1 + countOccurrences(text, query)),
    });
  }

  for (const o of aiOutputs) {
    const meta = noteMetaMap.get(o.note_id);
    const text = normalizeText(o.summary) || normalizeText(o.transcript);
    evidence.push({
      kind: "ai_output",
      noteId: o.note_id,
      sourceId: o.id,
      title: meta?.title ?? null,
      sourceUrl: meta?.source_url ?? null,
      siteName: meta?.site_name ?? null,
      snippet: makeSnippet(text, query),
      createdAt: o.updated_at || o.created_at,
      score: kindWeight("ai_output") * (1 + countOccurrences(text, query)),
    });
  }

  evidence.sort((a, b) => b.score - a.score);
  return evidence.slice(0, limit);
}
