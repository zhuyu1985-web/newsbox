import type { IPostExtractor, ExtractedContent } from './base';
import { DouyinNoteExtractor } from './douyin-note';
import { XiaohongshuNoteExtractor } from './xiaohongshu-note';

const REGISTRY: IPostExtractor[] = [
  new DouyinNoteExtractor(),
  new XiaohongshuNoteExtractor(),
];

export function findPostExtractor(
  url: string,
  doc: Document = document,
): IPostExtractor | null {
  return REGISTRY.find((e) => e.matches(url, doc)) ?? null;
}

/**
 * 尝试用平台图文提取器解析当前页面。
 * 未命中或解析失败均返回 null，交由调用方回退到通用抽取。
 */
export async function extractPost(
  url: string,
  doc: Document = document,
): Promise<ExtractedContent | null> {
  const extractor = findPostExtractor(url, doc);
  if (!extractor) return null;
  try {
    return await extractor.extract();
  } catch {
    return null;
  }
}

export type { IPostExtractor, ExtractedContent } from './base';
export { PostExtractionError } from './base';
