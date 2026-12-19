import { useState, useEffect } from "react";
import { Image } from "react-native";
import Constants from "expo-constants";
import { local, unsafe } from "../services/policy";

const name = Constants.expoConfig?.name ?? "Saathi";
const examples = [
  "यूट्यूब खोलो",
  "গুগল ম্যাপস খোলো",
  "Kal subah 8 baje dawa ka reminder laga do",
  "Uber kholo",
];

export default function BrowserHome() {
  const [text, setText] = useState("");
  const [result, setResult] = useState("");
  const [opening, setOpening] = useState(false);
  const [apk, setApk] = useState("");
  useEffect(() => {
    if (!__DEV__ || window.location.port !== "8081") return;
    const file = new URL("/Saathi.apk", window.location.href);
    file.port = "8082";
    const controller = new AbortController();
    fetch(file.href, { method: "HEAD", signal: controller.signal })
      .then((response) => {
        if (
          response.ok &&
          response.headers.get("content-type") ===
            "application/vnd.android.package-archive"
        )
          setApk(file.href);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const link =
    "exp+saathi://expo-development-client/?url=" + encodeURIComponent(origin);
  function preview(command: string) {
    setText(command);
    const plan = local(command, "en-IN");
    if (unsafe.test(command))
      return setResult(
        "Please leave out PINs, passwords and payment information.",
      );
    if (!plan)
      return setResult(
        "Try one of the examples below. This preview understands local commands only.",
      );
    const action = plan.tool.replaceAll("_", " ");
    setResult(
      [
        action.charAt(0).toUpperCase() + action.slice(1),
        plan.target,
        plan.at && new Date(plan.at).toLocaleString(),
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#F8F8F4",
        color: "#18241F",
        fontFamily: "system-ui, sans-serif",
        lineHeight: 1.5,
        overflow: "auto",
      }}
    >
      <style>
        {
          "html, body, #root {overflow:auto} button,input{font:inherit;min-height:50px;border-radius:16px;padding:10px 16px;box-sizing:border-box}button{cursor:pointer;border:0;background:#DDF3E8;color:#12523F;font-weight:600}button:hover{filter:brightness(.95)}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #BF6100}p{font-size:18px;color:#455950}"
        }
      </style>
      <div
        style={{
          maxWidth: 560,
          margin: "auto",
          padding: "clamp(24px,6vw,68px) 22px",
        }}
      >
        <header
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            fontSize: 24,
            fontWeight: 700,
          }}
        >
          <Image
            source={require("../assets/mark.png")}
            style={{ width: 56, height: 56, borderRadius: 18 }}
          />
          {name}
        </header>
        <h1 style={{ fontSize: "clamp(28px,5vw,40px)", lineHeight: 1.2 }}>
          Hello · नमस्ते · নমস্কার
        </h1>
        <p>
          This page previews text commands. Install the Android app to open
          apps, set reminders and use voice on your phone.
        </p>
        <a
          href={apk || link}
          onClick={() => setOpening(!apk)}
          style={{
            display: "inline-block",
            padding: "14px 22px",
            borderRadius: 18,
            fontSize: 18,
            fontWeight: 600,
            background: "#176B52",
            color: "white",
            textDecoration: "none",
          }}
        >
          {apk ? `Download ${name} APK` : `Open ${name} development app`}
        </a>
        {apk && (
          <p>
            For ARM64 Android phones. Open the downloaded file, install it and
            tap Start. Try Open settings first.
          </p>
        )}
        {opening && (
          <p role="status">
            If the app didn’t open, install the {name} development APK on your
            Android phone. Open it and enter <strong>{origin}</strong> as the
            server address.
          </p>
        )}
        <h2 style={{ marginTop: 36 }}>Command preview</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            preview(text);
          }}
          style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
        >
          <input
            aria-label="Command"
            autoComplete="off"
            style={{
              flex: "1 1 200px",
              minWidth: 0,
              border: "1px solid #64796F",
            }}
            value={text}
            maxLength={320}
            onChange={(e) => {
              setText(e.target.value);
              setResult("");
            }}
            placeholder="Type a command"
          />
          <button type="submit">Try it</button>
        </form>
        <p role="status">
          {result ||
            "Choose an example or type above. Nothing is sent or executed."}
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {examples.map((x) => (
            <button key={x} onClick={() => preview(x)}>
              {x}
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}
