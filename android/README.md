# TroptopCam Android

This Android shell opens the hosted TroptopCam app and supports its web file chooser and camera/microphone requests.

## Build

Run the **Build Android APK** workflow on the `codex/android-apk` branch. It uploads `troptopcam-android-apk` as a downloadable Actions artifact.

The generated APK is a debug-signed APK for direct installation. Android may ask the user to allow installs from the browser or file manager used to open it. Camera and microphone access are requested only when the website asks for them.
