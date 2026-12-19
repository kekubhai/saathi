const { withAndroidManifest } = require("expo/config-plugins");
module.exports = (config) =>
  withAndroidManifest(config, (c) => {
    const m = c.modResults.manifest;
    m.queries = m.queries || [{}];
    m.queries[0].package = [
      "com.google.android.youtube",
      "com.google.android.apps.maps",
      "com.whatsapp",
      "com.ubercab",
      "com.spotify.music",
      "in.amazon.mShop.android.shopping",
      "com.flipkart.android",
      "com.grofers.customerapp",
      "in.swiggy.android",
      "com.application.zomato",
    ].map((name) => ({ $: { "android:name": name } }));
    return c;
  });
