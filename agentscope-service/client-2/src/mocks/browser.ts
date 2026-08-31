import { setupWorker } from 'msw/browser';

import { handlers } from './javaHandlers';

export const mockWorker = setupWorker(...handlers);
