import { getRepo } from '../repo';
import { createSync, type Sync } from './engine';
import { createHttpTransport } from './transport';

export { createSync, type Sync, type SyncStatus } from './engine';
export { ApiError, createHttpTransport, type Transport } from './transport';
export type { ExportFile, WireRow } from './wire';

let singleton: Promise<Sync> | undefined;
/** App-wide sync engine (not started; call `.start()`), talking to the server that serves the SPA. */
export function getSync(): Promise<Sync> {
  return (singleton ??= getRepo().then((repo) =>
    createSync({ repo, transport: createHttpTransport(location.origin, async () => (await repo.getSyncState()).token) })
  ));
}
