# Permissions and draft Play disclosure

| Capability | When requested | If declined |
|---|---|---|
| Microphone | After tapping the microphone in Saathi, or the floating button over another app | Type a command |
| Display over other apps | From the "Talk to me in any app" card or Settings, after an explanation | No floating button. Voice still works in Saathi |
| Microphone foreground service | Only during a live voice session, with a notification and Stop | One command at a time |
| Screen capture | Android consent for each session, only when sharing one app or the screen | Voice without images |
| Contacts | When a name has no saved number, or from Settings | Saved names and the single-number picker still work |
| Notifications | When starting live voice, showing the floating button, or creating or snoozing a reminder on Android 13+ | Notifications | When creating or snoozing a reminder on Android 13+ | No live voice, floating button or new reminder |
| Contact selection | Android's single-number picker after an explicit choice | No contact is saved or sent |
| Accessibility | Separate disclosure and user action in system settings | Standard app, calls, reminders and drafts still work |
| Location | No app location permission | Geocoder resolves destination text. Uber handles pickup |
| Boot receiver | Declared for alarm recovery | Force stop or battery restrictions can delay delivery |

## In-app disclosure draft

Enabling the optional service lets the assistant see which app is active and examine accessible labels, controls and text when you ask to read, scroll or go back. In Play Store it can press Install for a free app you name, after you say yes. Screen text is processed locally and never shared with AI providers. Do not use reading around private information. Choose Continue to open Android Accessibility settings. Cancel to keep the service off. You can turn it off in Android Settings → Accessibility → Installed apps → your assistant.

The floating button uses the display-over-other-apps permission, not Accessibility. It cannot read the screen. A tap starts a live session over the current app, only while Saathi is still running, has microphone permission and the user has agreed to continuous listening. Native code rejects a microphone start outside Saathi without a tap in the last five seconds. Otherwise the tap opens Saathi first. A session shows a notification with Stop, lasts at most ten minutes and ends when the screen turns off. There is no hidden or always-on recorder.

## Store submission draft

The optional AccessibilityService presses Install for an app the user names, reads aloud locally and performs explicitly requested navigation on selected interfaces. The service does not plan autonomous actions, fill fields, collect screenshots or perform transactions. The only control it clicks is Install in Play Store, for the app the user named, after a second spoken yes. Native code matches the button to that name and refuses paid, unclear or password screens. An AI plan cannot trigger the click. It has isAccessibilityTool=false. Disabling the service revokes access. Expo development builds may include separate development permissions. Audit the merged release manifest before submission.

Review the [Google Play AccessibilityService policy](https://support.google.com/googleplay/android-developer/answer/10964491), submit the applicable declaration, demonstrate consent and the specific feature in a device video, and check the release build against the current rules. Eligibility and approval are unverified.
