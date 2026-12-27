import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import type { MediaItem } from "@luna/lib";

import type { Session } from "../src/atproto";
import { makePlay, scrobble, updateNowPlaying } from "../src/TealFM";

let requests: { url: string; body: any }[];
beforeEach(() => {
	requests = [];
	globalThis.fetch = (async (url: string, init: RequestInit) => {
		requests.push({ url, body: JSON.parse(init.body as string) });
		return new Response(JSON.stringify({ uri: "at://did:plc:alice/x/1", cid: "cid" }));
	}) as typeof fetch;
});

const session: Session = { did: "did:plc:alice", handle: "alice.test", pds: "https://pds.test", accessJwt: "access", refreshJwt: "refresh" };

/** Just the parts of a TIDAL track the plugin reads */
const fakeTrack = (overrides: object = {}) =>
	({
		id: 1,
		contentType: "track",
		duration: 180.4,
		url: "https://tidal.com/browse/track/1",
		title: async () => "Song",
		artist: async () => ({ name: "Main" }),
		artists: async () => [Promise.resolve({ name: "Main" }), Promise.resolve({ name: "Feature" })],
		album: async () => ({ title: async () => "Album", brainzId: async () => "release-id" }),
		brainzItem: async () => ({ "artist-credit": [{ name: "main", artist: { id: "main-id", name: "Main" } }] }),
		brainzId: async () => "recording-id",
		isrc: async () => "ISRC123",
		...overrides,
	}) as unknown as MediaItem;

const playedAt = new Date("2026-01-01T12:00:00.000Z");

test("makePlay turns a track into a play record", async () => {
	const { submissionClientAgent, ...play } = await makePlay(fakeTrack(), playedAt);

	assert.match(submissionClientAgent, /^luna-tealfm\/\d/);
	assert.deepEqual(play, {
		trackName: "Song",
		// Main artist only once, and only artists known to MusicBrainz get an id
		artists: [{ artistName: "Main", artistMbId: "mbid:main-id" }, { artistName: "Feature" }],
		recordingMbId: "mbid:recording-id",
		duration: 180,
		releaseName: "Album",
		releaseMbId: "mbid:release-id",
		isrc: "ISRC123",
		originUri: "https://tidal.com/browse/track/1",
		musicServiceUri: "https://tidal.com",
		playedTime: "2026-01-01T12:00:00.000Z",
	});
});

test("makePlay still works when MusicBrainz fails or the track has no album", async () => {
	const fail = async () => {
		throw new Error("MusicBrainz is down");
	};
	const track = fakeTrack({ brainzItem: fail, brainzId: fail, isrc: fail, album: async () => undefined, artists: async () => [] });
	const { submissionClientAgent, ...play } = await makePlay(track, playedAt);

	assert.deepEqual(play, {
		trackName: "Song",
		artists: [{ artistName: "Main" }],
		duration: 180,
		originUri: "https://tidal.com/browse/track/1",
		musicServiceUri: "https://tidal.com",
		playedTime: "2026-01-01T12:00:00.000Z",
	});
});

test("makePlay builds the link itself when TIDAL has none", async () => {
	for (const url of ["", undefined]) {
		assert.equal((await makePlay(fakeTrack({ url, id: 42 }), playedAt)).originUri, "https://tidal.com/browse/track/42");
		assert.equal((await makePlay(fakeTrack({ url, id: 42, contentType: "video" }), playedAt)).originUri, "https://tidal.com/browse/video/42");
	}
});

test("scrobble creates a fm.teal.feed.play record", async () => {
	const play = await makePlay(fakeTrack(), playedAt);
	await scrobble(session, play);

	assert.equal(requests[0].url, "https://pds.test/xrpc/com.atproto.repo.createRecord");
	assert.deepEqual(requests[0].body, { repo: "did:plc:alice", collection: "fm.teal.feed.play", record: { $type: "fm.teal.feed.play", ...play } });
});

test("updateNowPlaying replaces the status, which expires when the track ends", async () => {
	const play = await makePlay(fakeTrack(), playedAt);
	await updateNowPlaying(session, play);

	assert.equal(requests[0].url, "https://pds.test/xrpc/com.atproto.repo.putRecord");
	assert.deepEqual(requests[0].body, {
		repo: "did:plc:alice",
		collection: "fm.teal.actor.status",
		rkey: "self",
		record: { $type: "fm.teal.actor.status", time: "2026-01-01T12:00:00.000Z", expiry: "2026-01-01T12:03:00.000Z", item: play },
	});
});
