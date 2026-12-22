import { api, inDiscord, setToken, storedToken, type Config } from "./api";

export type SignInResult = { status: "ok" } | { status: "login-required" };

let guildId: string | null = null;

/** Servidor em que a Activity foi aberta (null fora do Discord ou em DM). */
export function activityGuildId() {
  return guildId;
}

/** Activity: autoriza pelo SDK do Discord e troca o code por um token no servidor. */
async function signInDiscord(config: Config): Promise<SignInResult> {
  const { DiscordSDK } = await import("@discord/embedded-app-sdk");
  const sdk = new DiscordSDK(config.clientId);
  await sdk.ready();
  guildId = sdk.guildId;

  const { code } = await sdk.commands.authorize({
    client_id: config.clientId,
    response_type: "code",
    state: "",
    prompt: "none",
    scope: ["identify"],
  });

  const { access_token } = await api<{ access_token: string }>("/api/token", {
    method: "POST",
    body: JSON.stringify({ code }),
  });

  await sdk.commands.authenticate({ access_token });
  setToken(access_token);
  return { status: "ok" };
}

/** Navegador comum: o token chega no #fragmento depois de /auth/callback. */
function signInBrowser(): SignInResult {
  const hash = new URLSearchParams(location.hash.slice(1));
  const fromHash = hash.get("access_token");
  if (fromHash) {
    setToken(fromHash, true);
    history.replaceState(null, "", location.pathname + location.search);
    return { status: "ok" };
  }

  const saved = storedToken();
  if (saved) {
    setToken(saved);
    return { status: "ok" };
  }
  return { status: "login-required" };
}

export async function signIn(config: Config): Promise<SignInResult> {
  return inDiscord ? signInDiscord(config) : signInBrowser();
}

export function signOut() {
  setToken(null, true);
}
