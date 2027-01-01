// The names of functions stay as they are, so that an error report says where Aero failed
// (faults.mjs). The app loads from the disk, so the size matters little.
export default { esbuild: { minifyIdentifiers: false } };
