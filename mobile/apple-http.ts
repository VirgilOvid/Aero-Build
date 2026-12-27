// Requests on an iPhone. iOS has one timeout for each request: how long a connection may
// stay silent. Its errors have no code for that, and their text is in the phone's language.
import type { Http } from "./intervals.ts";

/** Gives a slow answer its whole time, and errors the code that they have on Android. */
export function appleHttp(http: Http): Http {
  return async (request) => {
    const patience = request.readTimeout;
    const began = performance.now();
    try {
      return await http({ ...request, connectTimeout: patience });
    } catch (e) {
      if (performance.now() - began >= patience - 500)
        throw { code: "SocketTimeoutException" };
      throw e;
    }
  };
}
