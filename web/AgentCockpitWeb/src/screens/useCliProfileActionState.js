import React from 'react';

function profileSnapshot(profile, normalize){
  const configuration = { ...normalize(profile) };
  delete configuration.createdAt;
  delete configuration.updatedAt;
  configuration.name = String(configuration.name || '').trim() || configuration.id;
  configuration.authMode = configuration.authMode || 'server-configured';
  if (!configuration.disabled) delete configuration.disabled;
  for (const field of ['command', 'configDir']) {
    const value = configuration[field]?.trim();
    if (value) configuration[field] = value;
    else delete configuration[field];
  }
  return JSON.stringify(configuration, (_key, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
}

/** Bind Settings actions to the exact draft, not just its persisted profile ID. */
export function useCliProfileActionState(profiles, normalize = profile => profile){
  const [entries, setEntries] = React.useState({});
  const scope = React.useRef({ mounted: false, owners: new Map(), snapshots: new Map() }).current;
  const snapshots = new Map(profiles.map(profile => [profile.id, profileSnapshot(profile, normalize)]));
  scope.snapshots = snapshots;
  React.useLayoutEffect(() => {
    scope.mounted = true;
    return () => { scope.mounted = false; scope.owners.clear(); };
  }, [scope]);
  React.useLayoutEffect(() => {
    for (const [id, owner] of scope.owners) {
      if (scope.snapshots.get(id) !== owner.snapshot) scope.owners.delete(id);
    }
  });
  function current(owner){
    return scope.mounted && scope.owners.get(owner.id) === owner && scope.snapshots.get(owner.id) === owner.snapshot;
  }
  function update(owner, patch){
    if (!current(owner)) return;
    if (Object.hasOwn(patch, 'busy')) owner.busy = patch.busy;
    setEntries(prev => ({ ...prev, [owner.id]: { ...prev[owner.id], ...patch, owner, snapshot: owner.snapshot } }));
  }
  function entry(profile){
    const value = entries[profile.id];
    return value && scope.owners.get(profile.id) === value.owner && value.snapshot === scope.snapshots.get(profile.id) ? value : null;
  }
  return {
    state: profile => entry(profile)?.state,
    busy: profile => !!entry(profile)?.busy,
    current,
    begin(profile, state){
      const existing = scope.owners.get(profile.id);
      if (existing && current(existing) && existing.busy) return null;
      const owner = { id: profile.id, snapshot: scope.snapshots.get(profile.id) };
      scope.owners.set(profile.id, owner);
      update(owner, { state, busy: true });
      return owner;
    },
    set: (owner, state) => update(owner, { state }),
    finish: owner => update(owner, { busy: false }),
    invalidate(id){
      scope.owners.delete(id);
      setEntries(prev => {
        if (!Object.hasOwn(prev, id)) return prev;
        const next = { ...prev }; delete next[id]; return next;
      });
    },
  };
}
