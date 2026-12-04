import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { createRecord, login, putRecord, type Session } from "../src/atproto";

type Call = { url: string; auth?: string; body?: any };
let calls: Call[];
let responses: { status?: number; json: object }[];

beforeEach(() => {
	calls = [];
	responses = [];
	globalThis.fetch = (async (url: string, init: RequestInit) => {
		const headers = init.headers as Record<string, string>;
		calls.push({ url, auth: headers.Authorization, body: init.body ? JSON.parse(init.body as string) : undefined });
		const { status = 200, json } = responses.shift() ?? { json: { uri: "at://did:plc:alice/x/1", cid: "cid" } };
		return new Response(JSON.stringify(json), { status });
	}) as typeof fetch;
});

const makeSession = (): Session => ({ did: "did:plc:alice", handle: "alice.test", pds: "https://pds.test", accessJwt: "access", refreshJwt: "refresh" });

test("login creates a session and switches to the accounts own PDS", async () => {
	responses.push({
		json: {
			did: "did:plc:alice",
			handle: "alice.test",
			accessJwt: "access",
			refreshJwt: "refresh",
			didDoc: { service: [{ id: "#atproto_pds", serviceEndpoint: "https://pds.test/" }] },
		},
	});
	const session = await login(" bsky.social/ ", "@alice.test", "app-pass");

	assert.deepEqual(calls, [
		{ url: "https://bsky.social/xrpc/com.atproto.server.createSession", auth: undefined, body: { identifier: "alice.test", password: "app-pass" } },
	]);
	assert.deepEqual(session, makeSession());
});

test("login fails with the message of the PDS", async () => {
	responses.push({ status: 401, json: { error: "AuthenticationRequired", message: "Invalid identifier or password" } });
	await assert.rejects(login("https://pds.test", "alice.test", "wrong"), /Invalid identifier or password/);
});

test("createRecord writes to the users repo with the access token", async () => {
	const ref = await createRecord(makeSession(), "fm.teal.feed.play", { trackName: "Song" });

	assert.equal(ref.uri, "at://did:plc:alice/x/1");
	assert.deepEqual(calls, [
		{
			url: "https://pds.test/xrpc/com.atproto.repo.createRecord",
			auth: "Bearer access",
			body: { repo: "did:plc:alice", collection: "fm.teal.feed.play", record: { $type: "fm.teal.feed.play", trackName: "Song" } },
		},
	]);
});

test("putRecord sends the record key", async () => {
	await putRecord(makeSession(), "fm.teal.actor.status", "self", { time: "now" });

	assert.equal(calls[0].url, "https://pds.test/xrpc/com.atproto.repo.putRecord");
	assert.equal(calls[0].body.rkey, "self");
});

test("an expired access token is refreshed and the request sent again", async () => {
	responses.push(
		{ status: 400, json: { error: "ExpiredToken", message: "Token has expired" } },
		{ json: { accessJwt: "access2", refreshJwt: "refresh2" } },
	);
	const session = makeSession();
	await createRecord(session, "fm.teal.feed.play", { trackName: "Song" });

	assert.deepEqual(
		calls.map(({ url, auth }) => [url.split("/xrpc/")[1], auth]),
		[
			["com.atproto.repo.createRecord", "Bearer access"],
			["com.atproto.server.refreshSession", "Bearer refresh"],
			["com.atproto.repo.createRecord", "Bearer access2"],
		],
	);
	// The new tokens end up in the session, which is what gets stored
	assert.equal(session.accessJwt, "access2");
	assert.equal(session.refreshJwt, "refresh2");
});

test("a failed refresh asks to reconnect", async () => {
	responses.push({ status: 400, json: { error: "ExpiredToken" } }, { status: 400, json: { error: "ExpiredToken", message: "Token has been revoked" } });
	await assert.rejects(createRecord(makeSession(), "fm.teal.feed.play", {}), /please reconnect.*Token has been revoked/);
});

test("other errors are passed on without a refresh", async () => {
	responses.push({ status: 400, json: { error: "InvalidRequest", message: "Invalid record" } });
	await assert.rejects(createRecord(makeSession(), "fm.teal.feed.play", {}), /Invalid record/);
	assert.equal(calls.length, 1);
});
