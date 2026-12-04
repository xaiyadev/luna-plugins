import React from "react";

import { LunaButtonSetting, LunaSecureTextSetting, LunaSettings, LunaSwitchSetting, LunaTextSetting } from "@luna/ui";

import { login } from "./atproto";
import { errSignal, trace } from "./index.safe";
import { storage } from "./storage";

export const Settings = () => {
	const [session, setSession] = React.useState(storage.session);
	const [pds, setPds] = React.useState(storage.session?.pds ?? "https://bsky.social");
	const [identifier, setIdentifier] = React.useState(storage.session?.handle ?? "");
	// Only kept until the login is done, what gets stored are the session tokens
	const [password, setPassword] = React.useState("");
	const [loading, setLoading] = React.useState(false);
	const [scrobbling, setScrobbling] = React.useState(storage.scrobbling);
	const [nowPlaying, setNowPlaying] = React.useState(storage.nowPlaying);

	const connected = session !== undefined;

	return (
		<LunaSettings>
			<LunaTextSetting
				title="PDS"
				desc="The server hosting your account. Leave as is for accounts on bsky.social"
				value={pds}
				onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPds(e.target.value)}
			/>
			<LunaTextSetting
				title="Handle"
				desc="Your atproto handle or DID, eg alice.example.com"
				value={identifier}
				onChange={(e: React.ChangeEvent<HTMLInputElement>) => setIdentifier(e.target.value)}
			/>
			<LunaSecureTextSetting
				title="App password"
				desc="Create one in your account settings, do not use your main password. It is not stored"
				value={password}
				onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
			/>
			<LunaButtonSetting
				title="Session"
				desc={connected ? `Connected as @${session.handle} (${session.pds})` : "Not connected"}
				disabled={identifier.trim() === "" || password === ""}
				onClick={async () => {
					setLoading(true);
					const newSession = await login(pds, identifier, password).catch(trace.msg.err.withContext("Failed to connect"));
					if (newSession !== undefined) {
						setSession((storage.session = newSession));
						setPds(newSession.pds);
						setIdentifier(newSession.handle);
						setPassword("");
						errSignal!._ = undefined;
					}
					setLoading(false);
				}}
				loading={loading}
				sx={{ color: connected ? "green" : undefined }}
			>
				{connected ? "Reconnect" : "Connect"}
			</LunaButtonSetting>
			<LunaSwitchSetting
				title="Scrobble"
				desc="Write a play record (fm.teal.feed.play) to your repo for every track you listen to"
				checked={scrobbling}
				onChange={(_: unknown, checked: boolean) => setScrobbling((storage.scrobbling = checked))}
			/>
			<LunaSwitchSetting
				title="Now playing"
				desc="Update your teal.fm status (fm.teal.actor.status) whenever a track starts"
				checked={nowPlaying}
				onChange={(_: unknown, checked: boolean) => setNowPlaying((storage.nowPlaying = checked))}
			/>
		</LunaSettings>
	);
};
