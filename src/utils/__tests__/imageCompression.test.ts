import { describe, expect, it, vi } from 'vitest';
import { estimateDataUrlBytes, formatBytesCompact, splitDataUrl } from '../imageCompression';

describe('imageCompression utilities', () => {
  it('splits data URLs into mimeType and base64 payload', () => {
    const res = splitDataUrl('data:image/webp;base64,UklGRh4AAABXRUJQ');
    expect(res).toEqual({
      mimeType: 'image/webp',
      base64: 'UklGRh4AAABXRUJQ',
    });
  });

  it('estimates decoded byte length from base64 data URLs', () => {
    // "hello" in base64 is "aGVsbG8=" (5 bytes)
    expect(estimateDataUrlBytes('data:image/jpeg;base64,aGVsbG8=')).toBe(5);
    expect(formatBytesCompact(512)).toBe('512 B');
    expect(formatBytesCompact(81920)).toBe('80 KB');
  });

  it('falls back to image/jpeg when canvas.toDataURL("image/webp") returns PNG', async () => {
    const { prepareImageForVisionAndStorage } = await import('../imageCompression');

    // Mock Image to immediately fire onload with dimensions
    const OriginalImage = globalThis.Image;
    class MockImage {
      naturalWidth = 1000;
      naturalHeight = 800;
      width = 1000;
      height = 800;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        setTimeout(() => this.onload?.(), 0);
      }
    }
    vi.stubGlobal('Image', MockImage);

    // Mock canvas returning PNG when WebP is requested, and JPEG when JPEG is requested
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => ({
            fillStyle: '',
            fillRect: vi.fn(),
            drawImage: vi.fn(),
          }),
          toDataURL: (mime: string) => {
            if (mime === 'image/webp') {
              return 'data:image/png;base64,iVBORw0KGgo=';
            }
            return 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
          },
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tagName);
    });

    try {
      const fakeFile = new File(['abc'], 'pyq.png', { type: 'image/png' });
      const prepared = await prepareImageForVisionAndStorage(fakeFile);
      expect(prepared.compressedMimeType).toBe('image/jpeg');
      expect(prepared.compressedDataUrl.startsWith('data:image/jpeg')).toBe(true);
      expect(prepared.visionMimeType).toBe('image/jpeg');
    } finally {
      vi.stubGlobal('Image', OriginalImage);
      vi.restoreAllMocks();
    }
  });

  it('formats Vault file sizes compactly across B, KB, and MB and prepares high-clarity Vault images <= 450 KB', async () => {
    const {
      MAX_CLOUD_INLINE_BYTES,
      formatVaultFileSize,
      prepareVaultImageFile,
    } = await import('../imageCompression');

    expect(MAX_CLOUD_INLINE_BYTES).toBe(450 * 1024);
    expect(formatVaultFileSize(512)).toBe('512 B');
    expect(formatVaultFileSize(128 * 1024)).toBe('128 KB');
    expect(formatVaultFileSize(2.5 * 1024 * 1024)).toBe('2.5 MB');

    const OriginalImage = globalThis.Image;
    class MockLargeImage {
      naturalWidth = 3600;
      naturalHeight = 2400;
      width = 3600;
      height = 2400;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        setTimeout(() => this.onload?.(), 0);
      }
    }
    vi.stubGlobal('Image', MockLargeImage);

    let capturedWidth = 0;
    let capturedHeight = 0;
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName === 'canvas') {
        const mockCanvas = {
          width: 0,
          height: 0,
          getContext: () => ({
            fillStyle: '',
            fillRect: vi.fn(),
            drawImage: (_img: unknown, _x: number, _y: number, w: number, h: number) => {
              capturedWidth = w;
              capturedHeight = h;
            },
          }),
          toDataURL: () => 'data:image/webp;base64,UklGRh4AAABXRUJQ',
        };
        return mockCanvas as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tagName);
    });

    try {
      const fakeFile = new File(['mock-image-bytes'], 'trends.png', { type: 'image/png' });
      const prepared = await prepareVaultImageFile(fakeFile);
      expect(capturedWidth).toBe(1800);
      expect(capturedHeight).toBe(1200);
      expect(prepared.blob).toBeInstanceOf(Blob);
      expect(prepared.mimeType).toBe('image/webp');
      expect(prepared.dataUrl.startsWith('data:image/webp')).toBe(true);
      expect(prepared.sizeBytes).toBeLessThanOrEqual(MAX_CLOUD_INLINE_BYTES);
    } finally {
      vi.stubGlobal('Image', OriginalImage);
      vi.restoreAllMocks();
    }
  });
});
