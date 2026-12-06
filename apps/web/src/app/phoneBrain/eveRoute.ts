// The port of eve running on this phone, once started (eve.ts): the page's requests to it go through the
// native side (start.ts), which adds eve's token.
export let evePort = 0;
export const setEvePort = (port: number) => {
  evePort = port;
};
