# Android permissions

| Capability | When used | Control |
|---|---|---|
| Microphone | Single foreground commands or live voice across apps | Deny to keep typing. End live capture with the notification |
| Notifications | Reminders, live sharing and the floating shortcut | Required for the two foreground services so stop controls remain visible |
| Display over other apps | Optional user-started notch using TYPE_APPLICATION_OVERLAY and a special-use foreground service | Hold to hide it, stop from its notification or revoke the permission |
| MediaProjection | Android’s per-session app chooser, after the live voice disclosure | Choose one app or explicitly approve full screen. Voice only skips this prompt |
| Microphone and media projection foreground service types | Up to ten minutes after starting a session | App switches keep the mic on. Lock the device or tap Stop session to end |
| Read contacts | Optional local lookups by name for calls and drafts | Deny and use the picker or saved aliases. No write permission |
| Launcher queries | Locally match visible launcher labels by name | No list is sent to the model |
| Geocoding | Resolve a requested destination | No device location permission |
| Boot receiver and alarms | Reminder recovery and clock requests | Battery restrictions can delay reminders |

The notch and live capture are separate services. Enabling the notch alone gives Saathi no screen content. The app has no accessibility service, touch injection, silent installer or permission to read messages. A dispatch to Google Play opens a search. The user decides whether to install.

Check the merged APK manifest, release signature and real device behavior before distribution. Keep Play Protect on. A signature check does not guarantee a Play Protect verdict. See [Google’s warning guidance](https://developers.google.com/android/play-protect/warning-dev-guidance).
