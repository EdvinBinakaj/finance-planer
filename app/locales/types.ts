import type en from "./en";

/** Same shape as the English messages: every key must exist, values are strings. */
type DeepStrings<T> = { [K in keyof T]: T[K] extends string ? string : DeepStrings<T[K]> };
export type Messages = DeepStrings<typeof en>;
