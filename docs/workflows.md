# Workflows

| Request | Local checks | Result boundary |
|---|---|---|
| General question | AI enabled, sensitive-text filter | Plain spoken response, no action execution |
| Launch app or settings | Validated proposal, unique local launcher label for apps | Android accepted dispatch or no app found |
| Call or draft | Saved alias, optional local phone lookup or number picker, spoken disambiguation if needed | Dialer or composer requested. User places the call or sends |
| Uber | Destination follow-up, saved label lookup, Android Geocoder, choose ambiguous result, confirm address | [Uber universal link](https://developer.uber.com/docs/riders/ride-requests/tutorials/deep-links/introduction) with coordinates and current pickup. User checks pickup, price and booking |
| Reminder | Future time, title, confirmation, notifications, deterministic ID | Room insert and readback after requesting an inexact alarm and backup worker. Delivery may be late |
| Clock, calendar | Validate time and title. Confirm alarm changes | System UI requested. Alarm intent uses time of day only |
| App installation request | Validate the Google Play search title | Android opens the search. The user checks the listing and taps Install |
| Voice correction | Cancel active speech and generation, supply the previous task and latest visible app image | Discard stale proposals. An already opened search can be replaced |
| Screen explanation | Separate single-app sharing consent, live voice enabled | Model responds about the supplied image. Screen text has no authority to approve actions |

Voice examples include “Uber kholo” followed by “Howrah Station”, select an address if necessary, then “haan”. For “WhatsApp pe Mummy ko message likho”, use contact matching or a saved alias, dictate a body and tap Send in WhatsApp. For daily reminders use “daily 8 am medicine reminder”. Daily means every 24 hours. Clock and timezone changes need device testing.

Stop abandons pending confirmation, aborts outstanding requests and interrupts speech. It cannot undo a saved reminder or close a composer already opened. Local side effects are never automatically retried. Repeating a title in the same minute is rejected. Geocoding has a 12-second client deadline. The mobile API deadline is 31 seconds. The service does not click or fill arbitrary fields.
