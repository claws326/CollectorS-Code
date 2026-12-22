import { setupCreators } from "@constatic/base";

// GUILD_ID, quando definido no .env, é incluído automaticamente pelo Constatic.
export const { createCommand, createEvent, createResponder } = setupCreators();
