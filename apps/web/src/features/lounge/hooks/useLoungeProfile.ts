'use client';
import { useCallback, useState } from 'react';

export interface LoungeProfile {
  character: string;
  colorHue: number;
}

/**
 * 본인 라운지 profile (캐릭터·색상) 상태 + 서버 저장.
 * 초기값은 session.user.loungeCharacter / loungeColorHue에서 props로 받음.
 */
export function useLoungeProfile(initial: LoungeProfile): {
  profile: LoungeProfile;
  setProfile: (next: LoungeProfile) => Promise<void>;
  isSaving: boolean;
} {
  const [profile, setLocalProfile] = useState<LoungeProfile>(initial);
  const [isSaving, setIsSaving] = useState(false);

  const setProfile = useCallback(async (next: LoungeProfile) => {
    setLocalProfile(next);  // optimistic
    setIsSaving(true);
    try {
      const res = await fetch('/api/v1/users/me/lounge-profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loungeCharacter: next.character, loungeColorHue: next.colorHue }),
      });
      if (!res.ok) {
        throw new Error('save failed');
      }
    } finally {
      setIsSaving(false);
    }
  }, []);

  return { profile, setProfile, isSaving };
}
