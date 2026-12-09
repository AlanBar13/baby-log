import { openDb } from '../db/client';
import { createRepo, type Repo } from './repo';

export { createRepo, type Repo };

let singleton: Promise<Repo> | undefined;
export function getRepo(): Promise<Repo> {
  return (singleton ??= openDb().then((db) => createRepo(db)));
}
