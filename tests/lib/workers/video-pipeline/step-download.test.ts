// tests/lib/workers/video-pipeline/step-download.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  markStepMock,
  incrementRetryMock,
  uploadMock,
  fetchMock,
  existsMock,
  isStaleMock,
  noteUpdateMock,
} = vi.hoisted(() => ({
  markStepMock: vi.fn(),
  incrementRetryMock: vi.fn(),
  uploadMock: vi.fn(),
  fetchMock: vi.fn(),
  existsMock: vi.fn(),
  isStaleMock: vi.fn(() => false),
  noteUpdateMock: vi.fn(() => ({ eq: vi.fn() })),
}));

vi.stubGlobal('fetch', fetchMock);

vi.mock('@/lib/workers/video-pipeline/db', () => ({
  markStep: markStepMock,
  incrementRetry: incrementRetryMock,
  isStale: () => isStaleMock(),
}));

vi.mock('@/lib/storage', () => ({
  getStorageProvider: () => ({
    upload: uploadMock,
    exists: existsMock,
    getPublicUrl: (k: string) => `https://cos.example.com/${k}`,
  }),
  buildStorageKey: (input: any) => `${input.userId}/${input.kind}/2026/05/12/abc.${input.ext}`,
}));

vi.mock('@/lib/supabase/server-service', () => ({
  createServiceClient: () => ({
    from: () => ({ update: noteUpdateMock }),
  }),
}));

import { runDownloadStep } from '@/lib/workers/video-pipeline/step-download';

const baseJob = {
  id: 'j1',
  user_id: 'u1',
  source_video_url: 'https://platform.com/v.mp4',
  request_headers: { Referer: 'https://platform.com' },
  download_strategy: 'server' as const,
  download_status: 'pending' as const,
  updated_at: new Date().toISOString(),
};

describe('runDownloadStep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // clearAllMocks 只清调用记录、不重置实现，显式复位可控 mock 的默认行为避免跨用例泄漏
    isStaleMock.mockReturnValue(false);
    existsMock.mockReset();
    noteUpdateMock.mockReturnValue({ eq: vi.fn() });
  });

  it('downloads and uploads to COS, marks done', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: () => 'video/mp4' },
      arrayBuffer: async () => new ArrayBuffer(1024),
    });
    uploadMock.mockResolvedValueOnce({
      url: 'https://cos.example.com/u1/videos/2026/05/12/abc.mp4',
      key: 'u1/videos/2026/05/12/abc.mp4',
      size: 1024,
    });
    await runDownloadStep(baseJob as any);
    expect(markStepMock).toHaveBeenCalledWith('j1', 'download', 'in_progress');
    expect(uploadMock).toHaveBeenCalledWith(expect.objectContaining({
      contentType: expect.any(String),
    }));
    expect(markStepMock).toHaveBeenLastCalledWith('j1', 'download', 'done', expect.objectContaining({
      cos_key: 'u1/videos/2026/05/12/abc.mp4',
      cos_url: expect.stringContaining('cos.example.com'),
      size_bytes: 1024,
    }));
  });

  it('skips when download_status is done', async () => {
    await runDownloadStep({ ...baseJob, download_status: 'done' } as any);
    expect(markStepMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('skips when strategy is browser (插件代下载)', async () => {
    await runDownloadStep({ ...baseJob, download_strategy: 'browser' } as any);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe('browser self-heal (lost video-upload-done callback)', () => {
    const browserJob = {
      ...baseJob,
      download_strategy: 'browser' as const,
      download_status: 'in_progress' as const,
      note_id: 'n1',
      cos_key: 'u1/videos/2026/07/03/video.m4s',
      audio_cos_key: 'u1/videos/2026/07/03/audio.m4s',
    };

    it('does nothing while not stale (avoids racing in-flight upload)', async () => {
      isStaleMock.mockReturnValue(false);
      await runDownloadStep(browserJob as any);
      expect(existsMock).not.toHaveBeenCalled();
      expect(markStepMock).not.toHaveBeenCalled();
    });

    it('finalizes when stale and both DASH tracks exist in COS', async () => {
      isStaleMock.mockReturnValue(true);
      existsMock.mockResolvedValue(true); // video + audio both exist
      await runDownloadStep(browserJob as any);
      expect(markStepMock).toHaveBeenCalledWith('j1', 'download', 'done', {
        cos_url: 'https://cos.example.com/u1/videos/2026/07/03/video.m4s',
        audio_cos_url: 'https://cos.example.com/u1/videos/2026/07/03/audio.m4s',
      });
      expect(noteUpdateMock).toHaveBeenCalledWith({
        media_url: 'https://cos.example.com/u1/videos/2026/07/03/video.m4s',
      });
    });

    it('does not finalize when the video object is missing', async () => {
      isStaleMock.mockReturnValue(true);
      existsMock.mockResolvedValueOnce(false); // video missing
      await runDownloadStep(browserJob as any);
      expect(markStepMock).not.toHaveBeenCalled();
    });

    it('does not finalize DASH job when audio track is missing (would yield silent video)', async () => {
      isStaleMock.mockReturnValue(true);
      existsMock
        .mockResolvedValueOnce(true)   // video exists
        .mockResolvedValueOnce(false); // audio missing
      await runDownloadStep(browserJob as any);
      expect(markStepMock).not.toHaveBeenCalled();
    });

    it('finalizes single-track job (no audio_cos_key) without audio_cos_url', async () => {
      isStaleMock.mockReturnValue(true);
      existsMock.mockResolvedValue(true);
      await runDownloadStep({ ...browserJob, audio_cos_key: null } as any);
      expect(markStepMock).toHaveBeenCalledWith('j1', 'download', 'done', {
        cos_url: 'https://cos.example.com/u1/videos/2026/07/03/video.m4s',
      });
    });
  });

  it('marks need_browser_fallback on 403 (anti-hotlink)', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403, statusText: 'Forbidden' });
    await runDownloadStep(baseJob as any);
    expect(markStepMock).toHaveBeenLastCalledWith('j1', 'download', 'need_browser_fallback', expect.any(Object));
  });

  it('marks failed and increments retry on 5xx', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 502, statusText: 'Bad Gateway' });
    await runDownloadStep(baseJob as any);
    // 失败与退避重试合并为单次 markStep（见 db.ts markStep 的 incrementRetry 选项）
    expect(markStepMock).toHaveBeenLastCalledWith(
      'j1',
      'download',
      'failed',
      expect.objectContaining({ download_error: expect.stringContaining('502') }),
      { incrementRetry: true },
    );
  });
});
