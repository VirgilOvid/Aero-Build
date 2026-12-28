// The rider's part of localStorage. The desktop app can have several riders. The keys of the
// first one, and those on a phone, have nothing before them.
let mine = "";
export const riderKey=()=>mine;
/** Before anything is read. */
export const ownBy = (id) => {
  mine = id && id + ":";
};
export const own = {
  getItem: (key) => localStorage.getItem(mine + key),
  setItem: (key, value) => localStorage.setItem(mine + key, value),
  removeItem: (key) => localStorage.removeItem(mine + key),
};
/** When a rider is removed from this computer. */
export function forget(id) {
  if (!id) return;
  for (const key of Object.keys(localStorage)) if (key.startsWith(id + ":")) localStorage.removeItem(key);
}
