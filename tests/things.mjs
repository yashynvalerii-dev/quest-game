// Test helper (item classes and instances, owner 2026-12-06): an old-style item list — each item a thing with its
// start — becomes classes «<id>-class» with the props / commands, and instances «<id>» that lie where the item lay.
export function asThings(items) {
  const out = [];
  for (const {id, start, ...rest} of items) {
    out.push({...rest, id: `${id}-class`});
    out.push({id, of: `${id}-class`, start: start || {where: 'nowhere'}});
  }
  return out;
}
