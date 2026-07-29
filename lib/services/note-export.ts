// lib/services/note-export.ts
// 将一条笔记序列化为 md / srt / json。由 `/api/notes/[id]/export` 与 MCP export_note 工具共享。
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { ServiceError } from "@/lib/services/errors";

type Db = SupabaseClient<Database>;

export type ExportFormat = "md" | "srt" | "json";

export interface ExportResult {
  body: string;
  mime: string;
  filename: string;
}

interface TranscriptSeg {
  start: number;
  end: number;
  text: string;
  speaker?: string;
}
interface ChapterSeg {
  start: number;
  end: number;
  title: string;
  summary?: string;
}
interface AudioResult {
  transcript?: TranscriptSeg[];
  chapters?: ChapterSeg[];
  summary?: string;
  keywords?: string[];
}

/**
 * 导出笔记。视频笔记含逐字稿/章节/概要；文章笔记 md 含正文与用户笔记。
 * 笔记不存在或无权访问抛 ServiceError(404)。
 */
export async function exportNote(
  db: Db,
  userId: string,
  noteId: string,
  format: ExportFormat
): Promise<ExportResult> {
  // notes ↔ video_jobs 有两条 FK；显式指定 notes.video_job_id → video_jobs.id
  const { data: note, error } = await db
    .from("notes")
    .select("*, video_job:video_jobs!notes_video_job_id_fkey(*)")
    .eq("id", noteId)
    .eq("user_id", userId)
    .single();

  if (error || !note) {
    throw new ServiceError(error?.message || "not found", error?.code === "PGRST116" ? 404 : 500);
  }

  const videoJobRaw = (note as { video_job?: unknown }).video_job;
  const videoJob = Array.isArray(videoJobRaw)
    ? (videoJobRaw[0] as { audio_result?: AudioResult } | undefined)
    : (videoJobRaw as { audio_result?: AudioResult } | null | undefined);
  const audio = videoJob?.audio_result ?? null;
  const safeTitle = ((note as any).title || "note").replace(/[^\w一-鿿 -]/g, "_");

  if (format === "srt") {
    return {
      body: buildSrt(audio?.transcript ?? []),
      mime: "text/plain; charset=utf-8",
      filename: `${safeTitle}.srt`,
    };
  }
  if (format === "json") {
    return {
      body: JSON.stringify(note, null, 2),
      mime: "application/json; charset=utf-8",
      filename: `${safeTitle}.json`,
    };
  }
  return {
    body: buildMarkdown(note as NoteRow, audio),
    mime: "text/markdown; charset=utf-8",
    filename: `${safeTitle}.md`,
  };
}

function pad(n: number, w = 2) {
  return n.toString().padStart(w, "0");
}
function formatMmSs(t: number) {
  return `${pad(Math.floor(t / 60))}:${pad(Math.floor(t % 60))}`;
}
function formatSrtTime(t: number) {
  const h = pad(Math.floor(t / 3600));
  const m = pad(Math.floor((t % 3600) / 60));
  const s = pad(Math.floor(t % 60));
  const ms = pad(Math.floor((t % 1) * 1000), 3);
  return `${h}:${m}:${s},${ms}`;
}

function buildSrt(transcript: TranscriptSeg[]) {
  if (!transcript.length) return "";
  return transcript
    .map(
      (s, i) => `${i + 1}\n${formatSrtTime(s.start)} --> ${formatSrtTime(s.end)}\n${s.text}\n`
    )
    .join("\n");
}

interface NoteRow {
  title?: string | null;
  source_url?: string | null;
  content_text?: string | null;
  user_notes?: unknown;
}

function buildMarkdown(note: NoteRow, audio: AudioResult | null): string {
  const lines: string[] = [];
  lines.push(`# ${note.title || "未命名笔记"}`);
  lines.push("");
  if (note.source_url) {
    lines.push(`**原始链接**：${note.source_url}`);
    lines.push("");
  }
  if (audio?.keywords?.length) {
    lines.push("## 关键词", "", audio.keywords.join(" · "), "");
  }
  if (audio?.summary) {
    lines.push("## 全文概要", "", audio.summary, "");
  }
  if (audio?.chapters?.length) {
    lines.push("## 章节速览", "");
    for (const c of audio.chapters) lines.push(`- **${formatMmSs(c.start)}** ${c.title}`);
    lines.push("");
  }
  if (audio?.transcript?.length) {
    lines.push("## 原文逐字稿", "");
    for (const s of audio.transcript) {
      const speaker = s.speaker ? ` 发言人 ${s.speaker}` : "";
      lines.push(`**[${formatMmSs(s.start)}]**${speaker} ${s.text}`);
      lines.push("");
    }
  }
  // 文章类笔记（无音频）：附正文
  if (!audio && note.content_text) {
    lines.push("## 正文", "", note.content_text, "");
  }
  if (note.user_notes) {
    lines.push("## 我的笔记", "");
    lines.push(tiptapJsonToMarkdown(note.user_notes));
    lines.push("");
  }
  return lines.join("\n");
}

function tiptapJsonToMarkdown(json: unknown): string {
  if (!json) return "";
  return serialize(json as TiptapNode);
}

interface TiptapNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string }>;
  content?: TiptapNode[];
}

function serialize(node: TiptapNode | null | undefined): string {
  if (!node) return "";
  switch (node.type) {
    case "doc":
      return (node.content ?? []).map((n) => serialize(n)).join("\n\n");
    case "paragraph":
      return (node.content ?? []).map((n) => serialize(n)).join("");
    case "heading": {
      const level = (node.attrs?.level as number) ?? 2;
      const text = (node.content ?? []).map((n) => serialize(n)).join("");
      return `${"#".repeat(level)} ${text}`;
    }
    case "text": {
      let text = node.text ?? "";
      for (const mark of node.marks ?? []) {
        if (mark.type === "bold") text = `**${text}**`;
        else if (mark.type === "italic") text = `*${text}*`;
        else if (mark.type === "code") text = `\`${text}\``;
      }
      return text;
    }
    case "bulletList":
      return (node.content ?? [])
        .map((li) => `- ${(li.content ?? []).map((n) => serialize(n)).join(" ")}`)
        .join("\n");
    case "orderedList":
      return (node.content ?? [])
        .map((li, i) => `${i + 1}. ${(li.content ?? []).map((n) => serialize(n)).join(" ")}`)
        .join("\n");
    case "listItem":
      return (node.content ?? []).map((n) => serialize(n)).join("");
    case "timeReference": {
      const t = (node.attrs?.videoTime as number) ?? 0;
      const speakerLabel = node.attrs?.speakerLabel as string | undefined;
      const excerpt = (node.attrs?.excerpt as string) ?? "";
      const speaker = speakerLabel ? `(${speakerLabel}) ` : "";
      return `> **[${formatMmSs(t)}]** ${speaker}${excerpt}`;
    }
    case "keyframeReference": {
      const ts = (node.attrs?.timestamp as number) ?? 0;
      const imageUrl = (node.attrs?.imageUrl as string) ?? "";
      return `![关键帧 ${formatMmSs(ts)}](${imageUrl})`;
    }
    case "timestamp": {
      const t = (node.attrs?.time as number) ?? 0;
      return `[${formatMmSs(t)}]`;
    }
    case "horizontalRule":
      return "---";
    case "codeBlock": {
      const lang = (node.attrs?.language as string) ?? "";
      const code = (node.content ?? []).map((n) => n.text ?? "").join("");
      return `\`\`\`${lang}\n${code}\n\`\`\``;
    }
    default:
      return Array.isArray(node.content)
        ? node.content.map((n) => serialize(n)).join("")
        : "";
  }
}
