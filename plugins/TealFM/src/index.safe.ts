import { Tracer, type LunaUnload } from "@luna/core";

export const { trace, errSignal } = Tracer("[teal.fm]");

export const unloads = new Set<LunaUnload>();
