import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useObjectUrl } from '../../src/client/lib/object-url';

let n = 0;
beforeEach(() => {
  n = 0;
  URL.createObjectURL ??= () => '';
  URL.revokeObjectURL ??= () => {};
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++n}`);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('is null without a blob and creates nothing', () => {
  const { result } = renderHook(() => useObjectUrl(null));
  expect(result.current).toBeNull();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

it('creates a URL, replaces it when the blob changes and revokes on unmount', () => {
  const a = new Blob(['a']);
  const b = new Blob(['b']);
  const { result, rerender, unmount } = renderHook(({ blob }) => useObjectUrl(blob), { initialProps: { blob: a } });
  expect(result.current).toBe('blob:1');
  rerender({ blob: b });
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
  expect(result.current).toBe('blob:2');
  unmount();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:2');
});
