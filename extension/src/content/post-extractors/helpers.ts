// 图文提取器公用工具：把「文案 + 图片列表」组装成文章 HTML/文本。

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, '&quot;');
}

/** 文案按空行/换行拆成段落 <p>，所有图片以 no-referrer 输出，绕过防盗链。 */
export function buildImageTextHtml(caption: string, images: string[]): string {
  const parts: string[] = [];

  for (const line of (caption || '').split(/\n+/)) {
    const t = line.trim();
    if (t) parts.push(`<p>${escapeHtml(t)}</p>`);
  }

  for (const src of images) {
    parts.push(
      `<figure><img src="${escapeAttr(src)}" referrerpolicy="no-referrer" loading="lazy" /></figure>`,
    );
  }

  return parts.join('\n');
}

/** 取文案前 N 字作为摘要。 */
export function makeExcerpt(caption: string, max = 200): string {
  return (caption || '').replace(/\s+/g, ' ').trim().slice(0, max);
}
