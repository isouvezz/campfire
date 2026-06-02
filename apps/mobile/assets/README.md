# 앱 아이콘 / 스플래시 에셋

`icon.png`(1024×1024)가 단일 소스. 여기서 iOS·Android 전 사이즈를 생성한다.

## 재생성
```bash
cd apps/mobile
pnpm exec capacitor-assets generate --iconBackgroundColor '#1b1640' --iconBackgroundColorDark '#1b1640'
pnpm exec cap sync
```

> 주의: 루트 `.gitignore`의 전역 `*.png` 규칙으로 **생성된 아이콘/스플래시 PNG는 git에 추적되지 않는다**(소스 `icon.png`만 force-add). 새 체크아웃에서는 위 명령으로 재생성해야 네이티브 빌드에 아이콘이 들어간다.
