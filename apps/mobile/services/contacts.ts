import { native, useMemory, type Contact } from "./native";

const clean = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s.,?!।'"’_():-]+/g, " ")
    .trim();

export async function contactMatches(target: string): Promise<Contact[]> {
  const key = clean(target);
  if (!key) return [];
  const saved = useMemory.getState().contacts;
  const aliases = saved.filter((item) => clean(item.id) === key);
  if (aliases.length) return aliases;
  const fallback = saved.filter((item) => clean(item.name) === key);
  if (!native.canReadContacts()) return fallback;
  const matches = await native.findContacts(target);
  return matches.length ? matches : fallback;
}

export function contactLabel(contact: Contact, contacts: Contact[]) {
  const sameName = contacts.filter(
    (c) => clean(c.name) === clean(contact.name),
  );
  return sameName.length > 1
    ? contact.name + " ending in " + contact.value.slice(-3).split("").join(" ")
    : contact.name;
}

const ranks: [RegExp, string][] = [
  [
    /^(?:ek|pehla|pahla|pehle|एक|पहला|पहले|पहली|এক|প্রথম)(?: wala| वाला| जन| জন)?$/,
    "1",
  ],
  [/^(?:do|dusra|doosra|दो|दूसरा|दूसरे|दूसरी|দুই|দ্বিতীয়)(?: wala| वाला| জন)?$/, "2"],
  [
    /^(?:teen|tisra|teesra|तीन|तीसरा|तीसरे|तीसरी|তিন|তৃতীয়)(?: wala| वाला| জন)?$/,
    "3",
  ],
];
export function choiceIndex(text: string, options: string[]) {
  const key = clean(text);
  if (!key) return -1;
  const ordinal =
    /^(?:the |number |option )?(one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|[1-6])(?: one| please)?$/.exec(
      key,
    )?.[1] ?? ranks.find(([r]) => r.test(key))?.[1];
  if (ordinal) {
    const rank = [
      "one",
      "first",
      "two",
      "second",
      "three",
      "third",
      "four",
      "fourth",
      "five",
      "fifth",
      "six",
      "sixth",
    ].indexOf(ordinal);
    const index = rank < 0 ? Number(ordinal) - 1 : Math.floor(rank / 2);
    return index < options.length ? index : -1;
  }
  const candidates = options
    .map((v, i) => ({ name: " " + clean(v) + " ", i }))
    .filter(({ name }) => name.includes(" " + key + " "));
  return candidates.length === 1 ? candidates[0]!.i : -1;
}

export function contactPrompt(contacts: Contact[]) {
  return contacts
    .map((c, i) => i + 1 + ". " + contactLabel(c, contacts))
    .join(". ");
}
