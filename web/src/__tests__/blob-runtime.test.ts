import { describe, expect, it } from 'vitest';

// Keep the real jsdom/Vitest Blob bridge covered: mocking createObjectURL
// would let an incompatible test runtime hide failures in the publish flow.
const pngHeader = [0x89, 0x50, 0x4e, 0x47];

function imageFile() {
  return new File([new Uint8Array(pngHeader)], 'fixture.png', { type: 'image/png' });
}

describe('browser upload test runtime', () => {
  it('preserves file bytes in an object URL and revokes the URL after use', async () => {
    const url = URL.createObjectURL(imageFile());
    try {
      expect(url).toMatch(/^blob:/);
      const response = await fetch(url);
      expect(response.headers.get('content-type')).toBe('image/png');
      expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(pngHeader);
    } finally {
      URL.revokeObjectURL(url);
    }
    await expect(fetch(url)).rejects.toThrow();
  });

  it('preserves file bytes when constructing a Request body', async () => {
    const request = new Request('https://example.invalid/upload', {
      method: 'POST',
      body: imageFile(),
    });
    expect(request.headers.get('content-type')).toBe('image/png');
    expect(Array.from(new Uint8Array(await request.arrayBuffer()))).toEqual(pngHeader);
  });
});
