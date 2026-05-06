import { describe, it, expect, beforeEach, vi } from 'vitest';

const findManyMock = vi.fn();
vi.mock('@/lib/prisma', () => ({
  prisma: {
    systemSetting: {
      findMany: (...args: unknown[]) => findManyMock(...args),
    },
  },
}));

import {
  invalidateSystemSettings,
  getMaxUploadSizeBytes,
  getAllowedMimeTypes,
  getMaxMessageLength,
  isRecordingEnabled,
  getMaxLoginAttempts,
  DEFAULT_ALLOWED_MIME_TYPES,
} from '../system-settings';

describe('system-settings helper', () => {
  beforeEach(() => {
    invalidateSystemSettings();
    findManyMock.mockReset();
  });

  it('returns default 25MB when maxUploadSize unset', async () => {
    findManyMock.mockResolvedValue([]);
    expect(await getMaxUploadSizeBytes()).toBe(25 * 1024 * 1024);
  });

  it('returns configured maxUploadSize as bytes (string value)', async () => {
    findManyMock.mockResolvedValue([{ key: 'site.maxUploadSize', value: '50' }]);
    expect(await getMaxUploadSizeBytes()).toBe(50 * 1024 * 1024);
  });

  it('falls back to default when maxUploadSize is 0 or negative', async () => {
    findManyMock.mockResolvedValue([{ key: 'site.maxUploadSize', value: '0' }]);
    expect(await getMaxUploadSizeBytes()).toBe(25 * 1024 * 1024);
  });

  it('returns default mime set when allowedFileTypes empty', async () => {
    findManyMock.mockResolvedValue([{ key: 'site.allowedFileTypes', value: '' }]);
    const set = await getAllowedMimeTypes();
    expect(set).toEqual(DEFAULT_ALLOWED_MIME_TYPES);
  });

  it('parses comma-separated extensions to mime set', async () => {
    findManyMock.mockResolvedValue([{ key: 'site.allowedFileTypes', value: 'jpg,png,pdf' }]);
    const set = await getAllowedMimeTypes();
    expect(set.has('image/jpeg')).toBe(true);
    expect(set.has('image/png')).toBe(true);
    expect(set.has('application/pdf')).toBe(true);
    expect(set.has('image/gif')).toBe(false);
  });

  it('ignores unknown extensions in allowedFileTypes', async () => {
    findManyMock.mockResolvedValue([{ key: 'site.allowedFileTypes', value: 'jpg,xyz123' }]);
    const set = await getAllowedMimeTypes();
    expect(set.has('image/jpeg')).toBe(true);
    expect(set.size).toBe(1);
  });

  it('returns default 2000 when maxMessageLength unset', async () => {
    findManyMock.mockResolvedValue([]);
    expect(await getMaxMessageLength()).toBe(2000);
  });

  it('caps maxMessageLength to absolute hard cap 2000', async () => {
    findManyMock.mockResolvedValue([{ key: 'site.maxMessageLength', value: '5000' }]);
    expect(await getMaxMessageLength()).toBe(2000);
  });

  it('returns default true when recording.enabled unset', async () => {
    findManyMock.mockResolvedValue([]);
    expect(await isRecordingEnabled()).toBe(true);
  });

  it('returns false when recording.enabled = "false"', async () => {
    findManyMock.mockResolvedValue([{ key: 'recording.enabled', value: 'false' }]);
    expect(await isRecordingEnabled()).toBe(false);
  });

  it('returns default 5 when maxLoginAttempts unset', async () => {
    findManyMock.mockResolvedValue([]);
    expect(await getMaxLoginAttempts()).toBe(5);
  });

  it('caches DB calls within TTL', async () => {
    findManyMock.mockResolvedValue([]);
    await getMaxUploadSizeBytes();
    await getMaxUploadSizeBytes();
    expect(findManyMock).toHaveBeenCalledTimes(1);
  });

  it('refetches after invalidate', async () => {
    findManyMock.mockResolvedValue([]);
    await getMaxUploadSizeBytes();
    invalidateSystemSettings();
    await getMaxUploadSizeBytes();
    expect(findManyMock).toHaveBeenCalledTimes(2);
  });
});
