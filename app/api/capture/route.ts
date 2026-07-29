import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { captureContent } from "@/lib/services/content-capture";

export async function POST(request: NextRequest) {
  try {
    const { noteId, url } = await request.json();

    if (!noteId || !url) {
      return NextResponse.json(
        { error: "noteId and url are required" },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // 验证笔记属于当前用户
    const { data: note, error: noteError } = await supabase
      .from("notes")
      .select("id, user_id")
      .eq("id", noteId)
      .eq("user_id", user.id)
      .single();

    if (noteError || !note) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    try {
      const captured = await captureContent(url);

      const updateData: Record<string, unknown> = {
        title: captured.title,
        excerpt: captured.excerpt,
        cover_image_url: captured.coverImageUrl,
        site_name: captured.siteName,
        content_text: captured.contentText,
        content_html: captured.contentHtml,
        author: captured.author,
        published_at: captured.publishedAt,
        captured_at: new Date().toISOString(),
      };

      if (captured.contentType === "video") {
        updateData.media_url = captured.mediaUrl;
        updateData.content_type = "video";
      }

      const { error: updateError } = await supabase
        .from("notes")
        // updateData 是动态构造的部分字段集合，绕过严格的列白名单检查
        .update(updateData as never)
        .eq("id", noteId);

      if (updateError) throw updateError;

      return NextResponse.json({
        success: true,
        hasMetadata: !!captured.contentHtml,
        isVideo: captured.contentType === "video",
      });
    } catch (fetchError) {
      const message = fetchError instanceof Error ? fetchError.message : "capture failed";
      console.error("Content fetch error:", fetchError);
      return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to capture content";
    console.error("Capture error:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
