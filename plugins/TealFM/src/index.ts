import { MediaItem, PlayState } from "@luna/lib";

import { trace, unloads } from "./index.safe";
import { storage } from "./storage";
import { makePlay, scrobble, updateNowPlaying } from "./TealFM";

export { errSignal, unloads } from "./index.safe";
export { Settings } from "./Settings";

MediaItem.onMediaTransition(unloads, (mediaItem) => {
	const session = storage.session;
	if (!storage.nowPlaying || session === undefined) return;
	makePlay(mediaItem, new Date())
		.then((play) => updateNowPlaying(session, play))
		.catch(trace.msg.err.withContext("Failed to update now playing!"));
});

// Fires once a track that was played long enough has ended
PlayState.onScrobble(unloads, (mediaItem) => {
	const session = storage.session;
	if (!storage.scrobbling || session === undefined) return;
	// Has to be read before anything async, the play time is reset for the next track right after
	const playedAt = new Date(Date.now() - PlayState.cumulativePlaytime);
	makePlay(mediaItem, playedAt)
		.then((play) => scrobble(session, play))
		.then(({ uri }) => trace.log("Scrobbled", uri))
		.catch(trace.msg.err.withContext("Failed to scrobble!"));
});
