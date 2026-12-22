import { Slot } from "expo-router";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { SafeAreaProvider } from "react-native-safe-area-context";
const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 60000 } },
});
export default function Layout() {
  // Text falls back to the system font until these bundled files load.
  useFonts({
    Baloo: require("@expo-google-fonts/baloo-2/600SemiBold/Baloo2_600SemiBold.ttf"),
    BalooDa: require("@expo-google-fonts/baloo-da-2/600SemiBold/BalooDa2_600SemiBold.ttf"),
  });
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={client}>
          <Slot />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
