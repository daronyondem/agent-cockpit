import React from 'react';
import { AgentApi } from './api.js';

/** Settings-owned catalogs expire together when persisted profiles change. */
export function useProfileBackends(){
  const [catalogs, setCatalogs] = React.useState({});
  const scope = React.useRef({ generation: 0, pending: new Set() }).current;
  React.useEffect(() => {
    const reset = () => { scope.generation++; scope.pending.clear(); setCatalogs({}); };
    window.addEventListener('agent-cockpit-settings-saved', reset);
    window.addEventListener('agent-cockpit-profile-metadata-invalidated', reset);
    return () => {
      scope.generation++; scope.pending.clear();
      window.removeEventListener('agent-cockpit-settings-saved', reset);
      window.removeEventListener('agent-cockpit-profile-metadata-invalidated', reset);
    };
  }, [scope]);
  const load = React.useCallback((profileId, key = profileId, refresh = false, model) => {
    if (!profileId || (!refresh && Object.hasOwn(catalogs, key)) || scope.pending.has(key)) return;
    scope.pending.add(key);
    const owner = scope.generation;
    const accept = backend => {
      if (scope.generation !== owner) return;
      scope.pending.delete(key);
      setCatalogs(prev => ({ ...prev, [key]: backend }));
    };
    const request = model ? AgentApi.getCliProfileMetadata(profileId, model) : AgentApi.getCliProfileMetadata(profileId);
    request.then(accept).catch(() => accept(null));
  }, [catalogs, scope]);
  return [catalogs, load];
}
