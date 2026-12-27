import type { MediaItem } from "@luna/lib";

import { createRecord, putRecord, type Session } from "./atproto";

import { version } from "../package.json";

/** fm.teal.feed.play, see https://github.com/teal-fm/teal/tree/main/lexicons/fm.teal */
export type Play = {
	trackName: string;
	/** Main artist first, then every other artist credited on the track */
	artists: { artistName: string; artistMbId?: string }[];
	recordingMbId?: string;
	/** Seconds */
	duration?: number;
	releaseName?: string;
	releaseMbId?: string;
	isrc?: string;
	originUri: string;
	musicServiceUri: string;
	submissionClientAgent: string;
	/** When playback began */
	playedTime: string;
};

const delUndefined = <O extends Record<any, any>>(obj: O) => {
	for (const key in obj) if (obj[key] === undefined) delete obj[key];
	return obj;
};

const mbidUri = (mbid?: string) => (mbid ? `mbid:${mbid}` : undefined);

// MusicBrainz is only extra info here, a failed lookup must never cost a scrobble
const optional = <T>(lookup: Promise<T>): Promise<T | undefined> => lookup.catch(() => undefined);

const makeArtists = async (mediaItem: MediaItem): Promise<Play["artists"]> => {
	// TIDAL knows the names, MusicBrainz the ids. Match them up by name
	const brainzIds = new Map<string, string>();
	for (const credit of (await optional(mediaItem.brainzItem()))?.["artist-credit"] ?? []) {
		if (!credit.artist?.id) continue;
		for (const name of [credit.name, credit.artist.name]) if (name) brainzIds.set(name.toLowerCase(), credit.artist.id);
	}

	const names = new Set<string>();
	for (const artist of await Promise.all([mediaItem.artist(), ...(await mediaItem.artists())])) if (artist?.name) names.add(artist.name);
	return [...names].map((artistName) => delUndefined({ artistName, artistMbId: mbidUri(brainzIds.get(artistName.toLowerCase())) }));
};

// Tracks played from a playlist have an empty url in TIDAL's store
// we use the id of the mediaplayer instead
const trackUrl = ({ url, contentType, id }: MediaItem) => url || `https://tidal.com/browse/${contentType}/${id}`;

export const makePlay = async (mediaItem: MediaItem, playedAt: Date): Promise<Play> => {
	const album = await mediaItem.album();
	return delUndefined({
		trackName: await mediaItem.title(),
		artists: await makeArtists(mediaItem),
		recordingMbId: mbidUri(await optional(mediaItem.brainzId())),
		duration: mediaItem.duration !== undefined ? Math.round(mediaItem.duration) : undefined,
		releaseName: await album?.title(),
		releaseMbId: mbidUri(await optional(Promise.resolve(album?.brainzId()))),
		isrc: await optional(mediaItem.isrc()),
		originUri: trackUrl(mediaItem),
		musicServiceUri: "https://tidal.com",
		submissionClientAgent: `luna-tealfm/${version}`,
		playedTime: playedAt.toISOString(),
	});
};

/** Writes a fm.teal.feed.play record to the users repo */
export const scrobble = (session: Session, play: Play) => createRecord(session, "fm.teal.feed.play", play);

/** Replaces the users fm.teal.actor.status record, it expires when the track is due to end */
export const updateNowPlaying = (session: Session, play: Play) => {
	const start = new Date(play.playedTime);
	// The lexicon's own default is 10 minutes when nothing better is known
	const expiry = new Date(start.getTime() + (play.duration ?? 600) * 1000);
	return putRecord(session, "fm.teal.actor.status", "self", { time: start.toISOString(), expiry: expiry.toISOString(), item: play });
};
