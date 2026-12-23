# Privacy notice draft

## Single commands

Android turns speech into text after a tap and stops on silence, manual finish, cancellation, backgrounding or timeout. Optional system recognition may send audio to its own provider. Android reads replies using an installed offline voice. With AI enabled, typed requests and transcripts go to the configured API and model provider. Requests can include language, local time, the active task, a previous tool name and two recent question-answer pairs. Local confirmation and cancellation controls stay on the device.

## Live voice and optional screen sharing

During a live session, microphone audio streams through your configured API to OpenAI even when you leave Saathi or switch apps. Other voices and background sounds may be included. A tunnel or reverse proxy, if configured, relays this traffic. The phone may retry a lost voice connection during the active session. Stop with the notification, the floating notch, “stop listening” or by locking the phone. A session lasts at most ten minutes.

- **Voice only** sends no images.
- **One app** can include a recent screenshot of the selected app with each request. Hiding that app pauses images while the microphone continues.
- **Full screen** can include anything visible outside Saathi, including notifications, private messages, contact details and account information. This requires a separate warning and system consent.

Avoid sensitive screens and speech. Filtering text cannot prevent disclosure through audio or pixels. The phone keeps a current image in memory. The API does not write recordings or screenshots to disk. Provider terms and retention rules apply. Ending a session cannot recall transmitted data or reverse completed actions.

## Contact matching

Contact lookup is optional. With permission, Saathi queries Android contacts on this phone and uses matching phone numbers to open the requested app. Saved Family aliases also work without address-book access. The lookup does not upload the contact list. Your dictated name and message still travel with the request. The assistant can read matching names aloud and use the last three digits of a number to distinguish identical names. Nearby people may hear these details.

## Storage

The phone resolves installed launcher labels locally. The app list stays on the device. Android geocoding can receive a destination, and a destination app receives data needed to open the requested action.

Selected contacts, aliases, locations, reminders and preferences live in the app's private Room database. Device backup is disabled. The API access token uses SecureStore. History is off by default. When enabled, saved turns are pruned on database access after the chosen retention period. The current session keeps up to 16 recent turns in memory. Do not enable history on a shared device. Turning off new memory does not remove existing records. Use Memory to clear conversations, Family to remove aliases and Settings to erase personal data.

The server logs request IDs, route templates, duration and optional task status. With PostgreSQL it retains daily usage totals under a hash of each access token. Local deletion cannot erase server counters, data in destination apps or provider records. Do not deploy until the operator has specified retention periods, subprocessors, a deletion process and a contact for privacy requests. This draft has not received legal review.
