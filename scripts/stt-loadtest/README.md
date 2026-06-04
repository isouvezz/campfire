# STT 용량 측정 하니스

목적: 현재 호스트(4vCPU/8GB)에서 S(컨테이너당 강의)·M(호스트당 컨테이너)을 측정.

## 준비
- `npm i ws` (또는 워크스페이스 ws 사용)
- 48kHz raw PCM 샘플 `sample.raw` 준비 (기존 STT 픽스처 재사용, 없으면 짧은 음성 한 토막을 48kHz mono 16bit raw로 변환: `ffmpeg -i in.wav -ar 48000 -ac 1 -f s16le sample.raw`)

## S 측정 (컨테이너 1개)
스트림을 1→2→3…로 올리며 recv 지연/error 관찰. 지연이 급증하거나 error가 나오기 직전 = S.
```
node load.mjs --url wss://stt.campfire.likelion.net/daglo-1 --streams 3 --seconds 120 --sample sample.raw > s3.csv
```
호스트에서 병행: `docker stats daglo-vosk-server --no-stream` 주기 캡처.

## M 측정 (컨테이너 N개)
daglo-1..N을 띄우고 각각 S개 스트림 부하. 호스트 RAM/CPU가 포화되기 직전 = M.

## 결과 → env 반영
`STT_SLOTS_PER_CONTAINER=S`, `STT_MAX_CONTAINERS=M`으로 교체 후 재배포(코드 수정 없음).
