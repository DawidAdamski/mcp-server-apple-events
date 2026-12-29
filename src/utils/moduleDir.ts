import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A file of its own, because Jest cannot read `import.meta` and replaces it. An
// environment variable that chose the folder would work in a release too.
export const moduleDir = path.dirname(fileURLToPath(import.meta.url));
