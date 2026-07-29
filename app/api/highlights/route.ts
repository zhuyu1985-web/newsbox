import { createClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import { createHighlight, listHighlights } from "@/lib/services/highlights-write";
import { ServiceError, statusFromError } from "@/lib/services/errors";

export async function POST(request: Request) {
  try {
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "未授权" }, { status: 401 });
    }

    const body = await request.json();
    try {
      const highlight = await createHighlight(supabase, user.id, {
        note_id: body.note_id,
        quote: body.quote,
        color: body.color,
        range_data: body.range_data,
        range_start: body.range_start,
        range_end: body.range_end,
        timecode: body.timecode,
        screenshot_url: body.screenshot_url,
      });
      return NextResponse.json({ success: true, highlight });
    } catch (err) {
      if (err instanceof ServiceError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }
  } catch (error) {
    console.error("创建高亮出错:", error);
    return NextResponse.json(
      { error: "服务器错误", details: error instanceof Error ? error.message : "未知错误" },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "未授权" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const note_id = searchParams.get("note_id");

    if (!note_id) {
      return NextResponse.json({ error: "缺少 note_id 参数" }, { status: 400 });
    }

    try {
      const highlights = await listHighlights(supabase, user.id, note_id);
      return NextResponse.json({ success: true, highlights });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "获取高亮失败" },
        { status: statusFromError(err) }
      );
    }
  } catch (error) {
    console.error("获取高亮出错:", error);
    return NextResponse.json(
      { error: "服务器错误", details: error instanceof Error ? error.message : "未知错误" },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  try {
    const supabase = await createClient();

    // 检查用户认证
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "未授权" }, { status: 401 });
    }

    const body = await request.json();
    const { id, color } = body;

    if (!id || !color) {
      return NextResponse.json(
        { error: "缺少必填字段" },
        { status: 400 }
      );
    }

    // 更新高亮
    const { error: updateError } = await supabase
      .from("highlights")
      .update({ color })
      .eq("id", id)
      .eq("user_id", user.id);

    if (updateError) {
      console.error("更新高亮失败:", updateError);
      return NextResponse.json(
        { error: "更新高亮失败", details: updateError.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("更新高亮出错:", error);
    return NextResponse.json(
      { error: "服务器错误", details: error instanceof Error ? error.message : "未知错误" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const supabase = await createClient();

    // 检查用户认证
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "未授权" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const highlight_id = searchParams.get("id");

    if (!highlight_id) {
      return NextResponse.json(
        { error: "缺少 highlight_id 参数" },
        { status: 400 }
      );
    }

    // 删除高亮（RLS 会确保只能删除自己的）
    const { error: deleteError } = await supabase
      .from("highlights")
      .delete()
      .eq("id", highlight_id)
      .eq("user_id", user.id);

    if (deleteError) {
      console.error("删除高亮失败:", deleteError);
      return NextResponse.json(
        { error: "删除高亮失败", details: deleteError.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("删除高亮出错:", error);
    return NextResponse.json(
      { error: "服务器错误", details: error instanceof Error ? error.message : "未知错误" },
      { status: 500 }
    );
  }
}
