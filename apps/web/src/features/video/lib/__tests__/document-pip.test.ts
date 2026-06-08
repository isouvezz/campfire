// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { isDocumentPiPSupported, requestPiPWindow } from '../document-pip';

type W = Window & { documentPictureInPicture?: unknown };

describe('document-pip', () => {
  afterEach(() => {
    delete (window as W).documentPictureInPicture;
  });

  it('미지원(documentPictureInPicture 없음): isSupported=false, requestPiPWindow=null', async () => {
    expect(isDocumentPiPSupported()).toBe(false);
    await expect(requestPiPWindow()).resolves.toBeNull();
  });

  it('지원 환경: isDocumentPiPSupported=true', () => {
    (window as W).documentPictureInPicture = { requestWindow: async () => ({}), window: null };
    expect(isDocumentPiPSupported()).toBe(true);
  });

  it('requestWindow가 reject되면 null 반환(거부/활성화 없음 안전 처리)', async () => {
    (window as W).documentPictureInPicture = {
      requestWindow: () => Promise.reject(new Error('no activation')),
      window: null,
    };
    await expect(requestPiPWindow()).resolves.toBeNull();
  });
});
