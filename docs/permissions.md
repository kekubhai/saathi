# Permissions and draft Play disclosure

| Capability | When requested | If declined |
|---|---|---|
| Microphone | After tapping the microphone in Saathi, or the optional notch over another app | Type a command |
| Notifications | When creating or snoozing a reminder on Android 13+ | No new reminder is scheduled |
| Contact selection | Android's single-number picker after an explicit choice | No contact is saved or sent |
| Accessibility | Separate disclosure and user action in system settings | Standard app, calls, reminders and drafts still work |
| Location | No app location permission | Geocoder resolves destination text. Uber handles pickup |
| Boot receiver | Declared for alarm recovery | Force stop or battery restrictions can delay delivery |

## In-app disclosure draft

Enabling the optional service lets the assistant see which app is active and examine accessible labels, controls and text when you ask to read, scroll or go back. It can show a top-center voice notch over other apps. In Play Store it can press Install for a free app you name, after you say yes. Screen text is processed locally and never shared with AI providers. Do not use reading around private information. Choose Continue to open Android Accessibility settings. Cancel to keep the service off. You can turn it off in Android Settings → Accessibility → Installed apps → your assistant.

The notch uses the existing accessibility overlay only after the service and the separate visibility setting are enabled. An overlay tap starts one listening turn over the current app, only while Saathi is still running and already has microphone permission. Native code rejects a microphone request outside Saathi without a tap in the last five seconds. Otherwise the tap opens Saathi first. No unattended recorder, always-listening service, MediaProjection permission or screenshot collection is included. Disabling the notch keeps normal in-app voice available.

## Store submission draft

The optional AccessibilityService supports a floating voice control, local read-aloud and explicitly requested navigation on selected interfaces. The service does not plan autonomous actions, fill fields, collect screenshots or perform transactions. The only control it clicks is Install in Play Store, for the app the user named, after a second spoken yes. Native code matches the button to that name and refuses paid, unclear or password screens. An AI plan cannot trigger the click. It uses TYPE_ACCESSIBILITY_OVERLAY and has isAccessibilityTool=false. Disabling the voice notch hides it. Disabling the service revokes access. Expo development builds may include separate development permissions. Audit the merged release manifest before submission.

Review the [Google Play AccessibilityService policy](https://support.google.com/googleplay/android-developer/answer/10964491), submit the applicable declaration, demonstrate consent and the specific feature in a device video, and check the release build against the current rules. Eligibility and approval are unverified.
