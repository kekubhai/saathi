# Workflows

| Request | Local checks | Result boundary |
|---|---|---|
| General question | AI enabled, no local match, sensitive-text filter | Plain spoken response, no action execution |
| Launch app or settings | Local pattern or validated proposal, a plain name matched to installed launcher labels. No confirmation | Android accepted dispatch or no app found |
| Call or draft | Saved alias, on-device contact match or picked number. Several matches are read out and chosen by voice. Strict number syntax | Dialer or composer requested. User places the call or sends |
| Uber | Destination follow-up, saved label lookup, Android Geocoder, choose ambiguous result, confirm address | [Uber universal link](https://developer.uber.com/docs/riders/ride-requests/tutorials/deep-links/introduction) with coordinates and current pickup. User checks pickup, price and booking |
| Reminder | Future time, title, confirmation, notifications, deterministic ID | Room insert and readback after requesting an inexact alarm and backup worker. Delivery may be late |
| Clock, calendar | Confirm time and title | System UI requested. Alarm intent uses time of day only |
| Read, scroll or Back | Local request only, connected service, unlocked device, allowed foreground app, no unsafe nodes | Local speech request or Android action return value. No dynamic interaction plans |
| Shopping or food | Known installed package | Open and guide the user to search manually |
| Screen translation or explanation | No upload route | Decline and suggest local reading |

Voice examples include “Uber kholo” followed by “Howrah Station”, select an address if necessary, then “haan”. For “WhatsApp pe Mummy ko message likho”, select a contact or configure the alias first, then dictate the message. For daily reminders use “daily 8 am medicine reminder”. Daily means every 24 hours. Clock and timezone changes need device testing.

Stop abandons pending confirmation, aborts outstanding requests and interrupts speech. It cannot undo a saved reminder or close a composer already opened. Local side effects are never automatically retried. Repeating a title in the same minute is rejected. Geocoding has a 12-second client deadline. The mobile API deadline is 31 seconds. The service does not click or fill arbitrary fields. An AI action proposed while a screen image was shared always needs a yes.
