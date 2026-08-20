# DroidDesk

DroidDesk is an Electron-based desktop application for Android device testing, screen mirroring, session recording, and live logcat inspection over ADB.

## Features

- Screen Mirroring: Real-time Android display streaming with interactive touch, click, drag, and keyboard input forwarding via ADB.
- Screen and Audio Recording: Capture screen and device/microphone audio with wallclock time synchronization.
- Live Logcat Console: Real-time log stream with buffer controls, search filtering, and automatic Android Studio-compatible session export.
- Connection Management: Automatic USB device detection and wireless ADB pairing over IP and port.
- Keymapping: Support for custom Vysor-compatible JSON button configurations and navigation shortcuts.
- Cloud Upload: Direct session upload (video recordings and logcat dumps) to Google Drive via OAuth2.

## Prerequisites

- Node.js 18 or higher
- npm 9 or higher
- Android SDK Platform-Tools (`adb` must be installed and available in PATH or at standard SDK paths)
- FFmpeg (required for screen and audio encoding pipeline)
- Android device with USB Debugging enabled

## Getting Started

### 1. Clone the repository

```bash
git clone https://github.com/loi-nguyen-khanh/droidesk.git
cd droidesk
```

### 2. Install dependencies

```bash
npm install
```

### 3. Run in development mode

```bash
npm run dev
```

### 4. Build and package

Build the production assets:

```bash
npm run build
```

Package the application executable (macOS DMG / Zip):

```bash
npm run package
```

Packaged installers will be generated in the `release/` directory.

## Project Structure

```text
├── build/                 # Application build assets and icons
├── scripts/               # Build hooks and packaging scripts
├── src/
│   ├── main/              # Electron main process (ADB service, Drive service, IPC)
│   ├── preload/           # Electron preload scripts and context bridge
│   ├── renderer/          # React frontend (Vite, Tailwind CSS, components)
│   └── types/             # Shared TypeScript type definitions
├── index.html             # Main renderer entry HTML
├── package.json           # Scripts and dependency definitions
├── tsconfig.json          # TypeScript compiler configuration
└── vite.config.ts         # Vite build configuration with Electron plugins
```

## Configuration

### Google Drive Integration
To enable direct uploads to Google Drive, configure OAuth2 client credentials in the application Drive settings modal or place `drive_credentials.json` under `~/.config/droiddesk/`.

### Custom Vysor Shortcuts
Custom navigation keys and hardware buttons can be configured directly in the Vysor Config modal within the app.

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.

## Author

- Loi Nguyen
- Email: khanhloi2502@gmail.com
