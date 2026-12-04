export type Session = {
	did: string;
	handle: string;
	/** Origin of the PDS hosting the account, eg https://pds.example.com */
	pds: string;
	accessJwt: string;
	refreshJwt: string;
};

class XrpcError extends Error {
	constructor(
		public readonly code: string | undefined,
		message: string,
	) {
		super(message);
	}
}

const xrpc = async <T>(pds: string, nsid: string, token?: string, body?: object): Promise<T> => {
	const headers: Record<string, string> = {};
	if (token !== undefined) headers.Authorization = `Bearer ${token}`;
	if (body !== undefined) headers["Content-Type"] = "application/json";
	const res = await fetch(`${pds}/xrpc/${nsid}`, { method: "POST", headers, body: body && JSON.stringify(body) });
	const data = await res.json().catch(() => undefined);
	if (!res.ok) throw new XrpcError(data?.error, data?.message ?? data?.error ?? `${res.status} ${res.statusText}`);
	return data;
};

type SessionResponse = Omit<Session, "pds"> & { didDoc?: { service?: { id: string; serviceEndpoint: string }[] } };

/** Logs in with an app password. `pds` can also be an entryway like bsky.social, the account's real PDS is used afterwards */
export const login = async (pds: string, identifier: string, password: string): Promise<Session> => {
	pds = pds.trim();
	pds = new URL(pds.includes("://") ? pds : `https://${pds}`).origin;
	identifier = identifier.trim().replace(/^@/, "");
	const { did, handle, accessJwt, refreshJwt, didDoc } = await xrpc<SessionResponse>(pds, "com.atproto.server.createSession", undefined, {
		identifier,
		password,
	});
	const ownPds = didDoc?.service?.find(({ id }) => id.endsWith("#atproto_pds"))?.serviceEndpoint;
	return { did, handle, pds: ownPds ? new URL(ownPds).origin : pds, accessJwt, refreshJwt };
};

// Refresh tokens are single use, so parallel requests have to share one refresh
let refreshing: Promise<void> | undefined;
const refresh = (session: Session) =>
	(refreshing ??= xrpc<SessionResponse>(session.pds, "com.atproto.server.refreshSession", session.refreshJwt)
		.then(({ accessJwt, refreshJwt }) => void Object.assign(session, { accessJwt, refreshJwt }))
		.finally(() => (refreshing = undefined)));

/** Calls a procedure as the logged in user. Refreshes the tokens in `session` in place when the access token expired */
const authed = async <T>(session: Session, nsid: string, body: object): Promise<T> => {
	try {
		return await xrpc<T>(session.pds, nsid, session.accessJwt, body);
	} catch (err) {
		if (!(err instanceof XrpcError) || err.code !== "ExpiredToken") throw err;
		await refresh(session).catch((err) => {
			throw new Error(`Login expired, please reconnect via settings! (${err.message})`);
		});
		return xrpc<T>(session.pds, nsid, session.accessJwt, body);
	}
};

export type RecordRef = { uri: string; cid: string };

/** Creates a new record in the users repo, the PDS picks the record key */
export const createRecord = (session: Session, collection: string, record: object) =>
	authed<RecordRef>(session, "com.atproto.repo.createRecord", {
		repo: session.did,
		collection,
		record: { $type: collection, ...record },
	});

/** Creates or replaces the record with the given key in the users repo */
export const putRecord = (session: Session, collection: string, rkey: string, record: object) =>
	authed<RecordRef>(session, "com.atproto.repo.putRecord", {
		repo: session.did,
		collection,
		rkey,
		record: { $type: collection, ...record },
	});
