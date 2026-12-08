import { createContext } from "react-router";
import type { User } from "@supabase/supabase-js";
import type { TypedSupabaseClient } from "./supabase.server";

export const supabaseContext = createContext<TypedSupabaseClient>();
export const responseHeadersContext = createContext<Headers>();
export const userContext = createContext<User>();
