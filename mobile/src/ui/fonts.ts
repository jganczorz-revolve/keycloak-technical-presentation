import { Platform } from "react-native";

// "monospace" only exists on Android; iOS needs a concrete font name.
export const MONO = Platform.select({ ios: "Menlo", default: "monospace" });
