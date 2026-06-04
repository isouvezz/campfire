import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../main/ipc';

export interface PickerSource {
  id: string;
  name: string;
  type: 'screen' | 'window';
  thumbnail: string; // dataURL
}
export interface PickerPayload {
  sources: PickerSource[];
  allowAudio: boolean;
}

const api = {
  /** 메인 → 모달: 소스 목록 + 오디오 허용 여부. */
  onSources(cb: (payload: PickerPayload) => void): void {
    ipcRenderer.on(IPC.pickerSources, (_e, payload: PickerPayload) => cb(payload));
  },
  /** 모달 → 메인: 선택한 소스. */
  choose(sourceId: string, withAudio: boolean): void {
    ipcRenderer.send(IPC.pickerChoose, { sourceId, withAudio });
  },
  /** 모달 → 메인: 취소. */
  cancel(): void {
    ipcRenderer.send(IPC.pickerChoose, null);
  },
};

contextBridge.exposeInMainWorld('campfirePicker', api);
export type CampfirePickerApi = typeof api;
