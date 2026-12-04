import { ReactiveStore } from "@luna/core";

import type { Session } from "./atproto";

export const storage = await ReactiveStore.getPluginStorage<{
	session?: Session;
	scrobbling: boolean;
	nowPlaying: boolean;
}>("TealFM", { scrobbling: true, nowPlaying: true });

// Sessions from the old OAuth login cannot be used anymore
if (storage.session !== undefined && storage.session.accessJwt === undefined) storage.session = undefined;
