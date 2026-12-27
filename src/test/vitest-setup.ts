/** runs before every vitest file: each spec starts with an empty log buffer */
import { beforeEach } from 'vitest';
import { clearLog } from '$lib/system/logger';

beforeEach((): void => { clearLog(); });
