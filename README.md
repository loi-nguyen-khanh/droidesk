# DroidDesk

DroidDesk is a macOS desktop application built with Rust and Tauri for Android device testing, screen mirroring, session recording, and live logcat inspection over ADB.

## Features

- Simple and Advanced Views: The app opens with only the device screen and its buttons. The Advanced button loads the recorder, logcat, and Drive upload; logcat runs only while that panel is open.
- Screen Mirroring: Real-time Android display streaming with interactive touch, click, drag, and keyboard input forwarding via ADB.
- Screen and Audio Recording: Capture screen and device/microphone audio with wallclock time synchronization.
- Live Logcat Console: Real-time log stream with buffer controls, search filtering, and automatic Android Studio-compatible session export.
- Connection Management: Automatic USB device detection and wireless ADB pairing over IP and port.
- Keymapping: Support for custom Vysor-compatible JSON button configurations and navigation shortcuts.
- Cloud Upload: Direct session upload (video recordings and logcat dumps) to Google Drive via OAuth2.

## Prerequisites

- macOS 13.3 or higher (the screen mirror uses the WebCodecs hardware decoder)
- [Rust](https://rustup.rs) (the version in `rust-toolchain.toml` is installed automatically)
- Node.js 18 or higher
- npm 9 or higher
- Android SDK Platform-Tools (`adb` must be installed and available in PATH or at standard SDK paths)
- FFmpeg (required for recording only: `brew install ffmpeg`)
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

### 4. Test

```bash
npm test
```

### 5. Build and package

```bash
npm run build              # DroidDesk.app for this Mac's architecture
npm run package            # .app and .dmg
npm run package:universal  # .app and .dmg for Apple Silicon and Intel
```

Output goes to `src-tauri/target/release/bundle/` (`src-tauri/target/universal-apple-darwin/release/bundle/` for universal builds).

## Project Structure

```text
├── build/icon.png         # Source image for the app icon
├── src/
│   ├── renderer/          # React frontend (Vite, Tailwind CSS)
│   │   ├── api.ts         # Typed wrapper around the Rust commands
│   │   └── screenDecoder.ts  # H.264 decoding and drawing (WebCodecs)
│   └── types/             # Shared TypeScript types
└── src-tauri/             # Rust backend
    ├── src/
    │   ├── main.rs        # Commands, app state, shutdown
    │   ├── process.rs     # Tool lookup and child process supervision
    │   ├── devices.rs     # Device list and wireless connection
    │   ├── input.rs       # Touch, key and text input
    │   ├── mirror.rs      # Screen stream
    │   ├── h264.rs        # Splits the H.264 stream into frames
    │   ├── logcat.rs      # Live logcat, log files, Android Studio JSON
    │   ├── record.rs      # Screen and microphone recording
    │   ├── drive.rs       # Google Drive sign-in and upload
    │   ├── config.rs      # Vysor-compatible configuration
    │   └── mic.rs         # macOS microphone permission
    └── tauri.conf.json    # Window, security and bundle settings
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
