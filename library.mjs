// The free Domestique workouts that come with the app, packed by
// workouts/update.py as [file, name, description, blocks].
const SOURCE = "Domestique";

/** Reads workouts/library.dat from the answer to a request for it. */
export async function readLibrary(response) {
  if (!response.ok) throw Error("The workouts are missing. Install Aero again.");
  const text = response.body.pipeThrough(new DecompressionStream("gzip"));
  const rows = await new Response(text).json();
  return rows.map(([file, name, description, blocks]) => ({
    id: SOURCE + ":" + file,
    source: SOURCE,
    name,
    description,
    blocks,
  }));
}
