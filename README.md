# GZCLP Tracker iOS (React Native / Expo)

Native React Native/Expo version of the GZCLP RPG tracker with workout progression, RPG-style UI, persistent storage, and JSON backup import/export.

## Run

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start Expo:
   ```bash
   npm run start
   ```
3. Launch iOS simulator:
   ```bash
   npm run ios
   ```

## Included features

- RPG header polish: rank badge, streak fire indicator, level + XP progress bar.
- Workout flow with compact tier cards, scheme labels (e.g., `5x3+`), and blank numeric rep inputs.
- Full progression logic with PR detection and XP/streak bonus logic.
- Persistent quick rest timer in workout footer with auto-hide after completion.
- History log with PR callouts.
- Armory/settings with base weight calibration.
- Native JSON backup export/import using Expo sharing + document picker.
- Persisted state using AsyncStorage.
