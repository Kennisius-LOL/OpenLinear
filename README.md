# openLinear

Local-first, keyboard-driven Linear alternative for solo developers. Runs as a standalone Windows `.exe` (`data/openlinear.json`) and an offline Android APK (`localStorage`) with GitHub CLI and Secret Gist sync.

## Commands

```bash
npm run dev        # Start local API server (4177) + Vite dev server
npm run build      # Typecheck (tsc -b) + production bundle (dist/)
npm run build:exe  # Package standalone Windows GUI OpenLinear.exe
npm test           # Run Node unit tests (tests/*.test.mjs)
```

## Android APK & OTA Updates

Pushing to `main` triggers `.github/workflows/build-apk.yml`, which builds `dist/`, signs the APK with `SIGNING_KEYSTORE_BASE64`, verifies the certificate fingerprint, and publishes a new GitHub Release. Installed APKs check `/releases/latest` automatically and update in place.
