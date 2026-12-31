// What a new profile meets on its first start, for the tests of the desktop app.

/** The setup covers the app. This rider skips all of it. */
export async function skipSetup(w) {
  const setup = w.getByRole("dialog", { name: "Set up Aero" });
  for (const name of ["No thanks", "No thanks", "Continue", "Later", "I don’t know it", "No thanks", "No thanks", "Later"])
    await setup.getByRole("button", { name, exact: true }).click();
  await setup.waitFor({ state: "detached" });
}
