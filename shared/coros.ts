// What both apps let through to COROS. docs/coros.md says how the connection works.
export const COROS = "https://mcp.coros.com";
/** One for everybody. It names the one for the rider's part of the world. */
const HOSTS = ["mcp", "mcpus", "mcpeu", "mcpcn"].map((name) => `https://${name}.coros.com`);

/** The only addresses that get a login of COROS. aero.py knows them too (coros.py). */
export const isCoros = (url: string) => HOSTS.some((host) => String(url).startsWith(host + "/"));
/** The only page there that the apps open. */
export const isCorosLogin = (url: string) => HOSTS.some((host) => String(url).startsWith(host + "/oauth2/authorize?"));
