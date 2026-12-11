import { error } from '@sveltejs/kit';

// Design-review pages exist only in `vite dev`; production builds answer 404.
export function load() {
  if (!import.meta.env.DEV) error(404);
}
