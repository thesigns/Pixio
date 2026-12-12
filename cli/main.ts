// Entry point of the bundled CLI (dist-cli/pixio.mjs).
import { run } from './pixio';

process.exitCode = await run(process.argv.slice(2));
